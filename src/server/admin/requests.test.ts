import { afterAll, expect, it, vi } from 'vitest'
import { createMigratedTestDb, insertTestRequests } from '../db/test-db'
import { RequestStats } from '../request-stats'

const sqlite = createMigratedTestDb()
const minute = 60_000
const now = 1_800_000_025_000
insertTestRequests(sqlite, [
  { id: 'old', startedAt: now - 30 * minute - 1, durationMs: 900 },
  { id: 'boundary', startedAt: now - 30 * minute, durationMs: 400, statusCode: 500 },
  { id: 'minute', startedAt: now - minute, durationMs: 300, totalTokens: 90 },
  { id: 'recent', startedAt: now - 100, durationMs: 100, totalTokens: 30 },
  { id: 'mcp', startedAt: now - 100, requestClass: 'mcp_relay', durationMs: 700 },
])
afterAll(() => sqlite.close())

it('seeds only inference and tracks exact rolling windows with out-of-order completions', () => {
  const stats = new RequestStats(sqlite, now)
  expect(stats.snapshot(now)).toMatchObject({
    reqPerSec: 2 / 60,
    tokPerSec: 2,
    p50Latency: 300,
    errorRate: (1 / 3) * 100,
  })
  stats.add({ startedAt: now - 900, durationMs: 200, totalTokens: null, statusCode: 404 }, now)
  stats.add({ startedAt: now - 31 * minute, durationMs: 999, totalTokens: 999, statusCode: 404 }, now)
  const snapshot = stats.snapshot(now)
  expect(snapshot.p50Latency).toBe(300)
  expect(snapshot.errorRate).toBe(50)
  expect(snapshot.sparklines.reqs).toHaveLength(31)
  expect(snapshot.sparklines.reqs[0]).toBe(1)
  expect(snapshot.sparklines.latency[30]).toBe(150)
  expect(snapshot.sparklines.errors[30]).toBe(50)
  expect(stats.snapshot(now + 1)).toMatchObject({
    reqPerSec: 2 / 60,
    tokPerSec: 0.5,
    p50Latency: 200,
    errorRate: (1 / 3) * 100,
  })
  expect(stats.snapshot(now + 31 * minute)).toMatchObject({ p50Latency: 0, errorRate: 0, reqPerSec: 0, tokPerSec: 0 })
})

it('excludes MCP relay rows from the legacy histogram', async () => {
  vi.doMock('../db/index.ts', async () => ({ sqliteDb: sqlite, schema: await import('../db/schema') }))
  const { getRequestHistogram } = await import('./requests')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    expect(getRequestHistogram().reduce((sum, b) => sum + b.total, 0)).toBe(4)
  } finally {
    clock.mockRestore()
  }
})
