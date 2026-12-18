import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMigratedTestDb, insertTestRequests } from './db/test-db'
import { shortenPayloads } from './payload-previews'
import { payloadTotals } from './payload-budget'
import { readBodies } from './payload-codec'
import { clearRecentBodiesForTest, getRecentBodies, storeRecentBodies } from './proxy/recent-bodies'

let db: ReturnType<typeof createMigratedTestDb>
beforeEach(() => {
  db = createMigratedTestDb()
})
afterEach(() => {
  db.close()
  clearRecentBodiesForTest()
})
const text = '🙂abc'.repeat(10000)
function seed(id: string, at: number, request = text, response = text) {
  insertTestRequests(db, [{ id, startedAt: at }])
  const compressed = zstdCompressSync(response)
  db.prepare(
    'insert into request_payloads(request_id,started_at,request_headers,request_body,response_body_zstd) values(?,?,?,?,?)',
  ).run(id, at, '{}', request, compressed)
  db.prepare(
    'insert into request_payload_sizes(request_id,started_at,stored_bytes,failed,saved_bytes) values(?,?,?,0,null)',
  ).run(id, at, 2 + Buffer.byteLength(request) + compressed.length)
  storeRecentBodies(id, { requestBody: request, responseBody: response })
}
function capture(id: string) {
  return db
    .prepare<
      [string],
      Parameters<typeof readBodies>[0]
    >(`select request_body as requestBody, response_body as responseBody,
    request_body_zstd as requestBodyZstd, response_body_zstd as responseBodyZstd from request_payloads where request_id=?`)
    .get(id)!
}

it('shortens mixed formats at the cutoff without retroactively compressing text, and keeps accounting exact', async () => {
  seed('older', 4)
  seed('boundary', 5)
  const before = payloadTotals(db).storedBytes
  const changed = vi.fn()
  let freed = 0
  expect(
    await shortenPayloads(
      db,
      5,
      32768,
      4096,
      (_start, bytes = 0) => {
        freed += bytes
      },
      changed,
    ),
  ).toBe(1)
  expect(changed).toHaveBeenCalledExactlyOnceWith('older')
  expect(freed).toBe(before - payloadTotals(db).storedBytes)
  expect(getRecentBodies('older')).toBeNull()
  expect(getRecentBodies('boundary')).not.toBeNull()
  expect(capture('boundary').requestBody).toBe(text)
  const saved = capture('older')
  expect(saved.requestBodyZstd).toBeNull()
  expect(saved.responseBodyZstd).not.toBeNull()
  const decoded = await readBodies(saved, null)
  expect(decoded.responseBody).toBe(decoded.requestBody)
  expect(decoded.requestBody).toMatch(/\[truncated \d+ bytes\]$/)
  expect(decoded.requestBody).not.toContain('�')
  const bytes = Buffer.byteLength(decoded.requestBody!)
  expect(bytes).toBeLessThanOrEqual(32768)
  expect(payloadTotals(db)).toEqual({
    storedBytes: before / 2 + 2 + bytes + saved.responseBodyZstd!.length,
    savedBytes: bytes - saved.responseBodyZstd!.length,
  })
  expect(await shortenPayloads(db, 5, 32768, 4096)).toBe(0)
  expect(await shortenPayloads(db, 5, 4096, 4096)).toBe(1)
  expect(Buffer.byteLength(capture('older').requestBody!)).toBeLessThanOrEqual(4096)
  db.exec('delete from requests')
  expect(payloadTotals(db)).toEqual({ storedBytes: 0, savedBytes: 0 })
})

it('preserves originals and cached bodies on an accounting failure', async () => {
  seed('bad', 1)
  const before = payloadTotals(db)
  db.exec("create trigger fail_update before update on request_payload_sizes begin select raise(abort,'bad size'); end")
  await expect(shortenPayloads(db, 2, 2048, 4096)).rejects.toThrow('bad size')
  expect(capture('bad').requestBody).toBe(text)
  expect(getRecentBodies('bad')?.requestBody).toBe(text)
  expect(payloadTotals(db)).toEqual(before)
})

it('advances across equal timestamps and skips small captures on later runs', async () => {
  for (let i = 0; i < 34; i++) seed(String(i), 1, 'small', 'small')
  db.exec('update request_payload_sizes set saved_bytes=0')
  expect(await shortenPayloads(db, 2, 2048, 4096)).toBe(0)
  db.exec(
    "create trigger already_processed before update on request_payload_sizes begin select raise(abort,'unexpected update'); end",
  )
  expect(await shortenPayloads(db, 2, 2048, 4096)).toBe(0)
  expect(db.prepare('select count(*) from request_payload_sizes where preview_limit=2048').pluck().get()).toBe(34)
  expect(getRecentBodies('9')).toBeNull()
  expect(capture('9').requestBody).toBe('small')
})

it('isolates an unreadable compressed capture and still processes the next request', async () => {
  seed('bad', 1)
  seed('good', 2)
  db.exec("update request_payloads set response_body_zstd=x'00' where request_id='bad'")
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect(await shortenPayloads(db, 3, 2048, 4096)).toBe(1)
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'bad')
    expect(capture('bad').requestBody).toBe(text)
    expect(capture('good').requestBody).toContain('[truncated')
  } finally {
    warn.mockRestore()
  }
})
