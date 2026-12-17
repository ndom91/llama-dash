import { gte, sql } from 'drizzle-orm'
import type { ApiModelActivity, ApiModelActivityEntry } from '../../lib/schemas/model.ts'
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

/** Ticks per window. 1h → 15s buckets, 24h → 6min buckets. */
export const MODEL_ACTIVITY_BUCKETS = 240

/** Per-model inference request counts, bucketed so the payload stays bounded regardless of traffic. */
export function getModelActivity(windowMs: number, now = Date.now()): ApiModelActivity {
  const bucketMs = Math.max(1000, Math.ceil(windowMs / MODEL_ACTIVITY_BUCKETS))
  // Align the window to bucket boundaries so ticks don't shuffle between
  // neighbouring buckets on every refetch.
  const end = Math.ceil(now / bucketMs) * bucketMs
  const since = end - bucketMs * MODEL_ACTIVITY_BUCKETS

  const rows = sqliteDb
    .prepare(
      `select model,
        cast((started_at - ?) / ? as integer) as bucket,
        count(*) as count,
        sum(case when status_code >= 400 then 1 else 0 end) as errors,
        max(started_at) as lastAt
      from requests
      where request_class = 'inference' and started_at >= ? and model is not null
      group by model, bucket
      order by model, bucket`,
    )
    .all(since, bucketMs, since) as Array<{
    model: string
    bucket: number
    count: number
    errors: number
    lastAt: number
  }>

  const byModel = new Map<string, ApiModelActivityEntry>()
  for (const row of rows) {
    const entry = byModel.get(row.model) ?? { model: row.model, total: 0, errors: 0, lastAt: row.lastAt, ticks: [] }
    byModel.set(row.model, entry)
    entry.total += row.count
    entry.errors += row.errors
    entry.lastAt = Math.max(entry.lastAt ?? 0, row.lastAt)
    entry.ticks.push({ bucket: Math.min(row.bucket, MODEL_ACTIVITY_BUCKETS - 1), count: row.count, errors: row.errors })
  }

  return { windowMs: bucketMs * MODEL_ACTIVITY_BUCKETS, bucketMs, since, models: [...byModel.values()] }
}
