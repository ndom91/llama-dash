import { and, count, desc, eq, gte, inArray, lt, notInArray, or, type SQL, sql } from 'drizzle-orm'
import { decodeTime } from 'ulidx'
import { isSetFilterActive, type SetFilter } from '../../lib/request-filters.ts'
import {
  NETWORK_NO_KEY,
  type NetworkConnection,
  type NetworkConnectionsPage,
  type NetworkOutcome,
  type NetworkSummary,
} from '../../lib/schemas/network.ts'
import type { RequestInterval } from '../../lib/schemas/request-search.ts'
import { db, schema } from '../db/index.ts'
import { openTunnelCount } from '../network-proxy/connect.ts'
import { toNetworkConnection } from '../network-proxy/log.ts'
import { getApiKeyNameMap } from './api-keys.ts'
import { histogramBucketMs } from './histogram-buckets.ts'

const t = schema.networkConnections

export type NetworkConnectionFilters = {
  from?: number
  to?: number
  /** Histogram bucket selections; a row must fall in one of them. */
  ranges: readonly RequestInterval[]
  host: string | null
  hostExact?: boolean
  client: string | null
  keys: SetFilter
  outcomes: SetFilter
  ports: SetFilter
  hosts: SetFilter
}

export type NetworkListOptions = NetworkConnectionFilters & {
  cursor: string | null
  limit: number
  includeTotal?: boolean
}

// Rows without a key match the `none` option. coalesce keeps NULLs inside exclusion filters.
const keyValue = sql<string>`coalesce(${t.keyId}, ${NETWORK_NO_KEY})`
const deniedExpr = sql<number>`coalesce(sum(case when ${t.outcome} not in ('ok', 'idle_timeout') then 1 else 0 end), 0)`
// Histogram segments: ok, warn (client-side or informational), err (everything else).
const okExpr = sql<number>`coalesce(sum(case when ${t.outcome} = 'ok' then 1 else 0 end), 0)`
const warnExpr = sql<number>`coalesce(sum(case when ${t.outcome} in ('auth_failed', 'idle_timeout') then 1 else 0 end), 0)`
const errExpr = sql<number>`coalesce(sum(case when ${t.outcome} not in ('ok', 'auth_failed', 'idle_timeout') then 1 else 0 end), 0)`

function setFilterWhere(column: SQL, filter: SetFilter, values: unknown[]) {
  if (!isSetFilterActive(filter)) return undefined
  if (filter.mode === 'include') return values.length ? inArray(column, values) : sql`0`
  return values.length ? notInArray(column, values) : undefined
}

function timeWhere(filters: Pick<NetworkConnectionFilters, 'from' | 'to' | 'ranges'>) {
  return and(
    filters.from != null ? gte(t.startedAt, new Date(filters.from)) : undefined,
    filters.to != null ? lt(t.startedAt, new Date(filters.to)) : undefined,
    filters.ranges.length
      ? or(
          ...filters.ranges.map((range) =>
            and(gte(t.startedAt, new Date(range.from)), lt(t.startedAt, new Date(range.to))),
          ),
        )
      : undefined,
  )
}

/** Time range and text filters; facets are counted over these alone. */
function baseWhere(filters: NetworkConnectionFilters) {
  return and(
    timeWhere(filters),
    filters.host && filters.hostExact
      ? sql`${t.targetHost} = ${filters.host} collate nocase`
      : filters.host
        ? sql`${t.targetHost} like ${`%${escapeLike(filters.host.toLowerCase())}%`} escape '\\'`
        : undefined,
    filters.client ? eq(t.clientHost, filters.client) : undefined,
  )
}

function networkWhere(filters: NetworkConnectionFilters) {
  return and(
    baseWhere(filters),
    setFilterWhere(sql`${t.targetHost}`, filters.hosts, [...filters.hosts.values]),
    setFilterWhere(keyValue, filters.keys, [...filters.keys.values]),
    setFilterWhere(sql`${t.outcome}`, filters.outcomes, [...filters.outcomes.values]),
    setFilterWhere(sql`${t.targetPort}`, filters.ports, filters.ports.values.map(Number)),
  )
}

/** The ULID embeds started_at, so the tuple cursor survives pruning without a row lookup. */
export function listNetworkConnections(options: NetworkListOptions): NetworkConnectionsPage {
  const where = networkWhere(options)
  const cursor = options.cursor
  const before = cursor ? sql`(${t.startedAt}, ${t.id}) < (${decodeTime(cursor.slice(4))}, ${cursor})` : undefined
  const rows = db
    .select()
    .from(t)
    .where(and(where, before))
    .orderBy(desc(t.startedAt), desc(t.id))
    .limit(options.limit + 1)
    .all()
  const page = rows.slice(0, options.limit)
  return {
    items: page.map(toNetworkConnection),
    nextCursor: rows.length > options.limit ? (page.at(-1)?.id ?? null) : null,
    total:
      cursor || options.includeTotal === false
        ? undefined
        : (db.select({ n: count() }).from(t).where(where).get()?.n ?? 0),
  }
}

export function getNetworkConnection(id: string): NetworkConnection | null {
  const row = db.select().from(t).where(eq(t.id, id)).get()
  return row ? toNetworkConnection(row) : null
}

export function getNetworkSummary(filters: NetworkConnectionFilters, now = Date.now()): NetworkSummary {
  const where = networkWhere(filters)
  const totals = db
    .select({
      connections: count(),
      denied: deniedExpr,
      bytesUp: sql<number>`coalesce(sum(${t.bytesUp}), 0)`,
      bytesDown: sql<number>`coalesce(sum(${t.bytesDown}), 0)`,
    })
    .from(t)
    .where(where)
    .get() ?? { connections: 0, denied: 0, bytesUp: 0, bytesDown: 0 }

  const earliest =
    db
      .select({ time: sql<number | null>`min(${t.startedAt})` })
      .from(t)
      .get()?.time ?? null
  const from = filters.from ?? Math.min(earliest ?? now - 3_600_000, now - 60_000)
  const to = filters.to ?? now + 1
  const bucketMs = histogramBucketMs(from, to)
  const first = Math.floor(from / bucketMs)
  const last = Math.ceil(to / bucketMs) - 1
  const bucket = sql<number>`cast(${t.startedAt} / ${bucketMs} as integer)`
  const bucketRows = db
    .select({ bucket, ok: okExpr, warn: warnExpr, err: errExpr })
    .from(t)
    // The histogram ignores its own bucket selection, so unselected bars stay visible (as on Requests).
    .where(networkWhere({ ...filters, from, to, ranges: [] }))
    .groupBy(bucket)
    .all()
  const byBucket = new Map(bucketRows.map((row) => [row.bucket, row]))
  const buckets = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
    const row = byBucket.get(first + i)
    return { timestamp: (first + i) * bucketMs, ok: row?.ok ?? 0, warn: row?.warn ?? 0, err: row?.err ?? 0 }
  })

  const facetWhere = baseWhere(filters)
  const keyNames = getApiKeyNameMap()
  const keys = db
    .select({ keyId: t.keyId, count: count() })
    .from(t)
    .where(facetWhere)
    .groupBy(t.keyId)
    .orderBy(desc(count()))
    .all()
    .map((row) => ({ ...row, keyName: row.keyId ? (keyNames.get(row.keyId) ?? null) : null }))
  const outcomes = db
    .select({ outcome: t.outcome, count: count() })
    .from(t)
    .where(facetWhere)
    .groupBy(t.outcome)
    .all() as Array<{ outcome: NetworkOutcome; count: number }>
  const ports = db
    .select({ port: t.targetPort, count: count() })
    .from(t)
    .where(facetWhere)
    .groupBy(t.targetPort)
    .orderBy(desc(count()))
    .all()

  const hosts = db
    .select({ host: t.targetHost, count: count() })
    .from(t)
    .where(facetWhere)
    .groupBy(t.targetHost)
    .orderBy(t.targetHost)
    .all()

  return {
    totals,
    buckets,
    bucketMs,
    earliestRetainedAt: earliest,
    facets: { keys, outcomes, ports, hosts },
    openTunnels: openTunnelCount(),
    everLogged: earliest != null,
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}
