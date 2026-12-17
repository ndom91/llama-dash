import { count, gte, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'

export function readRequestMetrics() {
  const requestRows = db
    .select({
      endpoint: schema.requests.endpoint,
      model: schema.requests.model,
      statusCode: schema.requests.statusCode,
      streamed: schema.requests.streamed,
      count: count(),
    })
    .from(schema.requests)
    .groupBy(schema.requests.endpoint, schema.requests.model, schema.requests.statusCode, schema.requests.streamed)
    .all()

  const tokenRows = db
    .select({
      model: schema.requests.model,
      promptTokens: sql<number>`coalesce(sum(${schema.requests.promptTokens}), 0)`,
      completionTokens: sql<number>`coalesce(sum(${schema.requests.completionTokens}), 0)`,
      cacheCreationTokens: sql<number>`coalesce(sum(${schema.requests.cacheCreationTokens}), 0)`,
      cacheReadTokens: sql<number>`coalesce(sum(${schema.requests.cacheReadTokens}), 0)`,
      totalTokens: sql<number>`coalesce(sum(${schema.requests.totalTokens}), 0)`,
    })
    .from(schema.requests)
    .groupBy(schema.requests.model)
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
