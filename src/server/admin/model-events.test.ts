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
    const { residentModelLoads } = await import('../db/model-events')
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
      .values([
        event('d', 'stopped', 'load', 100_000),
        event('e', 'stopped', 'unload', 80_000),
        event('z', 'tied', 'load', 75_000),
        event('f', 'tied', 'unload', 75_000),
        ...events,
        event('g', 'resident', 'unload', 120_000),
      ])
      .run()
    expect(getModelTimeline(60_000)).toEqual(events)
    expect(residentModelLoads()).toEqual([events[2]])
    expect(residentModelLoads(events[1].timestamp)).toEqual([events[0]])
    expect(residentModelLoads(events[2].timestamp)).toEqual([])
  } finally {
    vi.doUnmock('../db/index.ts')
    sqlite.close()
  }
})
