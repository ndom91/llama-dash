import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEFAULT_USAGE_PANELS } from '../../lib/schemas/usage'
import { insertTestRequests } from '../db/test-db'
import { runAnalytics, startAnalytics, stopAnalytics } from './analytics'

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
