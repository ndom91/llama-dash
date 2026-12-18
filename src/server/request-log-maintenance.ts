import { boundedBatch, MAX_BATCH_ROWS as BATCH_SIZE, type RecordBatch } from './retention-batch.ts'
import { shortenPayloads } from './payload-previews.ts'
import { config } from './config.ts'
import { compactStorage, reclaimFreePages } from './db/storage.ts'
import { setImmediate } from 'node:timers/promises'
import { publishAdminEvent } from './admin/events.ts'
import { getNetworkProxySettings, getPrivacySettings } from './admin/settings.ts'
import { enforcePayloadBudget, GIB, payloadTotals } from './payload-budget.ts'
import { sqliteDb } from './db/index.ts'
import { deleteRecentBodies, getRecentBodies } from './proxy/recent-bodies.ts'
import {
  backfillDay,
  backfillDays,
  DAY_MS,
  finishBackfill,
  markPrunedBefore,
  refreshDailyStats,
} from './usage-rollup.ts'

const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000

type Candidate = { id: string; bytes: number }
let started = false
let backfillComplete = false
let backfillQueue: string[] | null = null

export type RequestLogPruneResult = {
  inferenceDeleted: number
  mcpRelaySuccessDeleted: number
  mcpRelayErrorDeleted: number
  bodiesCleared: number
  networkConnectionsDeleted: number
}

export function startRequestLogMaintenance(proxyBusy?: () => boolean) {
  if (started) return
  started = true
  scheduleBackfill()
  if (proxyBusy)
    setInterval(() => {
      if (!backfillComplete || running || trimming || proxyBusy()) return
      try {
        reclaimFreePages(sqliteDb)
      } catch (err) {
        console.warn('Failed to reclaim free SQLite pages', err)
      }
    }, 10000).unref()
  setTimeout(() => {
    pruneRequestLogsSafely()
    setInterval(() => {
      if (running || trimming) return
      try {
        if (payloadTotals(sqliteDb).storedBytes > payloadLimit())
          void trimBudget().catch((err) => console.warn('Failed to enforce payload budget', err))
      } catch (err) {
        console.warn('Failed to check payload budget', err)
      }
    }, 60_000).unref?.()
    setInterval(pruneRequestLogsSafely, MAINTENANCE_INTERVAL_MS).unref?.()
  }, 60_000).unref?.()
}

function scheduleBackfill() {
  setTimeout(() => {
    try {
      backfillQueue ??= backfillDays(sqliteDb, Date.now(), getPrivacySettings().requestLogRetentionDays)
      const day = backfillQueue.shift()
      if (day) {
        backfillDay(sqliteDb, day, Date.now())
        scheduleBackfill()
      } else {
        finishBackfill(sqliteDb, Date.now())
        backfillComplete = true
      }
    } catch (err) {
      backfillQueue = null
      console.warn('Failed to backfill usage rollups; retrying', err)
      setTimeout(scheduleBackfill, 60_000).unref?.()
    }
  }, 0).unref?.()
}

// Accumulate only committed changes. Bound the event even for a large
// first prune, using null to signal a full payload refresh.
function pruneNotice() {
  const ids = new Set<string>()
  let metadata = false
  const maxIds = 512
  return {
    add(id: string, deleted = false) {
      if (ids.size <= maxIds) ids.add(id)
      metadata ||= deleted
    },
    publish() {
      if (ids.size) publishAdminEvent('requests.pruned', { metadata, ids: ids.size > maxIds ? null : [...ids] })
    },
  }
}

const payloadLimit = () => getPrivacySettings().payloadBudgetGiB * GIB
let trimming: Promise<number> | undefined
function trimBudget(recordBatch?: RecordBatch, parent?: ReturnType<typeof pruneNotice>) {
  const notice = parent ?? pruneNotice()
  trimming ??= enforcePayloadBudget(
    sqliteDb,
    payloadLimit,
    (rows) => {
      for (const row of rows) {
        deleteRecentBodies(row.id)
        notice.add(row.id)
      }
    },
    recordBatch,
  ).finally(() => {
    trimming = undefined
    if (!parent) notice.publish()
  })
  return trimming
}

let running: ReturnType<typeof runRequestLogPrune> | undefined

function pruneWithTiming(now: number) {
  if (running) return running
  const notice = pruneNotice()
  running = runRequestLogPrune(now, notice).finally(() => {
    running = undefined
    notice.publish()
  })
  return running
}

export async function pruneRequestLogs(now = Date.now()): Promise<RequestLogPruneResult> {
  return (await pruneWithTiming(now)).result
}

async function runRequestLogPrune(now: number, notice: ReturnType<typeof pruneNotice>) {
  // A minute-based trim may already be yielding between batches.
  if (trimming) await trimming
  const settings = getPrivacySettings()
  const inferenceCutoff = now - settings.requestLogRetentionDays * DAY_MS
  const mcpSuccessCutoff = now - settings.mcpRelaySuccessRetentionDays * DAY_MS
  const mcpErrorCutoff = now - settings.mcpRelayErrorRetentionDays * DAY_MS
  const bodyCutoff = now - settings.bodyRetentionDays * DAY_MS
  const previewCutoff = now - settings.fullBodyRetentionDays * DAY_MS
  const networkCutoff = now - getNetworkProxySettings().retentionDays * DAY_MS
  const result: RequestLogPruneResult = {
    inferenceDeleted: 0,
    mcpRelaySuccessDeleted: 0,
    mcpRelayErrorDeleted: 0,
    bodiesCleared: 0,
    networkConnectionsDeleted: 0,
  }
  let payloadBytesFreed = 0
  let maxSyncBatchMs = 0
  let expiryCacheHits = 0
  const recordBatch: RecordBatch = (started, bytes = 0) => {
    maxSyncBatchMs = Math.max(maxSyncBatchMs, performance.now() - started)
    payloadBytesFreed += bytes
  }
  let stageStart = performance.now()
  function elapsed() {
    const now = performance.now()
    const ms = Math.round(now - stageStart)
    stageStart = now
    return ms
  }
  function evict(rows: Candidate[], started: number, deleted: boolean) {
    let freed = 0
    for (const row of rows) {
      notice.add(row.id, deleted)
      freed += row.bytes
      if (getRecentBodies(row.id)) {
        expiryCacheHits++
        deleteRecentBodies(row.id)
      }
    }
    recordBatch(started, freed)
  }

  let failed = false
  let rollupError: unknown
  try {
    if (!backfillComplete) throw new Error('Usage backfill is not complete; inference pruning is paused')
    refreshDailyStats(sqliteDb, { now, retentionDays: settings.requestLogRetentionDays })
  } catch (err) {
    failed = true
    rollupError = err
  }

  recordBatch(stageStart)
  const rollupMs = elapsed()
  const deleteRequest = sqliteDb.prepare('delete from requests where id = ?')
  const removeRequests = sqliteDb.transaction((rows: Candidate[], watermark = false) => {
    if (watermark) markPrunedBefore(sqliteDb, now, settings.requestLogRetentionDays)
    for (const row of rows) deleteRequest.run(row.id)
  })
  if (!failed) {
    const expired = sqliteDb.prepare<[number], Candidate>(`select r.id,coalesce(s.stored_bytes,0) as bytes
      from requests r left join request_payload_sizes s on s.request_id=r.id
      where r.request_class='inference' and r.started_at < ? limit ${BATCH_SIZE}`)
    for (;;) {
      const start = performance.now()
      const candidates = expired.all(inferenceCutoff)
      const rows = boundedBatch(candidates)
      // Commit the watermark with the first delete, including an empty pass.
      removeRequests(rows, result.inferenceDeleted === 0)
      result.inferenceDeleted += rows.length
      evict(rows, start, true)
      if (candidates.length < BATCH_SIZE && rows.length === candidates.length) break
      await setImmediate()
    }
  }
  const inferenceMs = elapsed()

  // Advance over retained errors too, without skipping byte-limited candidates.
  const relays = sqliteDb.prepare<[number, number, string], Candidate & { started_at: number; success: number }>(
    `select r.id,r.started_at,(r.status_code < 400 and r.error is null) as success,coalesce(s.stored_bytes,0) as bytes
     from requests r left join request_payload_sizes s on s.request_id=r.id
     where r.request_class = 'mcp_relay' and r.started_at < ? and (r.started_at,r.id) > (?,?)
     order by r.started_at,r.id limit ${BATCH_SIZE}`,
  )
  let cursor = { started_at: Number.MIN_SAFE_INTEGER, id: '' }
  for (;;) {
    const start = performance.now()
    const candidates = relays.all(Math.max(mcpSuccessCutoff, mcpErrorCutoff), cursor.started_at, cursor.id)
    const rows = boundedBatch(candidates)
    const expired = rows.filter((row) => row.started_at < (row.success ? mcpSuccessCutoff : mcpErrorCutoff))
    if (expired.length) removeRequests(expired)
    evict(expired, start, true)
    for (const row of expired) {
      if (row.success) result.mcpRelaySuccessDeleted++
      else result.mcpRelayErrorDeleted++
    }
    if (candidates.length < BATCH_SIZE && rows.length === candidates.length) break
    cursor = rows[rows.length - 1]
    await setImmediate()
  }
  const relayMs = elapsed()

  const expiredBodies = sqliteDb.prepare<
    [number],
    Candidate
  >(`select p.request_id as id,coalesce(s.stored_bytes,0) as bytes
    from request_payloads p left join request_payload_sizes s on s.request_id=p.request_id
    where p.started_at < ? limit ${BATCH_SIZE}`)
  const clear = sqliteDb.prepare('delete from request_payloads where request_id=?')
  const clearBodies = sqliteDb.transaction((rows: Candidate[]) => {
    for (const row of rows) clear.run(row.id)
  })
  for (;;) {
    const start = performance.now()
    const candidates = expiredBodies.all(bodyCutoff)
    const rows = boundedBatch(candidates)
    if (rows.length) clearBodies(rows)
    result.bodiesCleared += rows.length
    evict(rows, start, false)
    if (candidates.length < BATCH_SIZE && rows.length === candidates.length) break
    await setImmediate()
  }
  const bodyMs = elapsed()
  const previews =
    previewCutoff > bodyCutoff
      ? await shortenPayloads(
          sqliteDb,
          previewCutoff,
          settings.previewKiB * 1024,
          config.payloadCompressionMinBytes,
          recordBatch,
          notice.add,
        )
      : 0
  const previewMs = elapsed()
  result.bodiesCleared += await trimBudget(recordBatch, notice)
  const budgetMs = elapsed()

  const tunnels = sqliteDb.prepare(`delete from network_connections where rowid in (
    select rowid from network_connections where started_at < ? limit ${BATCH_SIZE}
  )`)
  try {
    for (;;) {
      const start = performance.now()
      const { changes } = tunnels.run(networkCutoff)
      recordBatch(start)
      result.networkConnectionsDeleted += changes
      if (changes < BATCH_SIZE) break
      await setImmediate()
    }
  } finally {
    if (result.networkConnectionsDeleted) publishAdminEvent('network.pruned')
  }
  if (failed) throw rollupError
  return {
    result,
    stats: {
      rollupMs,
      inferenceMs,
      relayMs,
      bodyMs,
      previewMs,
      budgetMs,
      networkMs: elapsed(),
      maxSyncBatchMs: Math.round(maxSyncBatchMs * 100) / 100,
      payloadBytesFreed,
      expiryCacheHits,
      previews,
    },
  }
}

export function compactDatabase(): { ok: true } {
  if (running || trimming) throw new Error('Retention is running. Retry after cleanup finishes.')
  return compactStorage(sqliteDb)
}

async function pruneRequestLogsSafely() {
  const started = performance.now()
  try {
    const { result, stats } = await pruneWithTiming(Date.now())
    console.info('[request-log-maintenance] prune complete', {
      durationMs: Math.round(performance.now() - started),
      ...stats,
      ...result,
    })
  } catch (err) {
    console.warn('Failed to prune request logs', err)
  }
}
