import { inferenceEfficiency } from '../../lib/inference-timings.ts'
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm'
import { db, schema, sqliteDb } from '../db/index.ts'
import { getApiKeyName } from './api-keys.ts'
import { requestSummaryColumns } from './request-summary-columns.ts'
import { recentRequests, summarizeRows, toRequestRow } from './requests.ts'

// Jump to the next distinct value in (model, id), including historical peer
// names that no longer appear in config. Match slash suffixes literally.
export function modelLogNames(id: string, configured: string[]) {
  const peers = sqliteDb
    .prepare(`with recursive names(model) as (
   select min(model) from requests
   union all select (select min(model) from requests where model > names.model)
   from names where model is not null
 ) select model from names where substr(model, -length(?)) = ?`)
    .pluck()
    .all(`/${id}`, `/${id}`) as string[]
  return [...new Set([id, ...configured, ...peers])]
}

export function modelAnalytics(id: string, configured: string[]) {
  const names = modelLogNames(id, configured)
  const now = Date.now()
  const recent = recentRequests(inArray(schema.requests.model, names), now, true)
  const successful = recent.filter((r) => r.statusCode >= 200 && r.statusCode < 300 && !r.hasError)
  let tokens = 0
  let decodeMs = 0
  for (const row of successful) {
    if (row.decodeMs == null || row.decodeMs <= 0 || row.completionTokens == null || row.completionTokens <= 0) continue
    tokens += row.completionTokens
    decodeMs += row.decodeMs
  }
  return {
    events: getModelEvents(id),
    stats: {
      ...summarizeRows(recent, now),
      efficiency: inferenceEfficiency(successful),
      decodeTokPerSec: decodeMs > 0 ? (tokens * 1000) / decodeMs : undefined,
    },
    requests: getModelRequests(names, 20),
    keyBreakdown: modelKeyBreakdown(recent),
  }
}

function getModelEvents(modelId: string, windowMs = 86_400_000) {
  const since = new Date(Date.now() - windowMs)
  return db
    .select()
    .from(schema.modelEvents)
    .where(and(eq(schema.modelEvents.modelId, modelId), gte(schema.modelEvents.timestamp, since)))
    .orderBy(desc(schema.modelEvents.timestamp))
    .all()
    .map((e) => ({
      id: e.id,
      modelId: e.modelId,
      event: e.event,
      timestamp: e.timestamp.toISOString(),
    }))
}

export function getModelRequests(names: string[], limit: number, cursor?: string) {
  // A single IN (...) ordered by id can scan the whole log for a rare model.
  // Read at most one page per exact name before merging the newest entries.
  const rows = names
    .flatMap((name) =>
      db
        .select(requestSummaryColumns)
        .from(schema.requests)
        .where(and(eq(schema.requests.model, name), cursor ? lt(schema.requests.id, cursor) : undefined))
        .orderBy(desc(schema.requests.id))
        .limit(limit)
        .all(),
    )
    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, limit)
    .map((r) => toRequestRow(r, null))
  return { rows, nextCursor: rows.length === limit ? rows[rows.length - 1].id : null }
}

function modelKeyBreakdown(recent: ReturnType<typeof recentRequests>) {
  const byKey = new Map<string | null, { requestCount: number; totalTokens: number; errorCount: number }>()
  for (const r of recent) {
    const key = r.keyId ?? null
    const entry = byKey.get(key) ?? { requestCount: 0, totalTokens: 0, errorCount: 0 }
    entry.requestCount++
    entry.totalTokens += r.totalTokens ?? 0
    if (r.statusCode >= 400) entry.errorCount++
    byKey.set(key, entry)
  }

  return [...byKey.entries()]
    .map(([keyId, data]) => ({
      keyId,
      keyName: keyId ? getApiKeyName(keyId) : null,
      ...data,
    }))
    .sort((a, b) => b.requestCount - a.requestCount)
}
