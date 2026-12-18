import { inferenceEfficiency } from '../../lib/inference-timings.ts'
import { checkAnalyticsCancellation } from '../db/analytics-cancel.ts'
import { histogramBucketMs } from './histogram-buckets.ts'
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from 'drizzle-orm'
import {
  isSetFilterActive,
  REQUEST_HOST_FILTER_NONE,
  REQUEST_KEY_FILTER_NONE,
  REQUEST_KEY_FILTER_PROXY,
  requestKeyNameFilterValue,
  requestMatchesKeyFilter,
  type SetFilter,
} from '../../lib/request-filters.ts'
import { requestTimeBounds, type RequestTimeFilter, type RequestInterval } from '../../lib/request-timeframe.ts'
import { parseRequestCursor, type RequestSort, type SortKey } from '../../lib/request-sort.ts'
import type { ApiKeyStats } from '../../lib/schemas/api-key.ts'
import type { ApiHistogramBucket, ApiRequest } from '../../lib/schemas/request'
import { db, schema, sqliteDb } from '../db/index.ts'
import { getRequestStats as snapshotRequestStats } from '../request-stats.ts'
import { readBodies } from '../payload-codec.ts'
import { getRecentBodies } from '../proxy/recent-bodies.ts'
import { getApiKeyName, getApiKeyNameMap } from './api-keys.ts'
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import { requestSummaryColumns } from './request-summary-columns.ts'

let caseFoldRegistered = false

const INFERENCE_REQUEST_SQL = "request_class = 'inference'"

type RequestSummarySource = Pick<
  typeof schema.requests.$inferSelect,
  | 'id'
  | 'startedAt'
  | 'durationMs'
  | 'requestClass'
  | 'method'
  | 'endpoint'
  | 'model'
  | 'statusCode'
  | 'promptTokens'
  | 'completionTokens'
  | 'totalTokens'
  | 'cacheCreationTokens'
  | 'cacheReadTokens'
  | 'costUsd'
  | 'streamed'
  | 'error'
  | 'clientHost'
  | 'clientName'
  | 'endUserId'
  | 'sessionId'
  | 'routingRuleName'
  | 'routingActionType'
  | 'routingAuthMode'
  | 'routingPreserveAuthorization'
  | 'routingTargetType'
  | 'routingTargetBaseUrl'
  | 'routingTargetCredentialId'
  | 'routingRoutedModel'
  | 'credentialInjectionJson'
>

function inferenceRequest() {
  return eq(schema.requests.requestClass, 'inference')
}

export function toRequestRow(row: RequestSummarySource, keyName: string | null): ApiRequest {
  return {
    id: row.id,
    startedAt: row.startedAt.toISOString(),
    durationMs: row.durationMs,
    requestClass: row.requestClass,
    method: row.method,
    endpoint: row.endpoint,
    model: row.model,
    statusCode: row.statusCode,
    promptTokens: row.promptTokens,
    completionTokens: row.completionTokens,
    totalTokens: row.totalTokens,
    cacheCreationTokens: row.cacheCreationTokens,
    cacheReadTokens: row.cacheReadTokens,
    costUsd: row.costUsd,
    streamed: row.streamed,
    error: row.error,
    keyName,
    clientHost: row.clientHost,
    clientName: row.clientName,
    endUserId: row.endUserId,
    sessionId: row.sessionId,
    routingRuleName: row.routingRuleName,
    routingActionType: row.routingActionType,
    routingAuthMode: row.routingAuthMode,
    routingPreserveAuthorization: row.routingPreserveAuthorization,
    routingTargetType: row.routingTargetType,
    routingTargetBaseUrl: row.routingTargetBaseUrl,
    routingTargetCredentialId: row.routingTargetCredentialId,
    routingRoutedModel: row.routingRoutedModel,
    credentialInjectionJson: row.credentialInjectionJson,
  }
}

// Last-30-minute totals and per-minute sparklines for the requests matching `where`.
export function summarizeRecentRequests(where: SQL | undefined): ApiKeyStats {
  const now = Date.now()
  return summarizeRows(recentRequests(where, now), now)
}

export function recentRequests(where: SQL | undefined, now: number, includeEfficiency = false) {
  const thirtyMinAgo = new Date(now - 30 * 60_000)
  return db
    .select({
      startedAt: schema.requests.startedAt,
      keyId: schema.requests.keyId,
      durationMs: schema.requests.durationMs,
      statusCode: schema.requests.statusCode,
      totalTokens: schema.requests.totalTokens,
      completionTokens: schema.requests.completionTokens,
      ...(includeEfficiency && {
        hasError: sql<number>`${schema.requests.error} is not null`,
        decodeMs: schema.requests.decodeMs,
        freshPromptTokens: schema.requests.freshPromptTokens,
        reusedPromptTokens: schema.requests.reusedPromptTokens,
        draftTokens: schema.requests.draftTokens,
        acceptedDraftTokens: schema.requests.acceptedDraftTokens,
      }),
    })
    .from(schema.requests)
    .where(and(where, gte(schema.requests.startedAt, thirtyMinAgo)))
    .orderBy(asc(schema.requests.startedAt))
    .all()
}

export function summarizeRows(recent: ReturnType<typeof recentRequests>, now: number): ApiKeyStats {
  const thirtyMinAgo = new Date(now - 30 * 60_000)
  const totalRequests = recent.length
  const errorCount = recent.filter((r) => r.statusCode >= 400).length
  const errorRate = totalRequests > 0 ? (errorCount / totalRequests) * 100 : 0

  const durations = recent.map((r) => r.durationMs)
  const avgDurationMs = durations.length > 0 ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length) : 0

  const tokRates = recent
    .filter((r) => r.completionTokens != null && r.durationMs > 0)
    .map((r) => (r.completionTokens! / r.durationMs) * 1000)
  const avgTokPerSec = tokRates.length > 0 ? Math.round(tokRates.reduce((s, t) => s + t, 0) / tokRates.length) : 0

  const totalPromptTokens = recent.reduce((s, r) => s + (r.totalTokens ?? 0) - (r.completionTokens ?? 0), 0)
  const totalCompletionTokens = recent.reduce((s, r) => s + (r.completionTokens ?? 0), 0)

  const startBucket = Math.floor(thirtyMinAgo.getTime() / 60_000)
  const endBucket = Math.floor(now / 60_000)
  const count = endBucket - startBucket + 1
  const reqs = new Array<number>(count).fill(0)
  const toks = new Array<number>(count).fill(0)

  for (const r of recent) {
    const idx = Math.floor(r.startedAt.getTime() / 60_000) - startBucket
    if (idx >= 0 && idx < count) {
      reqs[idx]++
      toks[idx] += r.totalTokens ?? 0
    }
  }

  return {
    totalRequests,
    errorCount,
    errorRate,
    avgDurationMs,
    avgTokPerSec,
    totalPromptTokens,
    totalCompletionTokens,
    sparklines: { reqs, toks },
  }
}

export type RequestSearchOptions = RequestSort &
  RequestTimeFilter & {
    ranges?: RequestInterval[]
    cursor?: string
    includeMcp?: boolean
    minutes?: number[]
    status?: 'ok' | 'err'
    search?: string
    models?: SetFilter
    keys?: SetFilter
    routing?: SetFilter
    hosts?: SetFilter
    client?: string
    endUser?: string
    session?: string
  }

/**
 * SQL for one multi-select filter. `matchAny` builds "the row matches one of these values"; an
 * exclusion negates it, treating NULL comparisons as non-matches so NULL columns are kept.
 */
function setFilterWhere(filter: SetFilter | undefined, matchAny: (values: string[]) => SQL | undefined) {
  if (!filter || !isSetFilterActive(filter)) return undefined
  if (filter.values.length === 0) return sql`0`
  const match = matchAny([...filter.values]) ?? sql`0`
  // Inclusions stay bare so SQLite can still use column indexes; NULL is falsy in WHERE anyway.
  return filter.mode === 'include' ? match : sql`not coalesce(${match}, 0)`
}

function keyFilterSql(values: string[]) {
  const keyMap = getApiKeyNameMap()
  const keyIds = [...keyMap]
    .filter(([, name]) => values.some((key) => requestMatchesKeyFilter({ keyName: name, routingAuthMode: null }, key)))
    .map(([id]) => id)
  const noKey = (mode: string | null) =>
    values.some((key) => requestMatchesKeyFilter({ keyName: null, routingAuthMode: mode }, key))
  const missingKey = keyMap.size
    ? or(isNull(schema.requests.keyId), notInArray(schema.requests.keyId, [...keyMap.keys()]))
    : sql`1 = 1`
  return or(
    keyIds.length ? inArray(schema.requests.keyId, keyIds) : undefined,
    noKey('passthrough') ? and(missingKey, eq(schema.requests.routingAuthMode, 'passthrough')) : undefined,
    noKey(null)
      ? and(
          missingKey,
          or(isNull(schema.requests.routingAuthMode), sql`${schema.requests.routingAuthMode} != 'passthrough'`),
        )
      : undefined,
    sql`0`,
  )
}

// Contentless FTS stores trigrams without positions. Bound the intersection for
// long filters, then verify every candidate against the original fields below.
function searchCandidates(value: string) {
  const needle = value.toLowerCase()
  if (needle.length < 3 || needle.includes('\0')) return
  // The migration puts every non-ASCII row in this additional candidate set.
  const unicode = '"★★★"'
  const grams = new Set<string>()
  if (Buffer.byteLength(needle) === needle.length) {
    for (let i = 0; i <= needle.length - 3 && grams.size < 12; i++) {
      grams.add(`"${needle.slice(i, i + 3).replaceAll('"', '""')}"`)
    }
  }
  const match = grams.size ? `${[...grams].join(' AND ')} OR ${unicode}` : unicode
  return sql`requests.rowid in (select rowid from request_search where request_search match ${match})`
}

function requestWhere(opts: RequestSearchOptions, requestClass: 'inference' | 'mcp_relay' | undefined) {
  if (!caseFoldRegistered && (opts.search || opts.client || opts.endUser || opts.session)) {
    // SQLite's built-in lower() is ASCII-only; match the browser's Unicode case folding.
    sqliteDb.function('llama_dash_lower', { deterministic: true }, (value: string | number | null) => {
      checkAnalyticsCancellation()
      return String(value ?? '').toLowerCase()
    })
    caseFoldRegistered = true
  }
  const contains = (column: SQLWrapper, value: string) =>
    sql`instr(llama_dash_lower(${column}), ${value.toLowerCase()}) > 0`
  const bounds = requestTimeBounds(opts)
  const text = opts.search || opts.client || opts.endUser || opts.session
  return and(
    text ? searchCandidates(text) : undefined,
    bounds.from !== undefined ? gte(schema.requests.startedAt, new Date(bounds.from)) : undefined,
    bounds.to !== undefined ? lt(schema.requests.startedAt, new Date(bounds.to)) : undefined,
    requestCursorWhere(opts),
    requestClass ? eq(schema.requests.requestClass, requestClass) : undefined,
    opts.status === 'err'
      ? gte(schema.requests.statusCode, 400)
      : opts.status === 'ok'
        ? and(gte(schema.requests.statusCode, 200), lt(schema.requests.statusCode, 400))
        : undefined,
    opts.ranges?.length
      ? or(
          ...opts.ranges.map((range) =>
            and(
              gte(schema.requests.startedAt, new Date(range.from)),
              lt(schema.requests.startedAt, new Date(range.to)),
            ),
          ),
        )
      : undefined,
    opts.minutes?.length
      ? or(
          ...opts.minutes.map((minute) =>
            and(
              gte(schema.requests.startedAt, new Date(minute)),
              lt(schema.requests.startedAt, new Date(minute + 60_000)),
            ),
          ),
        )
      : undefined,
    setFilterWhere(opts.models, (values) => inArray(schema.requests.model, values)),
    setFilterWhere(opts.keys, keyFilterSql),
    setFilterWhere(opts.routing, (values) =>
      or(
        values.includes('routed') ? sql`${schema.requests.routingActionType} is not null` : undefined,
        values.includes('unrouted') ? isNull(schema.requests.routingActionType) : undefined,
      ),
    ),
    setFilterWhere(opts.hosts, (values) =>
      or(
        values.includes(REQUEST_HOST_FILTER_NONE) ? isNull(schema.requests.clientHost) : undefined,
        inArray(
          schema.requests.clientHost,
          values.filter((v) => v !== REQUEST_HOST_FILTER_NONE),
        ),
      ),
    ),
    opts.client ? contains(schema.requests.clientName, opts.client) : undefined,
    opts.endUser ? contains(schema.requests.endUserId, opts.endUser) : undefined,
    opts.session ? contains(schema.requests.sessionId, opts.session) : undefined,
    opts.search
      ? or(
          ...[
            schema.requests.endpoint,
            schema.requests.method,
            schema.requests.model,
            schema.requests.clientName,
            schema.requests.clientHost,
            schema.requests.endUserId,
            schema.requests.sessionId,
            schema.requests.statusCode,
          ].map((column) => contains(column, opts.search!)),
        )
      : undefined,
  )
}

function requestSortColumn(opts: RequestSort, columns: Record<'id' | SortKey, AnySQLiteColumn> = schema.requests) {
  switch (opts.sortKey) {
    case 'startedAt':
      return columns.startedAt
    case 'durationMs':
      return columns.durationMs
    case 'statusCode':
      return columns.statusCode
    case 'totalTokens':
      return sql`coalesce(${columns.totalTokens}, 0)`
    default:
      return columns.id
  }
}

function requestCursorWhere(opts: RequestSearchOptions) {
  if (!opts.cursor) return undefined
  if (!opts.sortKey) return lt(schema.requests.id, opts.cursor)
  const cursor = parseRequestCursor(opts.cursor, opts)
  if (!cursor) throw new Error('Invalid request cursor')
  const column = requestSortColumn(opts)
  return opts.sortDir === 'asc'
    ? sql`(${column}, ${schema.requests.id}) > (${cursor.value}, ${cursor.id})`
    : sql`(${column}, ${schema.requests.id}) < (${cursor.value}, ${cursor.id})`
}

export function listRecentRequests(opts: RequestSearchOptions & { limit: number }): Array<ApiRequest> {
  const keyMap = getApiKeyNameMap()
  const where = requestWhere(opts, opts.includeMcp ? undefined : 'inference')
  const order = opts.sortDir === 'asc' ? asc : desc
  const page = (filter: SQL | undefined) =>
    db
      .select({ ...requestSummaryColumns, keyId: schema.requests.keyId })
      .from(schema.requests)
      .where(filter)
      .orderBy(order(requestSortColumn(opts)), order(schema.requests.id))
      .limit(opts.limit)

  // Each numeric index starts with request_class. Only the first N matches
  // from either class can contribute to the first N of their merged order.
  // Keep the single candidate lookup for text searches.
  const mixedNumeric =
    opts.includeMcp &&
    opts.sortKey &&
    opts.sortKey !== 'startedAt' &&
    !(opts.search || opts.client || opts.endUser || opts.session)
  const branch = (kind: 'inference' | 'mcp_relay') =>
    db.select().from(page(and(where, eq(schema.requests.requestClass, kind))).as(kind))
  const rows = mixedNumeric
    ? db
        .select()
        .from(branch('inference').unionAll(branch('mcp_relay')).as('matches'))
        .orderBy((columns) => [order(requestSortColumn(opts, columns)), order(columns.id)])
        .limit(opts.limit)
        .all()
    : page(where).all()

  return rows.map((r) => toRequestRow(r, r.keyId ? (keyMap.get(r.keyId) ?? null) : null))
}

export function requestFilterOptions() {
  const models = db
    .selectDistinct({ value: schema.requests.model })
    .from(schema.requests)
    .all()
    .map((r) => r.value)
    .filter((v): v is string => !!v)
  const hosts = db
    .selectDistinct({ value: schema.requests.clientHost })
    .from(schema.requests)
    .all()
    .map((r) => r.value)
    .filter((v): v is string => !!v)
  const keys = [...new Set(getApiKeyNameMap().values())].filter(Boolean)
  const systemKeys = db
    .select({ name: schema.apiKeys.name })
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.system, true))
    .all()
    .map((r) => r.name)
  return { models: models.sort(), hosts: hosts.sort(), keys: keys.sort(), systemKeys: systemKeys.sort() }
}

/** Per-option request counts for the filter popovers, scoped to the time range only. */
export function requestFilterCounts(opts: RequestTimeFilter & { includeMcp?: boolean }) {
  const bounds = requestTimeBounds(opts)
  const where = and(
    bounds.from !== undefined ? gte(schema.requests.startedAt, new Date(bounds.from)) : undefined,
    bounds.to !== undefined ? lt(schema.requests.startedAt, new Date(bounds.to)) : undefined,
    opts.includeMcp ? undefined : eq(schema.requests.requestClass, 'inference'),
  )
  const count = sql<number>`count(*)`
  const grouped = <T>(column: SQL | AnySQLiteColumn) =>
    db
      .select({ value: sql<T>`${column}`, count })
      .from(schema.requests)
      .where(where)
      .groupBy(column)
      .all()
  const tally = (out: Record<string, number>, value: string, n: number) => {
    out[value] = (out[value] ?? 0) + n
  }

  const models: Record<string, number> = {}
  for (const r of grouped<string | null>(schema.requests.model)) if (r.value) tally(models, r.value, r.count)
  const hosts: Record<string, number> = {}
  for (const r of grouped<string | null>(schema.requests.clientHost))
    tally(hosts, r.value ?? REQUEST_HOST_FILTER_NONE, r.count)
  const routing: Record<string, number> = {}
  for (const r of grouped<number>(sql`${schema.requests.routingActionType} is null`))
    tally(routing, r.value ? 'unrouted' : 'routed', r.count)

  const keyMap = getApiKeyNameMap()
  const passthrough = sql<number>`coalesce(${schema.requests.routingAuthMode} = 'passthrough', 0)`
  const keys: Record<string, number> = {}
  for (const r of db
    .select({ keyId: schema.requests.keyId, passthrough, count })
    .from(schema.requests)
    .where(where)
    .groupBy(schema.requests.keyId, passthrough)
    .all()) {
    const name = r.keyId ? keyMap.get(r.keyId) : undefined
    let value = REQUEST_KEY_FILTER_NONE
    if (name) value = requestKeyNameFilterValue(name)
    else if (r.passthrough) value = REQUEST_KEY_FILTER_PROXY
    tally(keys, value, r.count)
  }
  return { models, keys, hosts, routing }
}

export function countMatchingRequests(opts: RequestSearchOptions): number {
  return (
    db
      .select({ count: sql<number>`count(*)` })
      .from(schema.requests)
      .where(requestWhere({ ...opts, cursor: undefined }, opts.includeMcp ? undefined : 'inference'))
      .get()?.count ?? 0
  )
}

export function countRecentMcpRequests(opts: RequestSearchOptions): number {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(schema.requests)
    .where(requestWhere(opts, 'mcp_relay'))
    .get()
  return row?.count ?? 0
}

function toRequestMetadata(row: typeof schema.requests.$inferSelect, keyName: string | null) {
  return {
    ...toRequestRow(row, keyName),
    streamCloseMs: row.streamCloseMs,
    prefillMs: row.prefillMs,
    decodeMs: row.decodeMs,
    efficiency: inferenceEfficiency([row]),
    firstOutputMs: row.firstOutputMs,
    outputSpanMs: row.outputSpanMs,
    routingRuleId: row.routingRuleId,
    routingRequestedModel: row.routingRequestedModel,
    routingRejectReason: row.routingRejectReason,
  }
}

export const bodyColumns = {
  requestBody: schema.requestPayloads.requestBody,
  responseBody: schema.requestPayloads.responseBody,
  requestBodyZstd: schema.requestPayloads.requestBodyZstd,
  responseBodyZstd: schema.requestPayloads.responseBodyZstd,
}

export function getRequestMetadataById(id: string) {
  const columns = getTableColumns(schema.requests)
  const row = db.select(columns).from(schema.requests).where(eq(schema.requests.id, id)).get()
  if (!row) return null
  return toRequestMetadata(row, row.keyId ? getApiKeyName(row.keyId) : null)
}

export async function getRequestPayloadsById(id: string) {
  const row = db
    .select({
      requestHeaders: schema.requestPayloads.requestHeaders,
      responseHeaders: schema.requestPayloads.responseHeaders,
      ...bodyColumns,
    })
    .from(schema.requests)
    .leftJoin(schema.requestPayloads, eq(schema.requestPayloads.requestId, schema.requests.id))
    .where(eq(schema.requests.id, id))
    .get()
  if (!row) return null
  return {
    requestHeaders: row.requestHeaders,
    responseHeaders: row.responseHeaders,
    ...(await readBodies(row, getRecentBodies(id))),
  }
}

// Older rows can still be associated when their captured headers survived retention.
export function sessionEntries(id: string, cursor: string | undefined, order: 'asc' | 'desc', limit: number) {
  const anchor = db
    .select({ sessionId: schema.requests.sessionId, headers: schema.requestPayloads.requestHeaders })
    .from(schema.requests)
    .leftJoin(schema.requestPayloads, eq(schema.requestPayloads.requestId, schema.requests.id))
    .where(eq(schema.requests.id, id))
    .get()
  if (!anchor) return null
  let sessionId = anchor.sessionId
  if (!sessionId && anchor.headers) {
    try {
      const headers = JSON.parse(anchor.headers) as Record<string, unknown>
      const value = headers['x-claude-code-session-id'] ?? headers['session-id']
      if (typeof value === 'string') sessionId = value.trim() || null
    } catch {}
  }
  if (!sessionId) return { sessionId: null, entries: [] }
  // The log ID is assigned on completion, so order by request start time and
  // use ID only as a tie-breaker. The cursor carries both values so it remains
  // usable if the boundary request is pruned between pages.
  let cursorTime: number | undefined
  let cursorId: string | undefined
  if (cursor) {
    const match = /^(\d+):([a-zA-Z0-9_]+)$/.exec(cursor)
    if (match) {
      cursorTime = Number(match[1])
      cursorId = match[2]
    } else {
      // Accept cursors issued by the previous version while clients reload.
      const row = db
        .select({ startedAt: schema.requests.startedAt })
        .from(schema.requests)
        .where(eq(schema.requests.id, cursor))
        .get()
      if (!row) return { sessionId, entries: [] }
      cursorTime = row.startedAt.getTime()
      cursorId = cursor
    }
  }
  const cursorClause = cursorId ? `and (started_at, id) ${order === 'desc' ? '<' : '>'} (?, ?)` : ''
  const direction = order === 'desc' ? 'desc' : 'asc'
  const args = [sessionId, ...(cursorId ? [cursorTime!, cursorId] : [])]
  // SQLite merges both ordered indexes and stops after the lookahead row.
  const entries = sqliteDb
    .prepare(`select page.*, s.stored_bytes + s.saved_bytes as bytes, s.saved_bytes is null and s.stored_bytes is not null as unknownSize
    from (select id, started_at as startedAt from requests indexed by idx_requests_session_started_id
    where session_id = ? and request_class = 'inference' ${cursorClause}
    union all select id, started_at as startedAt from legacy_sessions
    where session_id = ? ${cursorClause}
    order by startedAt ${direction}, id ${direction} limit ?) page
    left join request_payload_sizes s on s.request_id=page.id
    order by page.startedAt ${direction}, page.id ${direction}`)
    .all(...args, ...args, limit + 1) as Array<{
    id: string
    startedAt: number
    bytes: number | null
    unknownSize: number
  }>
  return { sessionId, entries }
}

export function getRequestStats() {
  return snapshotRequestStats(sqliteDb)
}

export function getFilteredRequestHistogram(opts: RequestSearchOptions) {
  const now = Date.now()
  const bounds = requestTimeBounds(opts, now)
  const requestClass = opts.includeMcp ? undefined : 'inference'
  const earliest =
    db
      .select({ time: sql<number | null>`min(${schema.requests.startedAt})` })
      .from(schema.requests)
      .where(requestClass ? eq(schema.requests.requestClass, requestClass) : undefined)
      .get()?.time ?? null
  const from = bounds.from ?? Math.min(earliest ?? now - 3_600_000, now - 60_000)
  const to = bounds.to ?? now + 1
  const bucketMs = histogramBucketMs(from, to)
  const first = Math.floor(from / bucketMs)
  const last = Math.ceil(to / bucketMs) - 1
  const bucket = sql<number>`cast(${schema.requests.startedAt} / ${bucketMs} as integer)`
  const rows = db
    .select({
      bucket,
      total: sql<number>`count(*)`,
      errors: sql<number>`sum(case when ${schema.requests.statusCode} >= 400 then 1 else 0 end)`,
    })
    .from(schema.requests)
    .where(
      requestWhere(
        { ...opts, timeframe: 'custom', from, to, cursor: undefined, ranges: undefined, minutes: undefined },
        requestClass,
      ),
    )
    .groupBy(bucket)
    .all()
  const counts = new Map(rows.map((row) => [row.bucket, row]))
  const buckets = Array.from({ length: last - first + 1 }, (_, i) => ({
    timestamp: (first + i) * bucketMs,
    total: counts.get(first + i)?.total ?? 0,
    errors: counts.get(first + i)?.errors ?? 0,
  }))
  return { buckets, bucketMs, from, to, earliestRetainedAt: earliest }
}

export function getRequestHistogram(windowMs = 3_600_000, bucketMs = 60_000): Array<ApiHistogramBucket> {
  const now = Date.now()
  const sinceMs = now - windowMs

  const rows = sqliteDb
    .prepare(
      `select
        cast(started_at / ? as integer) as bucket,
        count(*) as total,
        sum(case when status_code >= 400 then 1 else 0 end) as errors
      from requests
      where ${INFERENCE_REQUEST_SQL} and started_at >= ?
      group by bucket
      order by bucket`,
    )
    .all(bucketMs, sinceMs) as Array<{ bucket: number; total: number; errors: number | null }>

  const startBucket = Math.floor(sinceMs / bucketMs)
  const endBucket = Math.floor(now / bucketMs)
  const count = endBucket - startBucket + 1
  const totals = new Array<number>(count).fill(0)
  const errors = new Array<number>(count).fill(0)

  for (const row of rows) {
    const idx = row.bucket - startBucket
    if (idx >= 0 && idx < count) {
      totals[idx] = row.total
      errors[idx] = row.errors ?? 0
    }
  }

  const result: Array<ApiHistogramBucket> = []
  for (let i = 0; i < count; i++) {
    result.push({
      timestamp: (startBucket + i) * bucketMs,
      total: totals[i],
      errors: errors[i],
    })
  }
  return result
}

export function getAdjacentIds(id: string): { prevId: string | null; nextId: string | null } {
  const prev = db
    .select({ id: schema.requests.id })
    .from(schema.requests)
    .where(and(gt(schema.requests.id, id), inferenceRequest()))
    .orderBy(asc(schema.requests.id))
    .limit(1)
    .get()
  const next = db
    .select({ id: schema.requests.id })
    .from(schema.requests)
    .where(and(lt(schema.requests.id, id), inferenceRequest()))
    .orderBy(desc(schema.requests.id))
    .limit(1)
    .get()
  return { prevId: prev?.id ?? null, nextId: next?.id ?? null }
}
