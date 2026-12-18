import { setImmediate } from 'node:timers/promises'
import type Database from 'better-sqlite3'
import { compressBodies, readBodies, type Bodies } from './payload-codec.ts'
import { deleteRecentBodies } from './proxy/recent-bodies.ts'
import { truncateBody } from './proxy/text-capture.ts'
import type { RecordBatch } from './retention-batch.ts'

type Capture = Bodies & { headerBytes: number }
type Candidate = { id: string; startedAt: number; originalBytes: number | null; storedBytes: number }

// Read at most one pair of bodies at a time. Never hold a SQLite transaction
// while waiting for the compression pool or yielding to inference traffic.
export async function shortenPayloads(
  sqlite: Database.Database,
  cutoff: number,
  limit: number,
  threshold: number,
  recordBatch?: RecordBatch,
  onChange?: (id: string) => void,
) {
  const candidates = sqlite.prepare<
    [number, number, number, string],
    Candidate
  >(`select request_id as id,started_at as startedAt,
    stored_bytes as storedBytes,stored_bytes+saved_bytes as originalBytes from request_payload_sizes
    where started_at < ? and (preview_limit is null or preview_limit > ?)
      and (started_at,request_id) > (?,?) order by started_at,request_id limit 32`)
  const read = sqlite.prepare<[string], Capture>(`select request_body as requestBody, response_body as responseBody,
    request_body_zstd as requestBodyZstd, response_body_zstd as responseBodyZstd,
    coalesce(octet_length(request_headers),0)+coalesce(octet_length(response_headers),0) as headerBytes
    from request_payloads where request_id=?`)
  const replace = sqlite.prepare(`update request_payloads set request_body=@requestBody,response_body=@responseBody,
    request_body_zstd=@requestBodyZstd,response_body_zstd=@responseBodyZstd where request_id=@id`)
  const update = sqlite.prepare(
    'update request_payload_sizes set stored_bytes=?,saved_bytes=?,preview_limit=? where request_id=?',
  )
  const mark = sqlite.prepare('update request_payload_sizes set preview_limit=? where request_id=?')
  // Mark small captures in one transaction so subsequent passes can skip
  // them without repeating cache probes or loading any bodies.
  const markSmall = sqlite.transaction((small: Candidate[]) => {
    for (const row of small) mark.run(limit, row.id)
  })
  const commit = sqlite.transaction((id: string, row: Capture, rawBytes: number) => {
    replace.run({ ...row, id })
    const stored =
      Buffer.byteLength(row.requestBody ?? row.requestBodyZstd ?? '') +
      Buffer.byteLength(row.responseBody ?? row.responseBodyZstd ?? '')
    update.run(stored + row.headerBytes, rawBytes - stored, limit, id)
    return stored + row.headerBytes
  })
  let cursor = { startedAt: Number.MIN_SAFE_INTEGER, id: '' }
  let shortened = 0
  for (;;) {
    const started = performance.now()
    const rows = candidates.all(cutoff, limit, cursor.startedAt, cursor.id)
    const small = rows.filter((row) => row.originalBytes !== null && row.originalBytes <= limit)
    if (small.length) {
      markSmall(small)
      for (const row of small) if (deleteRecentBodies(row.id)) onChange?.(row.id)
    }
    recordBatch?.(started)
    if (rows.length === 0) return shortened
    for (const candidate of rows) {
      cursor = candidate
      const { id, originalBytes } = candidate
      // The recent cache can hold the full capture even for a tiny stored row.
      if (originalBytes !== null && originalBytes <= limit) continue
      const readStart = performance.now()
      const row = read.get(id)
      recordBatch?.(readStart)
      if (!row) continue
      // A damaged compressed body must not block other previews or age/budget cleanup.
      let preview: number | null
      try {
        preview = await makePreview(row, limit, threshold, recordBatch)
      } catch {
        console.warn('Could not decode or shorten stored capture', id)
        continue
      }
      const writeStart = performance.now()
      let freed = 0
      if (preview === null) mark.run(limit, id)
      else {
        freed = candidate.storedBytes - commit(id, row, preview)
        shortened++
      }
      const evicted = deleteRecentBodies(id)
      if (evicted || preview !== null) onChange?.(id)
      recordBatch?.(writeStart, freed)
      if (originalBytes === null || originalBytes > 1024 * 1024) await setImmediate()
    }
    await setImmediate()
  }
}

// Preserve unchanged blobs byte for byte and leave legacy text uncompressed.
async function makePreview(row: Capture, limit: number, threshold: number, recordBatch?: RecordBatch) {
  const decoded = await readBodies(row, null)
  const start = performance.now()
  const requestBody = truncateBody(decoded.requestBody, limit)
  const responseBody = truncateBody(decoded.responseBody, limit)
  recordBatch?.(start)
  if (requestBody === decoded.requestBody && responseBody === decoded.responseBody) return null
  const changed: Bodies = {
    requestBody: row.requestBodyZstd && requestBody !== decoded.requestBody ? requestBody : null,
    responseBody: row.responseBodyZstd && responseBody !== decoded.responseBody ? responseBody : null,
    requestBodyZstd: null,
    responseBodyZstd: null,
  }
  await compressBodies(changed, threshold)
  if (requestBody !== decoded.requestBody) {
    row.requestBodyZstd = changed.requestBodyZstd
    row.requestBody = changed.requestBodyZstd ? null : requestBody
  }
  if (responseBody !== decoded.responseBody) {
    row.responseBodyZstd = changed.responseBodyZstd
    row.responseBody = changed.responseBodyZstd ? null : responseBody
  }
  return Buffer.byteLength(requestBody ?? '') + Buffer.byteLength(responseBody ?? '')
}
