import { count, gte, inArray, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'

const ENDPOINT_ALLOWLIST = [
  '/v1/chat/completions',
  '/v1/messages',
  '/v1/messages/count_tokens',
  '/v1/embeddings',
  '/v1/models',
  '/v1/audio/transcriptions',
  '/v1/audio/speech',
  '/v1/realtime',
  '/v1/images/generations',
  '/audioapi/v1/tasks/run',
  '/completion',
  '/rerank',
  '/reranking',
  '/sdapi/v1/txt2img',
  '/sdapi/v1/img2img',
]

export function readRequestMetrics() {
  // Aggregate on the exported labels so each series occurs once per scrape.
  const endpoint = sql<string>`case when ${inArray(schema.requests.endpoint, ENDPOINT_ALLOWLIST)}
    then ${schema.requests.endpoint} else 'other' end`
  const model = sql<string>`coalesce(nullif(${schema.requests.model}, ''), 'unknown')`
  const statusClass = sql<string>`case when ${schema.requests.statusCode} between 100 and 599
    then cast(${schema.requests.statusCode} / 100 as integer) || 'xx' else 'other' end`
  const requestRows = db
    .select({
      endpoint,
      model,
      statusClass,
      streamed: schema.requests.streamed,
      count: count(),
    })
    .from(schema.requests)
    .groupBy(endpoint, model, statusClass, schema.requests.streamed)
    .all()

  const tokenRows = db
    .select({
      model,
      promptTokens: sql<number>`coalesce(sum(${schema.requests.promptTokens}), 0)`,
      completionTokens: sql<number>`coalesce(sum(${schema.requests.completionTokens}), 0)`,
      cacheCreationTokens: sql<number>`coalesce(sum(${schema.requests.cacheCreationTokens}), 0)`,
      cacheReadTokens: sql<number>`coalesce(sum(${schema.requests.cacheReadTokens}), 0)`,
      totalTokens: sql<number>`coalesce(sum(${schema.requests.totalTokens}), 0)`,
    })
    .from(schema.requests)
    .groupBy(model)
    .all()

  const thirtyMinutesAgo = new Date(Date.now() - 30 * 60_000)
  const latencyRows = db
    .select({ durationMs: schema.requests.durationMs })
    .from(schema.requests)
    .where(gte(schema.requests.startedAt, thirtyMinutesAgo))
    .all()

  const credentialInjectionRow = db
    .select({
      success: sql<number>`coalesce(sum(case when ${schema.requests.credentialInjectionJson} is not null and json_valid(${schema.requests.credentialInjectionJson}) then coalesce(json_extract(${schema.requests.credentialInjectionJson}, '$.count'), 0) else 0 end), 0)`,
      failure: sql<number>`coalesce(sum(case when ${schema.requests.credentialInjectionJson} is not null and (not json_valid(${schema.requests.credentialInjectionJson}) or json_extract(${schema.requests.credentialInjectionJson}, '$.error') is not null) then 1 else 0 end), 0)`,
    })
    .from(schema.requests)
    .get()

  const latencies = latencyRows.map((row) => row.durationMs).sort((a, b) => a - b)
  const percentile = (p: number) => (latencies.length ? latencies[Math.floor((latencies.length - 1) * p)] / 1000 : 0)
  return { requestRows, tokenRows, credentialInjectionRow, p50: percentile(0.5), p95: percentile(0.95) }
}
