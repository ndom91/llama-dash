import { ulid } from 'ulidx'
import type { NetworkConnection, NetworkOutcome } from '../../lib/schemas/network.ts'
import { getApiKeyName } from '../admin/api-keys.ts'
import { publishAdminEvent } from '../admin/events.ts'
import { db, schema } from '../db/index.ts'

const MAX_LOG_QUEUE_SIZE = 1_000
const LOG_FLUSH_INTERVAL_MS = 25

export type NetworkLogInput = Omit<Required<schema.NewNetworkConnectionRow>, 'id' | 'startedAt'> & { startedAt: number }

let queue: NetworkLogInput[] = []
let flushScheduled = false
let droppedLogs = 0

// Process-lifetime counters for /metrics; cheaper than aggregating the table on every scrape.
const outcomeCounts = new Map<NetworkOutcome, number>()
let bytesUpTotal = 0
let bytesDownTotal = 0

/** Counts an attempt for /metrics without logging a row. */
export function countNetworkOutcome(outcome: NetworkOutcome) {
  outcomeCounts.set(outcome, (outcomeCounts.get(outcome) ?? 0) + 1)
}

/** Queues one tunnel row. Drops (and counts) the row when the queue is full rather than blocking traffic. */
export function writeNetworkLog(row: NetworkLogInput) {
  countNetworkOutcome(row.outcome)
  bytesUpTotal += row.bytesUp
  bytesDownTotal += row.bytesDown
  if (queue.length >= MAX_LOG_QUEUE_SIZE) {
    droppedLogs++
    return
  }
  queue.push(row)
  if (flushScheduled) return
  flushScheduled = true
  setTimeout(flushNetworkLogQueue, LOG_FLUSH_INTERVAL_MS).unref?.()
}

export function flushNetworkLogQueue() {
  flushScheduled = false
  const rows = queue
  queue = []
  if (!rows.length) return
  const batch = rows.map((row) => ({ ...row, id: `net_${ulid(row.startedAt)}`, startedAt: new Date(row.startedAt) }))
  try {
    db.transaction((tx) => {
      tx.insert(schema.networkConnections).values(batch).run()
    })
  } catch (err) {
    droppedLogs += batch.length
    console.warn('Failed to write network connection logs', err)
    return
  }
  for (const row of batch) {
    try {
      publishAdminEvent('network.completed', toNetworkConnection(row))
    } catch (err) {
      console.warn('Failed to publish network connection event', err)
    }
  }
}

export function toNetworkConnection(row: schema.NetworkConnectionRow): NetworkConnection {
  return {
    ...row,
    startedAt: row.startedAt.toISOString(),
    keyName: row.keyId ? getApiKeyName(row.keyId) : null,
  }
}

export function getNetworkLogStats() {
  return {
    queued: queue.length,
    dropped: droppedLogs,
    outcomes: new Map(outcomeCounts),
    bytesUp: bytesUpTotal,
    bytesDown: bytesDownTotal,
  }
}

export function resetNetworkLogForTest() {
  queue = []
  flushScheduled = false
  droppedLogs = 0
  outcomeCounts.clear()
  bytesUpTotal = 0
  bytesDownTotal = 0
}
