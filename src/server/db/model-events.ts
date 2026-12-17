import { and, eq, sql } from 'drizzle-orm'
import { db, schema } from './index.ts'

/** One load per resident model, optionally just before a timeline window. */
export function residentModelLoads(before?: Date) {
  // Break timestamp ties by insertion order. Check for 'load' only after
  // selecting the latest event, so a later unload suppresses the older load.
  const latestIds = sql`
    select max(me.rowid)
    from model_events me
    inner join (
      select model_id, max(timestamp) as timestamp
      from model_events
      ${before ? sql`where timestamp < ${before.getTime()}` : sql.empty()}
      group by model_id
    ) latest using (model_id, timestamp)
    group by me.model_id
  `
  return db
    .select()
    .from(schema.modelEvents)
    .where(and(eq(schema.modelEvents.event, 'load'), sql`rowid in (${latestIds})`))
    .orderBy(schema.modelEvents.timestamp, sql`rowid`)
    .all()
}
