import { drizzle } from 'drizzle-orm/better-sqlite3'
import { expect, it, vi } from 'vitest'
import * as schema from '../db/schema'
import { createMigratedTestDb } from '../db/test-db'

it('includes the load preceding an in-window unload and reload', async () => {
  const sqlite = createMigratedTestDb()
  const db = drizzle(sqlite, { schema })
  vi.doMock('../db/index.ts', () => ({ db, sqliteDb: sqlite, schema }))
  try {
    const { getModelTimeline } = await import('./model-events')
    const now = Date.now()
    const event = (id: string, modelId: string, event: 'load' | 'unload', ago: number) => ({
      id,
      modelId,
      event,
      timestamp: new Date(now - ago),
    })
    const events = [
      event('a', 'resident', 'load', 90_000),
      event('b', 'resident', 'unload', 40_000),
      event('c', 'resident', 'load', 20_000),
    ]
    db.insert(schema.modelEvents)
      .values([event('d', 'stopped', 'load', 100_000), event('e', 'stopped', 'unload', 80_000), ...events])
      .run()
    expect(getModelTimeline(60_000)).toEqual(events)
  } finally {
    vi.doUnmock('../db/index.ts')
    sqlite.close()
  }
})
