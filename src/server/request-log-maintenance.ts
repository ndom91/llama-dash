import { publishAdminEvent } from './admin/events.ts'
import { getNetworkProxySettings, getPrivacySettings } from './admin/settings.ts'
import { sqliteDb } from './db/index.ts'
import { deleteRecentBodies, recentBodyIds } from './proxy/recent-bodies.ts'
import {
  backfillDay,
  backfillDays,
  DAY_MS,
  finishBackfill,
  markPrunedBefore,
  refreshDailyStats,
} from './usage-rollup.ts'

const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000

// Shared between the eviction candidate select and the delete/update statements.
const INFERENCE_EXPIRED_SQL = "request_class = 'inference' and started_at < ?"
const MCP_SUCCESS_EXPIRED_SQL = "request_class = 'mcp_relay' and status_code < 400 and error is null and started_at < ?"
const MCP_ERROR_EXPIRED_SQL =
  "request_class = 'mcp_relay' and (status_code >= 400 or error is not null) and started_at < ?"
const BODY_EXPIRED_SQL = `started_at < ?
  and (request_headers is not null
    or request_body is not null
    or response_headers is not null
    or response_body is not null)`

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

export function startRequestLogMaintenance() {
  if (started) return
  started = true
  scheduleBackfill()
  setTimeout(() => {
    pruneRequestLogsSafely()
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

export function pruneRequestLogs(now = Date.now()): RequestLogPruneResult {
  return pruneWithTiming(now).result
}

function pruneWithTiming(now: number) {
  let failed = false
  let rollupError: unknown
  try {
    if (!backfillComplete) throw new Error('Usage backfill is not complete; inference pruning is paused')
    refreshDailyStats(sqliteDb, { now, retentionDays: getPrivacySettings().requestLogRetentionDays })
  } catch (err) {
    failed = true
    rollupError = err
  }
  const result = runRequestLogPrune(now, !failed)
  if (failed) throw rollupError
  return result
}

function runRequestLogPrune(now: number, allowInference: boolean) {
  const settings = getPrivacySettings()
  const inferenceCutoff = now - settings.requestLogRetentionDays * DAY_MS
  const mcpSuccessCutoff = now - settings.mcpRelaySuccessRetentionDays * DAY_MS
  const mcpErrorCutoff = now - settings.mcpRelayErrorRetentionDays * DAY_MS
  const bodyCutoff = now - settings.bodyRetentionDays * DAY_MS

  const selectionStarted = performance.now()
  const candidate = sqliteDb.prepare(
    `select id from requests
       where id = ? and (${allowInference ? `(${INFERENCE_EXPIRED_SQL})` : '0'}
          or (${MCP_SUCCESS_EXPIRED_SQL})
          or (${MCP_ERROR_EXPIRED_SQL})
          or (${BODY_EXPIRED_SQL}))`,
  )
  const evictIds = recentBodyIds().filter((id) =>
    candidate.get(id, ...(allowInference ? [inferenceCutoff] : []), mcpSuccessCutoff, mcpErrorCutoff, bodyCutoff),
  )
  const selectionMs = performance.now() - selectionStarted
  const inferenceDeleted = allowInference
    ? sqliteDb.transaction(() => {
        markPrunedBefore(sqliteDb, now, settings.requestLogRetentionDays)
        return sqliteDb.prepare(`delete from requests where ${INFERENCE_EXPIRED_SQL}`).run(inferenceCutoff).changes
      })()
    : 0
  const mcpRelaySuccessDeleted = sqliteDb
    .prepare(`delete from requests where ${MCP_SUCCESS_EXPIRED_SQL}`)
    .run(mcpSuccessCutoff).changes
  const mcpRelayErrorDeleted = sqliteDb
    .prepare(`delete from requests where ${MCP_ERROR_EXPIRED_SQL}`)
    .run(mcpErrorCutoff).changes
  const bodiesCleared = sqliteDb
    .prepare(
      `update requests
       set request_headers = null,
           request_body = null,
           response_headers = null,
           response_body = null
       where ${BODY_EXPIRED_SQL}`,
    )
    .run(bodyCutoff).changes

  for (const id of evictIds) deleteRecentBodies(id)

  const networkCutoff = now - getNetworkProxySettings().retentionDays * DAY_MS
  const networkConnectionsDeleted = sqliteDb
    .prepare('delete from network_connections where started_at < ?')
    .run(networkCutoff).changes
  if (networkConnectionsDeleted) publishAdminEvent('network.pruned')

  return {
    result: {
      inferenceDeleted,
      mcpRelaySuccessDeleted,
      mcpRelayErrorDeleted,
      bodiesCleared,
      networkConnectionsDeleted,
    },
    candidateRows: evictIds.length,
    selectionMs,
  }
}

export function compactDatabase(): { ok: true } {
  sqliteDb.pragma('wal_checkpoint(TRUNCATE)')
  sqliteDb.exec('VACUUM')
  return { ok: true }
}

function pruneRequestLogsSafely() {
  const started = performance.now()
  try {
    const { result, candidateRows, selectionMs } = pruneWithTiming(Date.now())
    console.info('[request-log-maintenance] prune complete', {
      durationMs: Math.round(performance.now() - started),
      selectionMs: Math.round(selectionMs),
      candidateRows,
      ...result,
    })
  } catch (err) {
    console.warn('Failed to prune request logs', err)
  }
}
