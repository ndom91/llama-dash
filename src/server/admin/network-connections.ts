import { and, count, desc, eq, gte, lt, lte, sql } from 'drizzle-orm'
import type {
  NetworkConnectionsPage,
  NetworkOutcome,
  NetworkSummary,
  NetworkSummaryWindow,
} from '../../lib/schemas/network.ts'
import { db, schema } from '../db/index.ts'
import { toNetworkConnection } from '../network-proxy/log.ts'
import { getApiKeyNameMap } from './api-keys.ts'

const t = schema.networkConnections

export type NetworkConnectionFilters = {
  from: number | null
  to: number | null
  keyId: string | null
  host: string | null
  outcome: NetworkOutcome | null
  cursor: string | null
  limit: number
}

/** Newest first. The cursor is the last row's ID; ULIDs sort by creation time. */
export function listNetworkConnections(filters: NetworkConnectionFilters): NetworkConnectionsPage {
  const rows = db
    .select()
    .from(t)
    .where(
      and(
        filters.from != null ? gte(t.startedAt, new Date(filters.from)) : undefined,
        filters.to != null ? lte(t.startedAt, new Date(filters.to)) : undefined,
        filters.keyId ? eq(t.keyId, filters.keyId) : undefined,
        filters.host
          ? sql`${t.targetHost} like ${`%${escapeLike(filters.host.toLowerCase())}%`} escape '\\'`
          : undefined,
        filters.outcome ? eq(t.outcome, filters.outcome) : undefined,
        filters.cursor ? lt(t.id, filters.cursor) : undefined,
      ),
    )
    .orderBy(desc(t.id))
    .limit(filters.limit + 1)
    .all()
  const page = rows.slice(0, filters.limit)
  return {
    items: page.map(toNetworkConnection),
    nextCursor: rows.length > filters.limit ? (page.at(-1)?.id ?? null) : null,
  }
}

const WINDOW_MS: Record<NetworkSummaryWindow, number> = {
  '1h': 60 * 60_000,
  '24h': 24 * 60 * 60_000,
  '7d': 7 * 24 * 60 * 60_000,
}

const TOP_HOSTS_LIMIT = 20

export function getNetworkSummary(window: NetworkSummaryWindow, now = Date.now()): NetworkSummary {
  const since = gte(t.startedAt, new Date(now - WINDOW_MS[window]))
  const denied = sql<number>`coalesce(sum(case when ${t.outcome} not in ('ok', 'idle_timeout') then 1 else 0 end), 0)`
  const bytesUp = sql<number>`coalesce(sum(${t.bytesUp}), 0)`
  const bytesDown = sql<number>`coalesce(sum(${t.bytesDown}), 0)`
  const hosts = sql<number>`count(distinct ${t.targetHost})`

  const totals = db.select({ connections: count(), denied, bytesUp, bytesDown, hosts }).from(t).where(since).get() ?? {
    connections: 0,
    denied: 0,
    bytesUp: 0,
    bytesDown: 0,
    hosts: 0,
  }

  const topHosts = db
    .select({
      targetHost: t.targetHost,
      connections: count(),
      denied,
      bytesUp,
      bytesDown,
      lastSeenAt: sql<number>`max(${t.startedAt})`,
    })
    .from(t)
    .where(since)
    .groupBy(t.targetHost)
    .orderBy(desc(count()))
    .limit(TOP_HOSTS_LIMIT)
    .all()

  const keyNames = getApiKeyNameMap()
  const keys = db
    .select({ keyId: t.keyId, connections: count(), denied, bytesUp, bytesDown, hosts })
    .from(t)
    .where(since)
    .groupBy(t.keyId)
    .orderBy(desc(count()))
    .all()

  return {
    window,
    totals,
    topHosts: topHosts.map((row) => ({ ...row, lastSeenAt: new Date(row.lastSeenAt).toISOString() })),
    keys: keys.map((row) => ({ ...row, keyName: row.keyId ? (keyNames.get(row.keyId) ?? null) : null })),
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}
