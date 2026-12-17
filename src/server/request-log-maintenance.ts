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

const BATCH_SIZE = 250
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

const payloadLimit = () => getPrivacySettings().payloadBudgetGiB * GIB
let trimming: Promise<number> | undefined
function trimBudget() {
  trimming ??= enforcePayloadBudget(sqliteDb, payloadLimit, (rows) => {
    for (const row of rows) deleteRecentBodies(row.id)
  }).finally(() => {
    trimming = undefined
  })
  return trimming
}

let running: ReturnType<typeof runRequestLogPrune> | undefined

function pruneWithTiming(now: number) {
  running ??= runRequestLogPrune(now).finally(() => {
    running = undefined
  })
  return running
}

export async function pruneRequestLogs(now = Date.now()): Promise<RequestLogPruneResult> {
  return (await pruneWithTiming(now)).result
}

async function runRequestLogPrune(now: number) {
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
  let candidateRows = 0
  let selectionMs = 0
  function evict(rows: { id: string }[]) {
    const start = performance.now()
    const cached = rows.filter(({ id }) => getRecentBodies(id))
    selectionMs += performance.now() - start
    candidateRows += cached.length
    for (const { id } of cached) deleteRecentBodies(id)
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

  if (!failed) {
    const remove = sqliteDb.prepare<[number], { id: string }>(`delete from requests where rowid in (
      select rowid from requests where request_class = 'inference' and started_at < ? limit ${BATCH_SIZE}
    ) returning id`)
    // Once any batch commits, later failures must leave the watermark in place.
    const first = sqliteDb.transaction(() => {
      markPrunedBefore(sqliteDb, now, settings.requestLogRetentionDays)
      return remove.all(inferenceCutoff)
    })
    for (;;) {
      const rows = result.inferenceDeleted ? remove.all(inferenceCutoff) : first()
      result.inferenceDeleted += rows.length
      evict(rows)
      if (rows.length < BATCH_SIZE) break
      await setImmediate()
    }
  }

  // Scan both MCP retention windows together. Advance past retained errors
  // as well as deleted rows so a large retained prefix is only read once.
  const relays = sqliteDb.prepare<[number, number, string], { id: string; started_at: number; success: number }>(
    `select id, started_at, (status_code < 400 and error is null) as success from requests
      where request_class = 'mcp_relay' and started_at < ? and (started_at, id) > (?, ?)
      order by started_at, id limit ${BATCH_SIZE}`,
  )
  const deleteRelay = sqliteDb.prepare('delete from requests where id = ?')
  const removeRelays = sqliteDb.transaction((rows: { id: string }[]) => {
    for (const { id } of rows) deleteRelay.run(id)
  })
  let cursor = { started_at: Number.MIN_SAFE_INTEGER, id: '' }
  for (;;) {
    const rows = relays.all(Math.max(mcpSuccessCutoff, mcpErrorCutoff), cursor.started_at, cursor.id)
    const expired = rows.filter((row) => row.started_at < (row.success ? mcpSuccessCutoff : mcpErrorCutoff))
    if (expired.length) {
      removeRelays(expired)
      evict(expired)
      for (const row of expired) {
        if (row.success) result.mcpRelaySuccessDeleted++
        else result.mcpRelayErrorDeleted++
      }
    }
    if (rows.length < BATCH_SIZE) break
    cursor = rows[rows.length - 1]
    await setImmediate()
  }

  const clear = sqliteDb.prepare<[number], { id: string }>(
    `delete from request_payloads where rowid in (
      select rowid from request_payloads where started_at < ? limit ${BATCH_SIZE}
    ) returning request_id as id`,
  )
  for (;;) {
    const rows = clear.all(bodyCutoff)
    result.bodiesCleared += rows.length
    evict(rows)
    if (rows.length < BATCH_SIZE) break
    await setImmediate()
  }

  const previews =
    previewCutoff > bodyCutoff
      ? await shortenPayloads(sqliteDb, previewCutoff, settings.previewKiB * 1024, config.payloadCompressionMinBytes)
      : 0
  result.bodiesCleared += await trimBudget()

  const tunnels = sqliteDb.prepare(`delete from network_connections where rowid in (
    select rowid from network_connections where started_at < ? limit ${BATCH_SIZE}
  )`)
  try {
    for (;;) {
      const { changes } = tunnels.run(networkCutoff)
      result.networkConnectionsDeleted += changes
      if (changes < BATCH_SIZE) break
      await setImmediate()
    }
  } finally {
    if (result.networkConnectionsDeleted) publishAdminEvent('network.pruned')
  }
  if (failed) throw rollupError
  return { result, candidateRows, selectionMs, previews }
}

export function compactDatabase(): { ok: true } {
  if (running || trimming) throw new Error('Retention is running. Retry after cleanup finishes.')
  return compactStorage(sqliteDb)
}

async function pruneRequestLogsSafely() {
  const started = performance.now()
  try {
    const { result, candidateRows, selectionMs, previews } = await pruneWithTiming(Date.now())
    console.info('[request-log-maintenance] prune complete', {
      durationMs: Math.round(performance.now() - started),
      selectionMs: Math.round(selectionMs),
      candidateRows,
      previews,
      ...result,
    })
  } catch (err) {
    console.warn('Failed to prune request logs', err)
  }
}
