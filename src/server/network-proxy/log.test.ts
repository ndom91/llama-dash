import { afterEach, expect, it, vi } from 'vitest'
import { subscribeAdminEvents } from '../admin/events'
import { sqliteDb } from '../db/index'
import {
  flushNetworkLogQueue,
  getNetworkLogStats,
  type NetworkLogInput,
  resetNetworkLogForTest,
  writeNetworkLog,
} from './log'

vi.mock('../db/index.ts', async () => {
  const { createMigratedTestDb } = await import('../db/test-db')
  const { drizzle } = await import('drizzle-orm/better-sqlite3')
  const schema = await import('../db/schema')
  const sqlite = createMigratedTestDb()
  return { db: drizzle(sqlite, { schema }), sqliteDb: sqlite, schema }
})
vi.mock('../admin/api-keys.ts', () => ({ getApiKeyName: () => 'agent' }))

const row: NetworkLogInput = {
  startedAt: Date.now(),
  durationMs: 3,
  clientHost: null,
  userAgent: null,
  targetHost: 'example.test',
  targetPort: 80,
  keyId: 'key_a',
  resolvedIp: null,
  outcome: 'denied',
  denialReason: 'port',
  statusCode: 403,
  bytesUp: 0,
  bytesDown: 0,
  connectMs: null,
  error: 'Port rejected',
}

afterEach(() => {
  resetNetworkLogForTest()
  sqliteDb.exec('delete from network_connections')
  vi.restoreAllMocks()
})

it('publishes the whole bounded queue only after commit', () => {
  let count = 0
  const stop = subscribeAdminEvents((event) => {
    if (!count) {
      expect(sqliteDb.inTransaction).toBe(false)
      expect(sqliteDb.prepare('select count(*) as n from network_connections').get()).toEqual({ n: 1000 })
      expect(event).toMatchObject({ type: 'network.completed', data: { denialReason: 'port', keyName: 'agent' } })
    }
    count++
  })
  try {
    for (let i = 0; i < 1001; i++) writeNetworkLog(row)
    expect(count).toBe(0)
    flushNetworkLogQueue()
    expect(count).toBe(1000)
    expect(getNetworkLogStats()).toMatchObject({ queued: 0, dropped: 1 })
  } finally {
    stop()
  }
})

it('counts and rolls back a failed batch without publishing it', () => {
  const spy = vi.fn()
  const stop = subscribeAdminEvents(spy)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  sqliteDb.exec(
    "create trigger fail_insert before insert on network_connections when new.target_host='fail.test' begin select raise(abort,'failed'); end",
  )
  try {
    writeNetworkLog(row)
    writeNetworkLog({ ...row, targetHost: 'fail.test' })
    flushNetworkLogQueue()
    expect(spy).not.toHaveBeenCalled()
    expect(getNetworkLogStats().dropped).toBe(2)
    expect(sqliteDb.prepare('select * from network_connections').all()).toEqual([])
  } finally {
    sqliteDb.exec('drop trigger fail_insert')
    stop()
  }
})
