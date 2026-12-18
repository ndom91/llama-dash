import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { subscribeAdminEvents } from './admin/events'

const sqlite = new Database(':memory:')
const queries: { sql: string; params: (string | number)[] }[] = []
const evict = vi.fn()
const day = 86_400_000

beforeAll(async () => {
  migrate(drizzle(sqlite), { migrationsFolder: 'drizzle' })
  vi.doMock('./db/index.ts', () => ({
    sqliteDb: {
      transaction: (fn: () => unknown) => sqlite.transaction(fn),
      prepare: (sql: string) => ({
        all: (...params: (string | number)[]) => {
          queries.push({ sql, params })
          return sqlite.prepare(sql).all(...params)
        },
        run: (...params: (string | number)[]) => {
          queries.push({ sql, params })
          return sqlite.prepare(sql).run(...params)
        },
        get: (...params: (string | number)[]) => {
          queries.push({ sql, params })
          return sqlite.prepare(sql).get(...params)
        },
      }),
    },
  }))
  vi.doMock('./admin/settings.ts', () => ({
    getNetworkProxySettings: () => ({ retentionDays: 14 }),
    getPrivacySettings: () => ({
      requestLogRetentionDays: 30,
      mcpRelaySuccessRetentionDays: 7,
      mcpRelayErrorRetentionDays: 10,
      bodyRetentionDays: 3,
      fullBodyRetentionDays: 3,
      previewKiB: 32,
      payloadBudgetGiB: 30,
    }),
  }))
  vi.doMock('./proxy/recent-bodies.ts', () => ({
    deleteRecentBodies: evict,
    getRecentBodies: () => ({}),
  }))
})

afterAll(() => {
  vi.doUnmock('./db/index.ts')
  vi.doUnmock('./admin/settings.ts')
  vi.doUnmock('./proxy/recent-bodies.ts')
  sqlite.close()
})

it('uses the payload timestamp index and preserves retention and cache eviction', async () => {
  const now = 100 * day
  const metadata = sqlite.prepare(`insert into requests
    (id, started_at, duration_ms, request_class, method, endpoint, status_code, error)
    values (?, ?, 1, ?, 'POST', '/v1/test', ?, ?)`)
  const payload = sqlite.prepare(`insert into request_payloads (request_id, started_at,
    request_headers, request_body, response_headers, response_body) values(?,?,?,?,?,?)`)
  function insert(
    id: string,
    started: number,
    kind: string,
    status: number,
    error: string | null,
    ...fields: (string | null)[]
  ) {
    metadata.run(id, started, kind, status, error)
    if (fields.some((value) => value != null)) payload.run(id, started, ...fields)
  }
  insert('inference-deleted', now - 31 * day, 'inference', 200, null, 'x', null, null, null)
  insert('mcp-success-deleted', now - 8 * day, 'mcp_relay', 200, null, null, 'x', null, null)
  insert('mcp-error-deleted', now - 11 * day, 'mcp_relay', 200, 'failed', null, null, 'x', null)
  insert('body-cleared', now - 4 * day, 'inference', 200, null, null, null, null, 'x')
  insert('cutoff-kept', now - 3 * day, 'inference', 200, null, 'x', null, null, null)
  insert('empty-kept', now - 4 * day, 'inference', 200, null, null, null, null, null)
  insert('recent-kept', now - day, 'inference', 200, null, null, 'x', null, null)

  const tunnel = sqlite.prepare(`insert into network_connections
    (id,started_at,duration_ms,target_host,target_port,outcome,status_code)
    values (?,?,1,'example.test',443,'ok',200)`)
  tunnel.run('expired', now - 14 * day - 1)
  tunnel.run('keep', now - 14 * day)
  const onEvent = vi.fn()
  const unsubscribe = subscribeAdminEvents(onEvent)
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { pruneRequestLogs, startRequestLogMaintenance } = await import('./request-log-maintenance')
  startRequestLogMaintenance()
  vi.advanceTimersByTime(100)
  queries.length = 0
  expect(await pruneRequestLogs(now)).toEqual({
    inferenceDeleted: 1,
    mcpRelaySuccessDeleted: 1,
    mcpRelayErrorDeleted: 1,
    bodiesCleared: 1,
    networkConnectionsDeleted: 1,
  })
  expect(evict.mock.calls.map(([id]) => id).sort()).toEqual([
    'body-cleared',
    'inference-deleted',
    'mcp-error-deleted',
    'mcp-success-deleted',
  ])
  expect(
    sqlite
      .prepare('select id, response_body from requests left join request_payloads on id = request_id order by id')
      .all(),
  ).toEqual([
    { id: 'body-cleared', response_body: null },
    { id: 'cutoff-kept', response_body: null },
    { id: 'empty-kept', response_body: null },
    { id: 'recent-kept', response_body: null },
  ])
  expect(
    sqlite.prepare('select request_headers from request_payloads where request_id = ?').get('cutoff-kept'),
  ).toEqual({
    request_headers: 'x',
  })
  expect(sqlite.prepare('select request_id from request_payloads order by request_id').pluck().all()).toEqual([
    'cutoff-kept',
    'recent-kept',
  ])
  const clearing = queries.find((query) =>
    query.sql.includes('from request_payloads p left join request_payload_sizes'),
  )
  expect(clearing).toBeDefined()
  for (const query of [clearing!]) {
    const plan = sqlite.prepare(`explain query plan ${query.sql}`).all(...query.params) as { detail: string }[]
    expect(plan.map((row) => row.detail).join(' ')).toContain('idx_request_payloads_started_at')
  }
  evict.mockClear()
  expect(await pruneRequestLogs(now)).toEqual({
    inferenceDeleted: 0,
    mcpRelaySuccessDeleted: 0,
    mcpRelayErrorDeleted: 0,
    bodiesCleared: 0,
    networkConnectionsDeleted: 0,
  })
  unsubscribe()
  expect(onEvent).toHaveBeenCalledTimes(2)
  expect(onEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'requests.pruned',
      data: {
        metadata: true,
        ids: expect.arrayContaining(['body-cleared', 'inference-deleted', 'mcp-success-deleted', 'mcp-error-deleted']),
      },
    }),
  )
  expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'network.pruned' }))
  expect(sqlite.prepare('select id from network_connections').all()).toEqual([{ id: 'keep' }])
  expect(evict).not.toHaveBeenCalled()
  const watermark = sqlite.prepare('select value from settings where key = ?').get('usage_rollup_pruned_before')
  sqlite.exec(
    "create trigger reject_inference_delete before delete on requests when old.request_class = 'inference' begin select raise(abort, 'delete failure'); end",
  )
  await expect(pruneRequestLogs(now + 40 * day)).rejects.toThrow('delete failure')
  expect(sqlite.prepare('select value from settings where key = ?').get('usage_rollup_pruned_before')).toEqual(
    watermark,
  )
  expect(sqlite.prepare('select count(*) as n from requests').get()).toEqual({ n: 4 })
  vi.clearAllTimers()
  vi.useRealTimers()

  // A failure after a successful batch must preserve both its cache evictions
  // and its watermark so the next refresh cannot rebuild from partial data.
  sqlite.exec('drop trigger reject_inference_delete')
  for (let i = 0; i < 501; i++) {
    insert(`old-${i}`, now - 20 * day, 'inference', 200, null, null, null, null, 'x')
  }
  const later = now + 11 * day
  const partialEvent = vi.fn()
  const stop = subscribeAdminEvents(partialEvent)
  const partial = pruneRequestLogs(later)
  sqlite.exec("create trigger fail_next before delete on requests begin select raise(abort, 'later failure'); end")
  await expect(partial).rejects.toThrow('later failure')
  stop()
  expect(partialEvent).toHaveBeenCalledOnce()
  expect(partialEvent.mock.calls[0][0].data.ids).toHaveLength(250)
  const remaining = sqlite.prepare("select id from requests where id like 'old-%'").all() as { id: string }[]
  expect(remaining.length).toBeGreaterThan(0)
  expect(remaining.length).toBeLessThan(501)
  expect(evict).toHaveBeenCalledTimes(501 - remaining.length)
  const evicted = new Set(evict.mock.calls.map(([id]) => id))
  expect(remaining.some(({ id }) => evicted.has(id))).toBe(false)
  expect(sqlite.prepare('select value from settings where key = ?').get('usage_rollup_pruned_before')).toEqual({
    value: String(later - 30 * day),
  })
  sqlite.exec('drop trigger fail_next')
  expect(await pruneRequestLogs(later)).toMatchObject({ inferenceDeleted: remaining.length, bodiesCleared: 2 })
  expect(evict.mock.calls.filter(([id]) => id.startsWith('old-'))).toHaveLength(501)
  expect(evict).toHaveBeenCalledWith('cutoff-kept')
  expect(evict).toHaveBeenCalledWith('recent-kept')
})
