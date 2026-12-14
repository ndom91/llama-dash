import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../db/index.ts', async () => {
  const { createMigratedTestDb } = await import('../db/test-db')
  const { drizzle } = await import('drizzle-orm/better-sqlite3')
  const schema = await import('../db/schema')
  const sqlite = createMigratedTestDb()
  return { db: drizzle(sqlite, { schema }), sqliteDb: sqlite, schema }
})
vi.mock('./api-keys.ts', () => ({
  getApiKeyName: (id: string) => (id === 'key_a' ? 'laptop' : null),
  getApiKeyNameMap: () => new Map([['key_a', 'laptop']]),
}))

import { sqliteDb } from '../db/index.ts'
import { getNetworkSummary, listNetworkConnections, type NetworkConnectionFilters } from './network-connections'

const NOW = Date.UTC(2026, 11, 15, 12)
const MIN = 60_000

type Row = {
  id: string
  at: number
  key?: string | null
  host: string
  outcome?: string
  up?: number
  down?: number
}

function insert(rows: Row[]) {
  const stmt = sqliteDb.prepare(
    `insert into network_connections
      (id, started_at, duration_ms, key_id, target_host, target_port, outcome, status_code, bytes_up, bytes_down)
     values (?, ?, 10, ?, ?, 443, ?, ?, ?, ?)`,
  )
  for (const row of rows) {
    const outcome = row.outcome ?? 'ok'
    stmt.run(
      row.id,
      row.at,
      row.key ?? null,
      row.host,
      outcome,
      outcome === 'ok' ? 200 : 403,
      row.up ?? 0,
      row.down ?? 0,
    )
  }
}

const baseFilters: NetworkConnectionFilters = {
  from: null,
  to: null,
  keyId: null,
  host: null,
  outcome: null,
  cursor: null,
  limit: 100,
}

describe('network connections', () => {
  beforeEach(() => {
    sqliteDb.exec('delete from network_connections')
    insert([
      { id: 'net_01', at: NOW - 3 * 60 * MIN, key: 'key_a', host: 'old.example', up: 1, down: 1 },
      { id: 'net_02', at: NOW - 30 * MIN, key: 'key_a', host: 'github.com', up: 100, down: 2000 },
      { id: 'net_03', at: NOW - 20 * MIN, key: 'key_a', host: 'github.com', up: 50, down: 500 },
      { id: 'net_04', at: NOW - 10 * MIN, key: null, host: 'evil_100%.example', outcome: 'auth_failed' },
      { id: 'net_05', at: NOW - 5 * MIN, key: 'key_b', host: 'registry.npmjs.org', up: 10, down: 90 },
    ])
  })

  it('lists newest first with cursor pagination and key names', () => {
    const first = listNetworkConnections({ ...baseFilters, limit: 2 })
    expect(first.items.map((row) => row.id)).toEqual(['net_05', 'net_04'])
    expect(first.nextCursor).toBe('net_04')
    const second = listNetworkConnections({ ...baseFilters, limit: 2, cursor: first.nextCursor })
    expect(second.items.map((row) => row.id)).toEqual(['net_03', 'net_02'])
    expect(second.items[0]).toMatchObject({ keyName: 'laptop', startedAt: new Date(NOW - 20 * MIN).toISOString() })
    const last = listNetworkConnections({ ...baseFilters, limit: 2, cursor: second.nextCursor })
    expect(last.nextCursor).toBeNull()
  })

  it('filters by key, host substring, outcome and time range', () => {
    const ids = (filters: Partial<NetworkConnectionFilters>) =>
      listNetworkConnections({ ...baseFilters, ...filters }).items.map((row) => row.id)
    expect(ids({ keyId: 'key_b' })).toEqual(['net_05'])
    expect(ids({ host: 'GitHub' })).toEqual(['net_03', 'net_02'])
    // LIKE wildcards in the search are literal.
    expect(ids({ host: '_100%' })).toEqual(['net_04'])
    expect(ids({ host: '%' })).toEqual(['net_04'])
    expect(ids({ outcome: 'auth_failed' })).toEqual(['net_04'])
    expect(ids({ from: NOW - 25 * MIN, to: NOW - 8 * MIN })).toEqual(['net_04', 'net_03'])
  })

  it('summarises a window by host and key', () => {
    const summary = getNetworkSummary('1h', NOW)
    expect(summary.totals).toEqual({ connections: 4, denied: 1, bytesUp: 160, bytesDown: 2590, hosts: 3 })
    expect(summary.topHosts[0]).toEqual({
      targetHost: 'github.com',
      connections: 2,
      denied: 0,
      bytesUp: 150,
      bytesDown: 2500,
      lastSeenAt: new Date(NOW - 20 * MIN).toISOString(),
    })
    expect(summary.keys.find((row) => row.keyId === 'key_a')).toMatchObject({
      keyName: 'laptop',
      connections: 2,
      hosts: 1,
    })
    expect(summary.keys.find((row) => row.keyId === null)).toMatchObject({ keyName: null, denied: 1 })
  })
})
