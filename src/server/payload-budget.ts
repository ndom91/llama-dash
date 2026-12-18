import { setImmediate } from 'node:timers/promises'
import type Database from 'better-sqlite3'
import { boundedBatch, MAX_BATCH_ROWS, type RecordBatch } from './retention-batch.ts'

export const GIB = 1024 ** 3

export function payloadTotals(sqlite: Database.Database) {
  return sqlite
    .prepare<[], { storedBytes: number; savedBytes: number }>(
      'select stored_bytes as storedBytes, saved_bytes as savedBytes from payload_totals',
    )
    .get()!
}

// Recheck the total and limit between batches. Stop at the first whole
// capture that brings us within budget, even when the limit is lowered.
export async function enforcePayloadBudget(
  sqlite: Database.Database,
  limit: () => number,
  evict: (rows: { id: string }[]) => void,
  recordBatch?: RecordBatch,
) {
  const oldest = sqlite.prepare<[], { id: string; bytes: number }>(`select request_id as id,stored_bytes as bytes
    from request_payload_sizes where stored_bytes>0 order by failed,started_at limit ${MAX_BATCH_ROWS}`)
  const remove = sqlite.prepare('delete from request_payloads where request_id=?')
  const trim = sqlite.transaction((excess: number) => {
    const removed = boundedBatch(oldest.all(), excess)
    for (const row of removed) remove.run(row.id)
    return removed
  })
  let count = 0
  for (;;) {
    const start = performance.now()
    const excess = payloadTotals(sqlite).storedBytes - limit()
    if (!(excess > 0)) return count
    const rows = trim(excess)
    if (!rows.length) throw new Error('Payload accounting does not match stored captures')
    evict(rows)
    recordBatch?.(
      start,
      rows.reduce((sum, row) => sum + row.bytes, 0),
    )
    count += rows.length
    await setImmediate()
  }
}
