import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { ALL_SET_FILTER } from '../../lib/request-filters.ts'
import { diagnoseRequest } from '../../lib/request-diagnosis.ts'
import type { ProxyTiming } from '../../lib/schemas/request-context.ts'
import { db, schema, sqliteDb } from '../db/index.ts'
import { listNetworkConnections } from './network-connections.ts'
import { sessionEntries } from './requests.ts'

const r = schema.requests
const columns = {
  id: r.id,
  startedAt: sql<number>`started_at`,
  durationMs: r.durationMs,
  statusCode: r.statusCode,
  model: r.model,
  endpoint: r.endpoint,
  promptTokens: r.promptTokens,
  completionTokens: r.completionTokens,
  streamed: r.streamed,
  proxyTimingJson: r.proxyTimingJson,
  error: r.error,
}
export function readTiming(raw: string | null): ProxyTiming {
  return raw ? JSON.parse(raw) : {}
}

function networkAround(client: string, time: number) {
  const from = Math.max(0, time - 60000)
  const to = time + 60001
  const { items } = listNetworkConnections({
    client,
    from,
    to,
    keys: ALL_SET_FILTER,
    ports: ALL_SET_FILTER,
    outcomes: ALL_SET_FILTER,
    hosts: ALL_SET_FILTER,
    host: null,
    ranges: [],
    cursor: null,
    limit: 6,
    includeTotal: false,
  })
  if (items.length)
    return {
      client,
      from,
      to,
      rows: items.map(({ id, startedAt, durationMs, targetHost, targetPort, outcome }) => ({
        id,
        startedAt,
        durationMs,
        targetHost,
        targetPort,
        outcome,
      })),
    }
}

function sessionAround(id: string, time: number) {
  const cursor = `${time}:${id}`
  const before = sessionEntries(id, cursor, 'desc', 2)
  if (!before?.sessionId) return
  const { sessionId } = before
  const after = sessionEntries(id, cursor, 'asc', 2)
  const ids = [...before.entries.slice(0, 2), ...(after?.entries.slice(0, 2) ?? [])].map((entry) => entry.id)
  // Use the same start-time/ID ordering and legacy fallback as the transcript.
  const counts = sqliteDb
    .prepare(`select count(*) as total, count(*) filter(where (started_at,id)<(?,?)) as earlier
    from (select started_at,id from requests where session_id=? and request_class='inference'
    union all select started_at,id from legacy_sessions where session_id=?)`)
    .get(time, id, sessionId, sessionId) as { total: number; earlier: number }
  const rows = db
    .select(columns)
    .from(r)
    .where(inArray(r.id, [id, ...ids]))
    .orderBy(asc(r.startedAt), asc(r.id))
    .all()
  return {
    kind: 'session' as const,
    sessionId,
    total: counts.total,
    firstTurn: counts.earlier + 1 - Math.min(2, before.entries.length),
    rows,
  }
}

function keyAround(id: string, keyId: string, time: number, cold: boolean) {
  // For a cold start, look forward for warm follow-ups. Other calls look back.
  const order = cold ? asc : desc
  const range = cold
    ? sql`(started_at,id)>(${time},${id}) and started_at<=${time + 900000}`
    : sql`(started_at,id)<(${time},${id}) and started_at>=${time - 900000}`
  return db
    .select(columns)
    .from(r)
    .where(and(eq(r.requestClass, 'inference'), eq(r.keyId, keyId), range))
    .orderBy(order(r.startedAt), order(r.id))
    .limit(18)
    .all()
}

export function requestContextSnapshot(id: string, networkEnabled: boolean) {
  const row = db
    .select({
      ...columns,
      keyId: r.keyId,
      clientHost: r.clientHost,
      requestClass: r.requestClass,
      cacheReadTokens: r.cacheReadTokens,
      freshPromptTokens: r.freshPromptTokens,
      prefillMs: r.prefillMs,
      decodeMs: r.decodeMs,
      streamCloseMs: r.streamCloseMs,
      firstOutputMs: r.firstOutputMs,
      outputSpanMs: r.outputSpanMs,
    })
    .from(r)
    .where(eq(r.id, id))
    .get()
  if (!row) return null
  const timing = readTiming(row.proxyTimingJson)
  const { load } = timing
  const session = row.requestClass === 'inference' ? sessionAround(id, row.startedAt) : undefined
  const cold = diagnoseRequest({ ...row, load })?.kind === 'cold_start'
  const following = !session && cold && row.keyId ? keyAround(id, row.keyId, row.startedAt, true) : []
  const related =
    session ??
    (row.keyId && row.requestClass === 'inference'
      ? {
          kind: 'key' as const,
          rows: [row, ...(following.length ? following : keyAround(id, row.keyId, row.startedAt, false))],
        }
      : undefined)
  const network =
    networkEnabled && row.clientHost && row.requestClass === 'inference'
      ? networkAround(row.clientHost, row.startedAt)
      : undefined
  let requestId: string | undefined
  if (load?.unload && load.initiatorAt != null) {
    // Completion IDs aren't available at dispatch. Resolve the first waiter
    // only if its logged model and observed ready instant also match.
    requestId = db
      .select({ id: r.id })
      .from(r)
      .where(
        and(
          eq(r.startedAt, new Date(load.initiatorAt)),
          sql`json_extract(proxy_timing_json,'$.load.model')=${load.model}
          and started_at+json_extract(proxy_timing_json,'$.load.ready')=${row.startedAt + load.ready}`,
        ),
      )
      .orderBy(asc(r.id))
      .get()?.id
  }
  const swap = load?.unload ? { resident: load.unload.model, model: load.model, ttl: load.ttl, requestId } : undefined
  return { row, timing, related, network, swap }
}
