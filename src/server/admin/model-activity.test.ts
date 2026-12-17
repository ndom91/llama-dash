import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '../db/schema'

const sqlite = new Database(':memory:')
const db = drizzle(sqlite, { schema })
const NOW = 1_800_000_000_000

describe('getModelActivity', () => {
  let modelEvents: typeof import('../model-activity')

  beforeAll(async () => {
    migrate(db, { migrationsFolder: 'drizzle' })
    const insert = sqlite.prepare(`insert into requests
      (id, started_at, duration_ms, request_class, method, endpoint, status_code, model)
      values (?, ?, 100, ?, 'POST', '/v1/test', ?, ?)`)
    insert.run('req_1', NOW - 10_000, 'inference', 200, 'a')
    insert.run('req_2', NOW - 9_000, 'inference', 500, 'a')
    insert.run('req_3', NOW - 30 * 60_000, 'inference', 200, 'a')
    insert.run('req_4', NOW - 61 * 60_000, 'inference', 200, 'a')
    insert.run('req_5', NOW - 5_000, 'mcp_relay', 200, 'a')
    insert.run('req_6', NOW - 5_000, 'inference', 200, 'peer/b')
    vi.doMock('../db/index.ts', () => ({ db, sqliteDb: sqlite, schema }))
    modelEvents = await import('../model-activity')
  })

  afterAll(() => {
    vi.doUnmock('../db/index.ts')
    sqlite.close()
  })

  it('buckets inference requests per model inside the window', async () => {
    const result = await modelEvents.liveModelActivity(60 * 60_000, NOW)
    expect(result.bucketMs).toBe(15_000)
    expect(result.windowMs).toBe(60 * 60_000)
    expect(result.since + result.windowMs).toBeGreaterThanOrEqual(NOW)

    const a = result.models.find((m) => m.model === 'a')
    expect(a).toMatchObject({ total: 3, errors: 1, lastAt: NOW - 9_000 })
    // The two requests 1s apart land in one bucket; every bucket is an integer index in range.
    expect(a?.ticks).toHaveLength(2)
    for (const tick of a?.ticks ?? []) {
      expect(Number.isInteger(tick.bucket)).toBe(true)
      expect(tick.bucket).toBeGreaterThanOrEqual(0)
      expect(tick.bucket).toBeLessThan(240)
    }
    expect(result.models.find((m) => m.model === 'peer/b')).toMatchObject({ total: 1, errors: 0 })
  })

  it('merges concurrent completions once, handles late rows and expires buckets', async () => {
    const windowMs = 15 * 60_000
    const first = modelEvents.liveModelActivity(windowMs, NOW)
    const again = modelEvents.liveModelActivity(windowMs, NOW)
    sqlite
      .prepare(`insert into requests(id,started_at,duration_ms,method,endpoint,status_code,model)
      values ('req_new',?,50,'POST','/v1/test',200,'live')`)
      .run(NOW)
    modelEvents.recordModelActivity('live', NOW, 200, NOW)
    expect(await first).toEqual(await again)
    modelEvents.recordModelActivity('live', NOW - 1000, 500, NOW)
    modelEvents.recordModelActivity('expired', NOW - windowMs - 5000, 200, NOW)
    const result = await modelEvents.liveModelActivity(windowMs, NOW)
    expect(result.models.find((m) => m.model === 'live')).toMatchObject({ total: 2, errors: 1, lastAt: NOW })
    expect(result.models.find((m) => m.model === 'expired')).toBeUndefined()
    expect((await modelEvents.liveModelActivity(windowMs, NOW + windowMs + 1)).models).toEqual([])
  })

  it('restarts a shared seed if pruning allows SQLite to reuse its last rowid', async () => {
    const insert = sqlite.prepare(`insert into requests(id,started_at,duration_ms,method,endpoint,status_code,model)
      values (?,?,50,'POST','/v1/test',503,'reused')`)
    const old = insert.run('old', 0)
    const windowMs = 6 * 60 * 60_000
    const first = modelEvents.liveModelActivity(windowMs, NOW)
    const second = modelEvents.liveModelActivity(windowMs, NOW)
    sqlite.prepare('delete from requests where started_at < ?').run(NOW - 2 * 86_400_000)
    expect(insert.run('replacement', NOW).lastInsertRowid).toBe(old.lastInsertRowid)
    modelEvents.recordModelActivity('reused', NOW, 503, NOW)
    for (const result of await Promise.all([first, second])) {
      expect(result.models.find((m) => m.model === 'reused')).toMatchObject({ total: 1, errors: 1 })
    }
    modelEvents.recordModelActivity('reused', NOW, 200, NOW)
    const after = await modelEvents.liveModelActivity(windowMs, NOW)
    expect(after.models.find((m) => m.model === 'reused')).toMatchObject({ total: 2, errors: 1 })
  })
})
