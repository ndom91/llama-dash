import { ulid } from 'ulidx'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_SET_FILTER } from '../../lib/request-filters'
import type { NetworkConnectionsPage } from '../../lib/schemas/network'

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
vi.mock('../network-proxy/connect.ts', () => ({ openTunnelCount: () => 3 }))

import { sqliteDb } from '../db/index.ts'
import {
  getNetworkConnection,
  getNetworkSummary,
  listNetworkConnections,
  type NetworkConnectionFilters,
} from './network-connections'

const MIN = 60_000
// Minute-aligned so bucket expectations are exact.
const NOW = Date.UTC(2026, 11, 15, 12)

const idAt = (at: number) => `net_${ulid(at)}`
const old = idAt(NOW - 180 * MIN)
const ok = idAt(NOW - 30 * MIN)
const idle = idAt(NOW - 20 * MIN)
const auth = idAt(NOW - 10 * MIN)
const denied = idAt(NOW - 5 * MIN)

type Row = { id: string; at: number; key?: string | null; host: string; port?: number; outcome?: string; down?: number }

function insert(rows: Row[]) {
  const stmt = sqliteDb.prepare(
    `insert into network_connections
      (id, started_at, duration_ms, key_id, client_host, target_host, target_port, outcome, status_code, bytes_up, bytes_down)
     values (?, ?, 10, ?, ?, ?, ?, ?, ?, 1, ?)`,
  )
  for (const row of rows) {
    const outcome = row.outcome ?? 'ok'
    stmt.run(
      row.id,
      row.at,
      row.key ?? null,
      row.key ? '10.0.0.2' : '10.0.0.9',
      row.host,
      row.port ?? 443,
      outcome,
      outcome === 'ok' ? 200 : 403,
      row.down ?? 0,
    )
  }
}

const base: NetworkConnectionFilters = {
  from: NOW - 60 * MIN,
  to: NOW + 1,
  ranges: [],
  host: null,
  client: null,
  keys: ALL_SET_FILTER,
  outcomes: ALL_SET_FILTER,
  ports: ALL_SET_FILTER,
  hosts: ALL_SET_FILTER,
}

const ids = (filters: Partial<NetworkConnectionFilters>, limit = 100) =>
  listNetworkConnections({ ...base, ...filters, cursor: null, limit }).items.map((row) => row.id)

describe('network connections', () => {
  beforeEach(() => {
    sqliteDb.exec('delete from network_connections')
    insert([
      { id: old, at: NOW - 3 * 60 * MIN, key: 'key_a', host: 'old.example' },
      { id: ok, at: NOW - 30 * MIN, key: 'key_a', host: 'github.com', down: 2000 },
      { id: idle, at: NOW - 20 * MIN, key: 'key_a', host: 'github.com', outcome: 'idle_timeout', down: 500 },
      { id: auth, at: NOW - 10 * MIN, key: null, host: 'evil_100%.example', outcome: 'auth_failed' },
      { id: denied, at: NOW - 5 * MIN, key: 'key_b', host: '10.0.4.12', port: 5432, outcome: 'denied' },
    ])
  })

  it('lists newest first with cursor pagination, key names and a first-page total', () => {
    const first = listNetworkConnections({ ...base, cursor: null, limit: 2 })
    expect(first.items.map((row) => row.id)).toEqual([denied, auth])
    expect(first.total).toBe(4)
    const second = listNetworkConnections({ ...base, cursor: first.nextCursor, limit: 2 })
    expect(second.items.map((row) => row.id)).toEqual([idle, ok])
    expect(second.items[0]).toMatchObject({ keyName: 'laptop' })
    expect(second.total).toBeUndefined()
    expect(second.nextCursor).toBeNull()
  })

  it('continues past a deleted cursor at a shared millisecond without recounting', () => {
    const at = NOW - 1
    const [a, b] = [idAt(at), idAt(at)].sort()
    insert([
      { id: b, at, host: 'same.test' },
      { id: a, at, host: 'same.test' },
    ])
    const first = listNetworkConnections({ ...base, limit: 1, cursor: null, includeTotal: false })
    expect(first.total).toBeUndefined()
    expect(first.nextCursor).toBe(b)
    sqliteDb.prepare('delete from network_connections where id=?').run(b)
    const second = listNetworkConnections({ ...base, limit: 2, cursor: first.nextCursor })
    expect(second.items.map((row) => row.id)).toEqual([a, denied])
  })

  it('applies include/exclude set filters, with `none` matching rows without a key', () => {
    expect(ids({ keys: { mode: 'include', values: ['key_b'] } })).toEqual([denied])
    expect(ids({ keys: { mode: 'include', values: ['none'] } })).toEqual([auth])
    expect(ids({ keys: { mode: 'exclude', values: ['key_a'] } })).toEqual([denied, auth])
    expect(ids({ keys: { mode: 'include', values: [] } })).toEqual([])
    expect(ids({ outcomes: { mode: 'exclude', values: ['ok', 'idle_timeout'] } })).toEqual([denied, auth])
    expect(ids({ ports: { mode: 'include', values: ['5432'] } })).toEqual([denied])
  })

  it('excludes selected hostnames from the list and summary while retaining their facet counts', () => {
    const sub = idAt(NOW)
    insert([{ id: sub, at: NOW, host: 'api.github.com' }])
    const hosts = { mode: 'exclude', values: ['github.com', '10.0.4.12'] } as const
    expect(ids({ hosts })).toEqual([sub, auth])
    expect(ids({ hosts, host: 'github' })).toEqual([sub])
    expect(ids({ hosts: { mode: 'include', values: [] } })).toEqual([])
    const summary = getNetworkSummary({ ...base, hosts }, NOW)
    expect(summary.totals.connections).toBe(2)
    expect(summary.buckets.reduce((sum, b) => sum + b.ok + b.err + b.warn, 0)).toBe(2)
    expect(summary.facets.hosts).toContainEqual({ host: 'github.com', count: 2 })
  })

  it('filters by host substring (LIKE wildcards literal), client and intervals', () => {
    expect(ids({ host: 'GitHub' })).toEqual([idle, ok])
    expect(ids({ host: '_100%' })).toEqual([auth])
    expect(ids({ client: '10.0.0.9' })).toEqual([auth])
    expect(ids({ ranges: [{ from: NOW - 25 * MIN, to: NOW - 8 * MIN }] })).toEqual([auth, idle])
    expect(ids({ from: undefined, to: undefined })).toHaveLength(5)
  })

  it('matches exact hosts in the list and summary without including subdomains', () => {
    const sub = idAt(NOW)
    insert([{ id: sub, at: NOW, host: 'api.github.com' }])
    const match = { host: 'GitHub.com', hostExact: true }
    expect(ids({ host: match.host })).toEqual([sub, idle, ok])
    expect(ids(match)).toEqual([idle, ok])
    const summary = getNetworkSummary({ ...base, ...match }, NOW)
    expect(summary.totals.connections).toBe(2)
    expect(summary.facets.ports).toEqual([{ port: 443, count: 2 }])
    expect(summary.buckets.reduce((sum, b) => sum + b.ok + b.err + b.warn, 0)).toBe(2)
  })

  it('summarises totals, outcome buckets and facets', () => {
    const summary = getNetworkSummary(base, NOW)
    expect(summary.totals).toEqual({ connections: 4, denied: 2, bytesUp: 4, bytesDown: 2500 })
    expect(summary.openTunnels).toBe(3)
    expect(summary.everLogged).toBe(true)
    expect(summary.bucketMs).toBe(MIN)
    const bucketAt = (minutesAgo: number) => summary.buckets.find((b) => b.timestamp === NOW - minutesAgo * MIN)
    expect(bucketAt(30)).toEqual({ timestamp: NOW - 30 * MIN, ok: 1, warn: 0, err: 0 })
    expect(bucketAt(20)).toMatchObject({ ok: 0, warn: 1, err: 0 })
    expect(bucketAt(10)).toMatchObject({ ok: 0, warn: 1, err: 0 })
    expect(bucketAt(5)).toMatchObject({ ok: 0, warn: 0, err: 1 })
    expect(summary.facets.keys).toContainEqual({ keyId: 'key_a', keyName: 'laptop', count: 2 })
    expect(summary.facets.keys).toContainEqual({ keyId: null, keyName: null, count: 1 })
    expect(summary.facets.ports).toEqual([
      { port: 443, count: 3 },
      { port: 5432, count: 1 },
    ])
  })

  it('counts facets without the set filters, so unchecked options keep their counts', () => {
    const summary = getNetworkSummary({ ...base, keys: { mode: 'include', values: ['key_b'] } }, NOW)
    expect(summary.totals.connections).toBe(1)
    expect(summary.facets.keys.reduce((sum, key) => sum + key.count, 0)).toBe(4)
  })

  it('keeps every histogram bucket when a bucket range is selected', () => {
    const summary = getNetworkSummary({ ...base, ranges: [{ from: NOW - 5 * MIN, to: NOW - 4 * MIN }] }, NOW)
    expect(summary.totals.connections).toBe(1)
    expect(summary.buckets.find((b) => b.timestamp === NOW - 30 * MIN)?.ok).toBe(1)
  })

  it('reports an empty table as never logged', () => {
    sqliteDb.exec('delete from network_connections')
    expect(getNetworkSummary(base, NOW).everLogged).toBe(false)
  })

  it('reads a single row by id', () => {
    expect(getNetworkConnection(idle)).toMatchObject({ targetHost: 'github.com', outcome: 'idle_timeout' })
    expect(getNetworkConnection('net_99')).toBeNull()
  })
})

// NETWORK_BENCHMARK=1 pnpm test src/server/admin/network-connections.test.ts
it.skipIf(process.env.NETWORK_BENCHMARK !== '1')(
  'measures a ten-page refresh over 100k retained tunnels',
  () => {
    sqliteDb.exec('delete from network_connections')
    sqliteDb.transaction(() => {
      for (let i = 0; i < 100; i++) {
        insert(
          Array.from({ length: 1000 }, (_, j) => {
            const at = NOW - (100000 - i * 1000 - j) * 1000
            return { id: idAt(at), at, key: `key_${j % 25}`, host: 'example.test' }
          }),
        )
      }
    })()
    const sample = () => {
      const start = performance.now()
      let cursor: string | null = null
      for (let i = 0; i < 10; i++) {
        const page: NetworkConnectionsPage = listNetworkConnections({
          ...base,
          from: NOW - 7 * 86400000,
          cursor,
          limit: 100,
          includeTotal: false,
        })
        expect(page.items).toHaveLength(100)
        cursor = page.nextCursor
      }
      return performance.now() - start
    }
    sample()
    const times = Array.from({ length: 7 }, sample).sort((a, b) => a - b)
    console.info('Network ten-page median (ms)', times[3])
  },
  15000,
)
