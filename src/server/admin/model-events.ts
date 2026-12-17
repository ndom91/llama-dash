import { gte, sql } from 'drizzle-orm'
import { db, schema, sqliteDb } from '../db/index.ts'
import { residentModelLoads } from '../db/model-events.ts'

export function getModelTimeline(windowMs = 30 * 60_000) {
  const since = new Date(Date.now() - windowMs)

  const inWindow = db
    .select()
    .from(schema.modelEvents)
    .where(gte(schema.modelEvents.timestamp, since))
    .orderBy(schema.modelEvents.timestamp, sql`rowid`)
    .all()

  return [...residentModelLoads(since), ...inWindow]
}

export function modelBuckets(since: number, bucketMs: number, cutoff?: number) {
  return sqliteDb
    .prepare(`
    select model, count(*) as count, sum(status_code >= 400) as errors, max(started_at) as lastAt
    from requests where request_class = 'inference' and started_at >= ? and model is not null
      ${cutoff == null ? '' : 'and rowid <= ?'}
    group by model, cast(started_at / ? as integer)
  `)
    .all(since, ...(cutoff == null ? [] : [cutoff]), bucketMs) as Array<{
    model: string
    count: number
    errors: number
    lastAt: number
  }>
}
