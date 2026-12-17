import type { ApiModelActivity, ApiModelActivityEntry } from '../lib/schemas/model.ts'
import { runAnalytics } from './admin/analytics.ts'
import { sqliteDb } from './db/index.ts'

const BUCKETS = 240
const presets = new Set([15, 60, 360, 1440].map((minutes) => minutes * 60_000))
type Counts = { count: number; errors: number; lastAt: number }

class ModelActivity {
  readonly bucketMs: number
  private slots = new Map<number, Map<string, Counts>>()
  private first = -Infinity

  constructor(windowMs: number) {
    this.bucketMs = Math.max(1000, Math.ceil(windowMs / BUCKETS))
  }

  advance(now: number) {
    // At an exact boundary, a request starting right now needs a new bucket.
    const first = Math.floor(now / this.bucketMs) - BUCKETS + 1
    if (this.first !== first) {
      this.first = first
      for (const index of this.slots.keys()) if (index < first) this.slots.delete(index)
    }
    return first * this.bucketMs
  }

  add(model: string, startedAt: number, count: number, errors: number) {
    const index = Math.floor(startedAt / this.bucketMs)
    if (index < this.first) return
    let slot = this.slots.get(index)
    if (!slot) {
      slot = new Map()
      this.slots.set(index, slot)
    }
    const current = slot.get(model)
    if (current) {
      current.count += count
      current.errors += errors
      current.lastAt = Math.max(current.lastAt, startedAt)
    } else slot.set(model, { count, errors, lastAt: startedAt })
  }

  async seed(since: number, shared: boolean, signal?: AbortSignal) {
    for (;;) {
      const boundary = shared
        ? sqliteDb
            .prepare<[], { rowid: number; id: string }>('select rowid, id from requests order by rowid desc limit 1')
            .get()
        : undefined
      const cutoff = shared ? (boundary?.rowid ?? 0) : undefined
      const rows = await runAnalytics('modelBuckets', [since, this.bucketMs, cutoff], shared ? undefined : signal)
      // Removing the highest row lets SQLite reuse its rowid. If that happened,
      // start over with a new cutoff that includes all intervening live writes.
      if (
        boundary &&
        !sqliteDb.prepare('select 1 from requests where rowid = ? and id = ?').get(boundary.rowid, boundary.id)
      ) {
        this.slots.clear()
        continue
      }
      for (const row of rows) this.add(row.model, row.lastAt, row.count, row.errors)
      return
    }
  }

  snapshot(now: number): ApiModelActivity {
    const since = this.advance(now)
    const models = new Map<string, ApiModelActivityEntry>()
    for (let bucket = 0; bucket < BUCKETS; bucket++) {
      const slot = this.slots.get(this.first + bucket)
      if (!slot) continue
      for (const [model, { count, errors, lastAt }] of slot) {
        const entry = models.get(model) ?? { model, total: 0, errors: 0, lastAt, ticks: [] }
        entry.total += count
        entry.errors += errors
        entry.lastAt = Math.max(entry.lastAt ?? 0, lastAt)
        entry.ticks.push({ bucket, count, errors })
        models.set(model, entry)
      }
    }
    return {
      windowMs: this.bucketMs * BUCKETS,
      bucketMs: this.bucketMs,
      since,
      models: [...models.values()].sort((a, b) => (a.model < b.model ? -1 : a.model > b.model ? 1 : 0)),
    }
  }
}

const active = new Map<number, { activity: ModelActivity; ready: Promise<void> }>()

export function recordModelActivity(model: string | null, startedAt: number, status: number, now = Date.now()) {
  if (model == null) return
  for (const { activity } of active.values()) {
    activity.advance(now)
    activity.add(model, startedAt, 1, status >= 400 ? 1 : 0)
  }
}

export async function liveModelActivity(windowMs: number, now = Date.now(), signal?: AbortSignal) {
  let state = active.get(windowMs)
  if (!state) {
    const activity = new ModelActivity(windowMs)
    const since = activity.advance(now)
    const cache = presets.has(windowMs)
    const ready = activity.seed(since, cache, signal).catch((error) => {
      if (cache) active.delete(windowMs)
      throw error
    })
    state = { activity, ready }
    if (cache) active.set(windowMs, state)
  }
  await state.ready
  return state.activity.snapshot(now)
}
