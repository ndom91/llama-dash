import { readFileSync } from 'node:fs'
import { zstdCompressSync } from 'node:zlib'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { expect, it, vi } from 'vitest'
import * as schema from '../db/schema'
import { createMigratedTestDb, insertTestRequests } from '../db/test-db'

it('finds retained legacy headers and paginates exact session matches before returning payloads', async () => {
  const sqlite = createMigratedTestDb()
  const db = drizzle(sqlite, { schema })
  vi.doMock('../db/index.ts', () => ({ db, sqliteDb: sqlite, schema }))
  vi.doMock('./api-keys.ts', () => ({ getApiKeyNameMap: () => new Map(), getApiKeyName: () => null }))
  insertTestRequests(sqlite, [
    ...Array.from({ length: 22 }, (_, i) => ({
      id: `req_${String(i).padStart(3, '0')}`,
      startedAt: i,
      sessionId: i === 0 || i === 10 || i === 21 ? null : 'session-a',
    })),
    { id: 'req_other', startedAt: 30, sessionId: 'session-ab' },
  ])
  sqlite
    .prepare(
      'insert into request_payloads(request_id,started_at,request_headers,request_body) select id,started_at,?,? from requests where id = ?',
    )
    .run('{"x-claude-code-session-id":"session-a","user-agent":"claude-cli/2.1"}', '{"messages":[]}', 'req_000')
  sqlite
    .prepare(
      'insert into request_payloads(request_id,started_at,request_headers) select id,started_at,? from requests where id in (?, ?)',
    )
    .run('{"session-id":"session-a"}', 'req_010', 'req_021')
  sqlite
    .prepare('insert into request_payloads (request_id, started_at, response_body_zstd) values (?,?,?)')
    .run('req_001', 1, zstdCompressSync('compressed 🌍'))
  // Replay the upgrade with historical rows present, including malformed headers.
  sqlite.exec(`insert into request_payloads(request_id,started_at,request_headers) values ('req_002',2,'bad');
    drop table legacy_sessions`)
  sqlite.exec(readFileSync('drizzle/0058_legacy_sessions.sql', 'utf8'))
  expect(sqlite.prepare('select count(*) from legacy_sessions').pluck().get()).toBe(3)
  const { listRequestSession } = await import('./request-session')
  const { requestRoutes } = await import('./routes/requests')
  const { storeRecentBodies, clearRecentBodiesForTest } = await import('../proxy/recent-bodies')
  storeRecentBodies('req_000', { requestBody: 'recent', responseBody: null })
  try {
    const first = (await listRequestSession('req_000'))!
    expect(first.sessionId).toBe('session-a')
    expect(first.requests).toHaveLength(20)
    expect(first.requests[0].payloads.requestBody).toBe('recent')
    expect(first.requests[1].payloads.responseBody).toBe('compressed 🌍')
    expect(first.requests[0].clientUserAgent).toBe('claude-cli/2.1')
    expect(first.requests.map((row) => row.id)).toContain('req_010')
    const small = (await listRequestSession('req_000', undefined, 'asc', 4))!
    expect(small.requests.map((row) => row.id)).toEqual(['req_000', 'req_001', 'req_002', 'req_003'])
    expect((await listRequestSession('req_000', small.nextCursor!, 'asc', 4))!.requests[0].id).toBe('req_004')
    const smallNewest = (await listRequestSession('req_000', undefined, 'desc', 4))!
    expect(smallNewest.requests.map((row) => row.id)).toEqual(['req_021', 'req_020', 'req_019', 'req_018'])
    expect(smallNewest.olderContext?.id).toBe('req_017')
    const second = (await listRequestSession('req_000', first.nextCursor!))!
    expect(second.requests.map((row) => row.id)).toEqual(['req_020', 'req_021'])
    expect(second.nextCursor).toBeNull()
    const newest = (await listRequestSession('req_000', undefined, 'desc'))!
    expect(newest.requests.map((row) => row.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `req_${String(21 - i).padStart(3, '0')}`),
    )
    expect(newest.nextCursor).toBe('2:req_002')
    expect(newest.olderContext).toEqual({
      id: 'req_001',
      statusCode: 200,
      model: 'model-a',
      streamed: true,
      promptTokens: 10,
      endpoint: '/v1/chat/completions',
      cacheReadTokens: null,
      cacheCreationTokens: null,
      payloads: { requestBody: null, responseBody: 'compressed 🌍' },
    })
    const older = (await listRequestSession('req_000', newest.nextCursor!, 'desc'))!
    expect(older.requests.map((row) => row.id)).toEqual(['req_001', 'req_000'])
    expect(older.nextCursor).toBeNull()
    const route = requestRoutes.find((entry) => entry.pattern.test('/api/requests/req_000/session'))!
    const match = '/api/requests/req_000/session'.match(route.pattern)!
    const response = await route.handler(new Request('http://test/api/requests/req_000/session?order=desc'), match)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect((await response.json()).requests[0].id).toBe('req_021')
    const invalid = await route.handler(new Request('http://test/api/requests/req_000/session?order=invalid'), match)
    expect(invalid.status).toBe(400)
    expect((await route.handler(new Request('http://test/api/requests/req_000/session?limit=0'), match)).status).toBe(
      400,
    )

    const path = '/api/requests/req_000/session/export'
    const download = requestRoutes.find((entry) => entry.pattern.test(path))!
    const file = await download.handler(new Request(`http://test${path}?format=jsonl`), path.match(download.pattern)!)
    const rows = (await file.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(rows).toMatchObject([...first.requests, ...second.requests])
    expect(rows[21].captureWarnings).toEqual({ requestBody: 'unavailable', responseBody: 'unavailable' })

    sqlite.exec("delete from request_payloads where request_id='req_010'")
    expect((await listRequestSession('req_000'))!.requests.map((row) => row.id)).not.toContain('req_010')
    const big = 'x'.repeat(5 * 1024 * 1024)
    insertTestRequests(
      sqlite,
      [1, 2, 3].map((i) => ({ id: `big_${i}`, startedAt: i, sessionId: 'big' })),
    )
    const compressed = zstdCompressSync(big)
    sqlite
      .prepare("insert into request_payloads(request_id,started_at,request_body_zstd) values('big_2',2,?)")
      .run(compressed)
    sqlite
      .prepare(
        "insert into request_payload_sizes(request_id,started_at,failed,stored_bytes,saved_bytes) values('big_2',2,0,?,?)",
      )
      .run(compressed.length, big.length - compressed.length)
    for (const order of ['asc', 'desc'] as const) {
      const first = (await listRequestSession('big_2', undefined, order))!
      expect(first.requests.map((row) => row.id)).toEqual([order === 'asc' ? 'big_1' : 'big_3'])
      expect(first.olderContext).toBeNull()
      const middle = (await listRequestSession('big_2', first.nextCursor!, order))!
      expect(middle.requests).toHaveLength(1)
      expect(middle.requests[0].payloads.requestBody).toBe(big)
      const last = (await listRequestSession('big_2', middle.nextCursor!, order))!
      expect(last.requests.map((row) => row.id)).toEqual([order === 'asc' ? 'big_3' : 'big_1'])
      expect(last.nextCursor).toBeNull()
    }
    await expect(listRequestSession('big_2', undefined, 'asc', 20, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(await listRequestSession('missing')).toBeNull()
    insertTestRequests(
      sqlite,
      Array.from({ length: 25 }, (_, i) => ({
        id: `reordered_${String(24 - i).padStart(2, '0')}`,
        startedAt: Math.floor(i / 2) * 1000,
        sessionId: 'session-b',
      })),
    )
    const page = (await listRequestSession('reordered_24', undefined, 'asc'))!
    const expected = Array.from({ length: 25 }, (_, i) => ({
      id: `reordered_${String(24 - i).padStart(2, '0')}`,
      startedAt: Math.floor(i / 2) * 1000,
    }))
      .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
      .map((row) => row.id)
    expect(page.requests.map((row) => row.id)).toEqual(expected.slice(0, 20))
    const legacyCursor = page.requests[19].id
    expect((await listRequestSession('reordered_24', legacyCursor))!.requests.map((row) => row.id)).toEqual(
      expected.slice(20),
    )
    sqlite.prepare('delete from requests where id = ?').run(legacyCursor)
    expect((await listRequestSession('reordered_24', page.nextCursor!))!.requests.map((row) => row.id)).toEqual(
      expected.slice(20),
    )
    const descending = (await listRequestSession('reordered_24', undefined, 'desc'))!
    expect(descending.requests.map((row) => row.id)).toEqual(
      expected
        .filter((id) => id !== legacyCursor)
        .reverse()
        .slice(0, 20),
    )
  } finally {
    clearRecentBodiesForTest()
    sqlite.close()
    vi.doUnmock('../db/index.ts')
    vi.doUnmock('./api-keys.ts')
  }
})
