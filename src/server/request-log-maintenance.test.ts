import { setImmediate } from 'node:timers/promises'
import { createMigratedTestDb } from './db/test-db'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const DAY_MS = 24 * 60 * 60 * 1000

type FakeRequest = {
  id: string
  request_class: 'inference' | 'mcp_relay'
  status_code: number
  error: string | null
  started_at: number
  request_headers: string | null
  request_body: string | null
  response_headers: string | null
  response_body: string | null
}

const sqlite = createMigratedTestDb()
function insert(rows: FakeRequest[]) {
  const add = sqlite.prepare(`insert into requests
    (id, started_at, duration_ms, request_class, method, endpoint, status_code, error)
    values (@id, @started_at, 1, @request_class, 'POST', '/v1/test', @status_code, @error)`)
  const payload =
    sqlite.prepare(`insert into request_payloads(request_id, started_at, request_headers, request_body, response_headers, response_body)
    values (@id, @started_at,@request_headers, @request_body, @response_headers, @response_body)`)
  sqlite.transaction(() => {
    for (const row of rows) {
      add.run(row)
      if ([row.request_headers, row.request_body, row.response_headers, row.response_body].some((v) => v != null))
        payload.run(row)
    }
  })()
}

function stored() {
  return sqlite
    .prepare<[], FakeRequest>(
      'select * from requests left join request_payloads on id = request_id order by requests.rowid',
    )
    .all()
}

const recentBodiesMock = vi.hoisted(() => ({
  deleteRecentBodies: vi.fn(),
}))

const rollupMock = vi.hoisted(() => ({
  refreshDailyStats: vi.fn(),
  backfillDays: vi.fn(() => [] as string[]),
  backfillDay: vi.fn(),
  finishBackfill: vi.fn(),
  markPrunedBefore: vi.fn(),
}))

vi.mock('./usage-rollup.ts', () => ({
  ...rollupMock,
  DAY_MS: 24 * 60 * 60 * 1000,
}))

vi.mock('./admin/settings.ts', () => ({
  getPrivacySettings: () => ({
    requestLogRetentionDays: 30,
    mcpRelaySuccessRetentionDays: 7,
    mcpRelayErrorRetentionDays: 10,
    bodyRetentionDays: 3,
    fullBodyRetentionDays: 3,
    previewKiB: 32,
    payloadBudgetGiB: 30,
  }),
  getNetworkProxySettings: () => ({ retentionDays: 14 }),
}))

vi.mock('./proxy/recent-bodies.ts', () => ({
  deleteRecentBodies: recentBodiesMock.deleteRecentBodies,
  getRecentBodies: () => ({}),
}))

vi.mock('./db/index.ts', () => ({ sqliteDb: sqlite }))

let maintenance: typeof import('./request-log-maintenance')

function row(id: string, overrides: Partial<FakeRequest>): FakeRequest {
  return {
    id,
    request_class: 'inference',
    status_code: 200,
    error: null,
    started_at: 0,
    request_headers: null,
    request_body: null,
    response_headers: null,
    response_body: null,
    ...overrides,
  }
}

describe('request log maintenance', () => {
  afterAll(() => {
    sqlite.close()
  })
  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.setSystemTime(100 * DAY_MS)
    vi.clearAllMocks()
    maintenance = await import('./request-log-maintenance')
    sqlite.exec('delete from requests; delete from network_connections')
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('prunes rows by class and clears old body text from storage and recent cache', async () => {
    const now = 100 * DAY_MS
    maintenance.startRequestLogMaintenance()
    vi.advanceTimersByTime(1)
    insert([
      row('old-inference', { started_at: now - 31 * DAY_MS, request_body: 'deleted-secret' }),
      row('new-inference', { started_at: now - 29 * DAY_MS }),
      row('old-mcp-success', { request_class: 'mcp_relay', started_at: now - 8 * DAY_MS }),
      row('new-mcp-success', { request_class: 'mcp_relay', started_at: now - 6 * DAY_MS }),
      row('old-mcp-error', { request_class: 'mcp_relay', status_code: 500, started_at: now - 11 * DAY_MS }),
      row('old-body', { started_at: now - 4 * DAY_MS, request_body: 'secret', response_headers: '{}' }),
      row('new-body', { started_at: now - 2 * DAY_MS, request_body: 'keep' }),
    ])

    expect(await maintenance.pruneRequestLogs(now)).toEqual({
      inferenceDeleted: 1,
      mcpRelaySuccessDeleted: 1,
      mcpRelayErrorDeleted: 1,
      bodiesCleared: 1,
      networkConnectionsDeleted: 0,
    })

    expect(stored().map((r) => r.id)).toEqual(['new-inference', 'new-mcp-success', 'old-body', 'new-body'])
    expect(stored().find((r) => r.id === 'old-body')).toMatchObject({
      request_body: null,
      response_headers: null,
    })
    expect(stored().find((r) => r.id === 'new-body')?.request_body).toBe('keep')
    expect(recentBodiesMock.deleteRecentBodies).toHaveBeenCalledWith('old-inference')
    expect(recentBodiesMock.deleteRecentBodies).toHaveBeenCalledWith('old-mcp-success')
    expect(recentBodiesMock.deleteRecentBodies).toHaveBeenCalledWith('old-mcp-error')
    expect(recentBodiesMock.deleteRecentBodies).toHaveBeenCalledWith('old-body')
    expect(recentBodiesMock.deleteRecentBodies).toHaveBeenCalledTimes(4)
  })

  it('shares an active prune and yields between committed batches across all retention windows', async () => {
    const now = 100 * DAY_MS
    maintenance.startRequestLogMaintenance()
    vi.advanceTimersByTime(1)
    vi.useRealTimers()
    insert(Array.from({ length: 501 }, (_, i) => row(`inference-${i}`, {})))
    insert(
      Array.from({ length: 501 }, (_, i) =>
        row(`relay-${i}`, {
          request_class: 'mcp_relay',
          started_at: now - 8 * DAY_MS,
          status_code: i % 2 ? 500 : 200,
          request_body: 'expired',
        }),
      ),
    )
    sqlite.exec(`insert into network_connections (id, started_at, duration_ms, target_host, target_port, outcome, status_code)
      select id, 0, 1, 'example.org', 443, 'ok', 200 from requests where request_class = 'inference'`)

    const first = maintenance.pruneRequestLogs(now)
    const second = maintenance.pruneRequestLogs(now + 20 * DAY_MS)
    await setImmediate()
    expect(sqlite.inTransaction).toBe(false)
    const remaining = sqlite.prepare("select count(*) from requests where request_class = 'inference'").pluck().get()
    expect(remaining).toBeGreaterThan(0)
    expect(remaining).toBeLessThan(501)
    insert([row('late', { started_at: now - 4 * DAY_MS, request_body: 'expired' })])
    const result = await first
    expect(result).toEqual({
      inferenceDeleted: 501,
      mcpRelaySuccessDeleted: 251,
      mcpRelayErrorDeleted: 0,
      bodiesCleared: 251,
      networkConnectionsDeleted: 501,
    })
    expect(await second).toEqual(result)
    expect(rollupMock.refreshDailyStats).toHaveBeenCalledOnce()
    expect(rollupMock.markPrunedBefore).toHaveBeenCalledOnce()
    expect(recentBodiesMock.deleteRecentBodies).toHaveBeenCalledWith('late')
    expect(stored().every((r) => r.request_body === null)).toBe(true)
  })

  it('yields before a second large capture and resumes across all three age cutoffs', async () => {
    maintenance.startRequestLogMaintenance()
    vi.advanceTimersByTime(1)
    vi.useRealTimers()
    const now = 100 * DAY_MS
    for (const [kind, days] of [
      ['inference', 31],
      ['mcp_relay', 9],
      ['inference', 5],
    ] as const) {
      insert(
        [1, 2, 3].map((i) =>
          row(`large_${i}`, { started_at: now - days * DAY_MS, request_class: kind, request_body: 'test' }),
        ),
      )
      sqlite.exec(
        'insert into request_payload_sizes select request_id,started_at,0,3145728,0,null from request_payloads',
      )
      const pending = maintenance.pruneRequestLogs(now)
      expect(sqlite.inTransaction).toBe(false)
      expect(sqlite.prepare('select count(*) from request_payloads').pluck().get()).toBe(2)
      await pending
      expect(sqlite.prepare('select count(*) from request_payloads').pluck().get()).toBe(0)
    }
  })

  it('publishes a single payload change for a standalone budget trim', async () => {
    const { subscribeAdminEvents } = await import('./admin/events')
    const notify = vi.fn()
    const stop = subscribeAdminEvents(notify)
    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    try {
      maintenance.startRequestLogMaintenance()
      await vi.advanceTimersByTimeAsync(60_000)
      insert([row('large', { started_at: Date.now(), request_body: 'test' })])
      sqlite.exec(
        'insert into request_payload_sizes select request_id,started_at,0,31*1024*1024*1024,0,null from request_payloads',
      )
      await vi.advanceTimersByTimeAsync(60_001)
      await setImmediate()
      expect(notify).toHaveBeenCalledOnce()
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'requests.pruned', data: { metadata: false, ids: ['large'] } }),
      )
    } finally {
      stop()
      log.mockRestore()
    }
  })

  it('uses one cutoff even if the clock crosses a day boundary during rollup', async () => {
    maintenance.startRequestLogMaintenance()
    vi.advanceTimersByTime(1)
    const boundary = 70 * DAY_MS
    const now = boundary + 30 * DAY_MS - 1
    vi.setSystemTime(now)
    insert([row('boundary', { started_at: boundary })])
    rollupMock.refreshDailyStats.mockImplementationOnce(() => {
      vi.setSystemTime(now + 2)
    })
    expect((await maintenance.pruneRequestLogs()).inferenceDeleted).toBe(0)
    expect(rollupMock.markPrunedBefore).toHaveBeenCalledWith(expect.anything(), now, 30)
    expect(stored().map((r) => r.id)).toEqual(['boundary'])
  })

  it('logs scheduled counts and timings, and still reports failures', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const now = 100 * DAY_MS
      vi.setSystemTime(now)
      insert([
        row('old-body', { started_at: now - 4 * DAY_MS, request_body: 'secret' }),
        row('old-inference', { started_at: now - 31 * DAY_MS, request_body: 'secret' }),
        row('old-relay', { request_class: 'mcp_relay', started_at: now - 8 * DAY_MS }),
      ])
      await expect(maintenance.pruneRequestLogs(now)).rejects.toThrow('backfill is not complete')
      expect(stored().map((r) => r.id)).toEqual(['old-body', 'old-inference'])
      expect(stored().every((r) => r.request_body === null)).toBe(true)
      rollupMock.backfillDays.mockImplementationOnce(() => {
        throw new Error('backfill failure')
      })
      rollupMock.backfillDays.mockReturnValueOnce(['2026-01-01', '2026-01-02'])
      rollupMock.backfillDays.mockReturnValueOnce(['2026-01-02'])
      rollupMock.backfillDay.mockImplementationOnce(() => {})
      rollupMock.backfillDay.mockImplementationOnce(() => {
        throw new Error('day failure')
      })
      maintenance.startRequestLogMaintenance()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(info).not.toHaveBeenCalled()
      await expect(maintenance.pruneRequestLogs(now)).rejects.toThrow('backfill is not complete')
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      expect(info).toHaveBeenCalledWith('[request-log-maintenance] prune complete', {
        durationMs: expect.any(Number),
        rollupMs: expect.any(Number),
        inferenceMs: expect.any(Number),
        relayMs: expect.any(Number),
        bodyMs: expect.any(Number),
        previewMs: expect.any(Number),
        budgetMs: expect.any(Number),
        networkMs: expect.any(Number),
        maxSyncBatchMs: expect.any(Number),
        payloadBytesFreed: 0,
        expiryCacheHits: 1,
        previews: 0,
        inferenceDeleted: 1,
        mcpRelaySuccessDeleted: 0,
        mcpRelayErrorDeleted: 0,
        bodiesCleared: 0,
        networkConnectionsDeleted: 0,
      })
      expect(JSON.stringify(info.mock.calls)).not.toContain('secret')

      insert([row('failed', {})])
      sqlite.exec(
        "create trigger fail_prune before delete on requests begin select raise(abort, 'database failure'); end",
      )
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      expect(warn).toHaveBeenCalledWith(
        'Failed to prune request logs',
        expect.objectContaining({ message: 'database failure' }),
      )
      expect(info).toHaveBeenCalledTimes(1)

      // A failed usage rollup skips pruning, so no unrolled rows are deleted.
      const rollupError = new Error('rollup failure')
      rollupMock.refreshDailyStats.mockImplementationOnce(() => {
        throw rollupError
      })
      sqlite.exec('drop trigger fail_prune')
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      expect(warn).toHaveBeenCalledWith('Failed to prune request logs', rollupError)
      expect(stored().map((r) => r.id)).toEqual(['old-body', 'failed'])
      expect(rollupMock.backfillDays).toHaveBeenCalledTimes(3)
      expect(rollupMock.backfillDay.mock.calls.map(([, day]) => day)).toEqual([
        '2026-01-01',
        '2026-01-02',
        '2026-01-02',
      ])
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
      info.mockRestore()
      warn.mockRestore()
    }
  })
})
