import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_USAGE_PANELS } from '../../lib/schemas/usage'
import { insertTestRequests } from '../db/test-db'
import { getRequestMetrics, runAnalytics, startAnalytics, stopAnalytics } from './analytics'

let dir: string
let sqlite: Database.Database
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'llama-dash-analytics-'))
  sqlite = new Database(join(dir, 'dash.db'))
  sqlite.pragma('journal_mode = WAL')
  migrate(drizzle(sqlite), { migrationsFolder: 'drizzle' })
  startAnalytics(sqlite.name)
})
afterEach(async () => {
  await stopAnalytics()
  sqlite.close()
  rmSync(dir, { recursive: true, force: true })
})

it('reads committed WAL data, refreshes key names and never initializes settings on the reader', async () => {
  sqlite.exec("insert into api_keys(id,name,key_hash,key_prefix,created_at) values ('k','old','hash','pre',0)")
  insertTestRequests(sqlite, [{ id: 'one', model: 'Écho', keyId: 'k', startedAt: Date.now() - 1000 }])
  const filters = { search: 'écho' }
  const [page, count, chart] = await Promise.all([
    runAnalytics('requestPage', [filters, 50, false]),
    runAnalytics('countMatchingRequests', [filters]),
    runAnalytics('getFilteredRequestHistogram', [filters]),
  ])
  expect(page.requests[0].keyName).toBe('old')
  expect(count).toBe(1)
  expect(chart.buckets.reduce((sum, b) => sum + b.total, 0)).toBe(1)
  sqlite.exec("update api_keys set name='new'; begin immediate; delete from requests")
  expect((await runAnalytics('requestPage', [filters, 50, true])).requests[0].keyName).toBe('new')
  sqlite.exec('rollback')
  await runAnalytics('usageSummary', [30])
  await runAnalytics('usage', [{ days: 7, retentionDays: 30, panels: DEFAULT_USAGE_PANELS }])
  expect(sqlite.prepare("select * from settings where key='usage_rollup_pruned_before'").get()).toBeUndefined()
  expect((await runAnalytics('readRequestMetrics', [])).requestRows[0].count).toBe(1)
})

it('keeps processing after a query failure and limits queued work', async () => {
  sqlite.exec('alter table requests rename to temporarily_missing')
  await expect(runAnalytics('countMatchingRequests', [{}])).rejects.toThrow()
  sqlite.exec('alter table temporarily_missing rename to requests')
  const jobs = Array.from({ length: 65 }, () => runAnalytics('countMatchingRequests', [{}]))
  await expect(runAnalytics('countMatchingRequests', [{}])).rejects.toThrow('queue is full')
  expect(await Promise.all(jobs)).toEqual(Array(65).fill(0))
})

it('cancels active and queued jobs without cancelling another caller or consuming queue slots', async () => {
  const active = new AbortController()
  const queued = new AbortController()
  const first = runAnalytics('countMatchingRequests', [{ search: 'obsolete' }], active.signal)
  const second = runAnalytics('requestFilterCounts', [{}], queued.signal)
  const other = runAnalytics('countMatchingRequests', [{}])
  queued.abort()
  active.abort()
  const next = Array.from({ length: 63 }, () => runAnalytics('countMatchingRequests', [{}]))
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  await expect(second).rejects.toMatchObject({ name: 'AbortError' })
  await expect(runAnalytics('requestPage', [{}, 20, true], active.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await other).toBe(0)
  expect(await Promise.all(next)).toEqual(Array(63).fill(0))
})

it('lets interactive jobs pass queued metrics without starving a scrape', async () => {
  const order: string[] = []
  const active = runAnalytics('countMatchingRequests', [{}])
  const metrics = runAnalytics('readRequestMetrics', []).then(() => order.push('metrics'))
  const pages = Array.from({ length: 10 }, (_, i) =>
    runAnalytics('requestPage', [{}, 50, true]).then(() => order.push(String(i))),
  )
  await Promise.all([active, metrics, ...pages])
  expect(order).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', 'metrics', '8', '9'])
})

it('shares a metrics read across scrapes, isolates disconnects and expires successful snapshots', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const controller = new AbortController()
    const first = getRequestMetrics(controller.signal)
    const second = getRequestMetrics(new AbortController().signal)
    const third = getRequestMetrics()
    controller.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    const initial = await second
    expect(await third).toBe(initial)
    expect(initial.requestRows).toHaveLength(0)
    insertTestRequests(sqlite, [{ id: 'new', startedAt: Date.now() }])
    vi.advanceTimersByTime(4999)
    expect(await getRequestMetrics()).toBe(initial)
    vi.advanceTimersByTime(1)
    expect((await getRequestMetrics()).requestRows[0].count).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

it('removes abandoned metrics work and retries after a failed read', async () => {
  const controller = new AbortController()
  const active = runAnalytics('countMatchingRequests', [{}])
  const scrape = getRequestMetrics(controller.signal)
  controller.abort()
  const pages = Array.from({ length: 64 }, () => runAnalytics('countMatchingRequests', [{}]))
  await expect(scrape).rejects.toMatchObject({ name: 'AbortError' })
  await Promise.all([active, ...pages])
  sqlite.exec('alter table requests rename to temporarily_missing')
  await expect(getRequestMetrics()).rejects.toThrow()
  sqlite.exec('alter table temporarily_missing rename to requests')
  expect((await getRequestMetrics()).requestRows).toHaveLength(0)
})

it('gives a dashboard read in the same turn priority even when the worker is idle', async () => {
  const first = getRequestMetrics().then(() => 'metrics')
  const page = runAnalytics('requestPage', [{}, 50, true]).then(() => 'page')
  expect(await Promise.race([first, page])).toBe('page')
  await first
})

it.skipIf(process.env.REQUEST_BENCHMARK !== '1')(
  'measures a dashboard page competing with concurrent scrapes',
  async () => {
    const count = Number(process.env.REQUEST_BENCHMARK_ROWS ?? 50_000)
    const now = Date.now()
    const add = sqlite.prepare(`insert into requests
    (id,started_at,duration_ms,method,endpoint,status_code,model,total_tokens)
    values(?,?,5,'POST','/v1/messages',200,?,20)`)
    const payload = sqlite.prepare('insert into request_payloads(request_id,started_at,request_body) values(?,?,?)')
    const body = 'x'.repeat(2048)
    sqlite.transaction(() => {
      for (let i = 0; i < count; i++) {
        add.run(String(i), now - i * 1000, `model-${i % 10}`)
        if (i % 3 === 0) payload.run(String(i), now - i * 1000, body)
      }
    })()
    const page = () => runAnalytics('requestPage', [{}, 50, true])
    await page()
    const start = performance.now()
    const scrapes = Array.from({ length: 10 }, () => getRequestMetrics())
    await page()
    const pageMs = performance.now() - start
    const snapshots = await Promise.all(scrapes)
    const scrapeMs = performance.now() - start
    expect(new Set(snapshots).size).toBe(1)
    expect(snapshots[0].requestRows.reduce((n, row) => n + row.count, 0)).toBe(count)
    process.stdout.write(`${JSON.stringify({ count, pageMs, scrapeMs })}\n`)
  },
  120_000,
)

it('resolves ordered session IDs in the read-only worker', async () => {
  insertTestRequests(sqlite, [
    { id: 'one', startedAt: 1, sessionId: 'a' },
    { id: 'two', startedAt: 2, sessionId: 'a' },
  ])
  expect(await runAnalytics('sessionEntries', ['two', undefined, 'desc', 1])).toMatchObject({
    sessionId: 'a',
    entries: [
      { id: 'two', startedAt: 2 },
      { id: 'one', startedAt: 1 },
    ],
  })
})

it('merges literal model IDs, configured names and historical peer names once in the worker', async () => {
  const startedAt = Date.now()
  insertTestRequests(
    sqlite,
    ['a_b%', 'old/a_b%', 'old/axb100', 'other', 'alias'].map((model, i) => ({ id: String(i), model, startedAt })),
  )
  const result = await runAnalytics('modelAnalytics', ['a_b%', ['alias', 'old/a_b%']])
  expect(result.requests.rows.map((row) => row.id)).toEqual(['4', '1', '0'])
  expect(result.stats.totalRequests).toBe(3)
  expect(result.keyBreakdown[0].requestCount).toBe(3)
})

it('weights 30m model efficiency by complete token pairs and decode time on successful calls', async () => {
  const now = Date.now()
  const insert = sqlite.prepare(`insert into requests
    (id,started_at,duration_ms,method,endpoint,model,status_code,fresh_prompt_tokens,reused_prompt_tokens,draft_tokens,accepted_draft_tokens,completion_tokens,decode_ms,error)
    values (?,?,5000,'POST','/v1/chat/completions','m',?,?,?,?,?,?,?,?)`)
  insert.run('a', now, 200, 75, 25, 10, 0, 10, 500, null)
  insert.run('b', now, 200, 0, 900, 90, 80, 90, 1500, null)
  insert.run('c', now, 200, 100, null, 5, 6, null, 1000, null)
  insert.run('d', now, 200, null, 90, null, 2, 100, null, null)
  insert.run('e', now, 500, 40, 40, 3, 3, 20, 1, null)
  insert.run('f', now, 200, 40, 40, 3, 3, 20, 1, 'Client disconnected')
  insert.run('g', now - 31 * 60_000, 200, 40, 40, 3, 3, 20, 1, null)
  const { stats } = await runAnalytics('modelAnalytics', ['m', []])
  expect(stats.efficiency).toEqual({ cache: { fresh: 75, reused: 925 }, draft: { proposed: 100, accepted: 80 } })
  expect(stats.decodeTokPerSec).toBe(50)
})
