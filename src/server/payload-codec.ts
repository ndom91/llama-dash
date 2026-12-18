import { promisify } from 'node:util'
import { constants, zstdCompress, zstdDecompress } from 'node:zlib'
import type { requestPayloads } from './db/schema.ts'
import { MAX_LOG_QUEUE_BYTES } from './proxy/log-limits.ts'

const compress = promisify(zstdCompress)
const decompress = promisify(zstdDecompress)

export type Bodies = Pick<
  typeof requestPayloads.$inferSelect,
  'requestBody' | 'responseBody' | 'requestBodyZstd' | 'responseBodyZstd'
>

// Run native work asynchronously, one body at a time per batch. A failed
// compression leaves the original capture available for the normal insert.
export async function compressBodies(payload: Bodies, threshold: number) {
  let saved = 0
  if (!threshold) return saved
  for (const key of ['requestBody', 'responseBody'] as const) {
    const text = payload[key]
    if (!text) continue
    const size = Buffer.byteLength(text)
    if (size < threshold) continue
    const packed = await compress(text, { params: { [constants.ZSTD_c_compressionLevel]: 1 } })
    if (packed.length >= size) continue
    payload[key === 'requestBody' ? 'requestBodyZstd' : 'responseBodyZstd'] = packed
    saved += size - packed.length
    payload[key] = null
  }
  return saved
}

// No compressed capture can exceed the original log queue budget.
export async function decodeBody(bytes: Buffer, maxOutputLength = MAX_LOG_QUEUE_BYTES) {
  return (await decompress(bytes, { maxOutputLength })).toString()
}

export async function readBodies(row: Bodies, recent: Pick<Bodies, 'requestBody' | 'responseBody'> | null) {
  return {
    requestBody:
      recent?.requestBody ?? row.requestBody ?? (row.requestBodyZstd ? await decodeBody(row.requestBodyZstd) : null),
    responseBody:
      recent?.responseBody ??
      row.responseBody ??
      (row.responseBodyZstd ? await decodeBody(row.responseBodyZstd) : null),
  }
}
