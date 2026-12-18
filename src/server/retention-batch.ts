export const MAX_BATCH_BYTES = 4 * 1024 * 1024
export const MAX_BATCH_ROWS = 250

// Admit a single oversized capture so that cleanup always makes progress.
export function boundedBatch<T extends { bytes: number }>(rows: T[], excess = Infinity) {
  let bytes = 0
  let count = 0
  for (const row of rows) {
    if (count && bytes + row.bytes > MAX_BATCH_BYTES) break
    bytes += row.bytes
    count++
    if (bytes >= excess || bytes >= MAX_BATCH_BYTES) break
  }
  return rows.slice(0, count)
}

export type RecordBatch = (started: number, bytesFreed?: number) => void
