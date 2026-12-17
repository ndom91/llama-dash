import type Database from 'better-sqlite3'
import type { ApiRequestStats } from '../lib/schemas/request.ts'

const MINUTE = 60_000
const WINDOW = 30 * MINUTE
type Sample = { startedAt: number; durationMs: number; statusCode: number; totalTokens: number | null }
type Bucket = { samples: Sample[]; tokens: number; duration: number; errors: number }

// Keep individual samples for the partially visible minutes and exact median.
// Completed streams can arrive in a different order than their start times.
export class RequestStats {
  private buckets = new Map<number, Bucket>()
  private durations = new Map<number, number>()
  private lastMinute = -1
  private median: number | undefined

  constructor(sqlite: Database.Database, now: number) {
    const rows = sqlite.prepare<[number], Sample>(`
      select started_at as startedAt, duration_ms as durationMs, status_code as statusCode, total_tokens as totalTokens
      from requests where request_class = 'inference' and started_at >= ?`)
    for (const row of rows.iterate(now - WINDOW)) this.add(row, now)
  }

  private expire(now: number) {
    const minute = Math.floor(now / MINUTE)
    if (minute === this.lastMinute) return
    this.lastMinute = minute
    for (const [index, bucket] of this.buckets) {
      if (index >= minute - 30) continue
      for (const row of bucket.samples) this.removeDuration(row.durationMs)
      this.buckets.delete(index)
    }
  }

  private removeDuration(ms: number) {
    const count = this.durations.get(ms)!
    if (count === 1) this.durations.delete(ms)
    else this.durations.set(ms, count - 1)
    this.median = undefined
  }

  add(row: Sample, now: number) {
    this.expire(now)
    if (row.startedAt < now - WINDOW) return
    const index = Math.floor(row.startedAt / MINUTE)
    let bucket = this.buckets.get(index)
    if (!bucket) {
      bucket = { samples: [], tokens: 0, duration: 0, errors: 0 }
      this.buckets.set(index, bucket)
    }
    bucket.samples.push(row)
    bucket.tokens += row.totalTokens ?? 0
    bucket.duration += row.durationMs
    if (row.statusCode >= 400) bucket.errors++
    this.durations.set(row.durationMs, (this.durations.get(row.durationMs) ?? 0) + 1)
    this.median = undefined
  }

  private p50(total: number) {
    if (this.median != null) return this.median
    // Same upper median as ORDER BY duration_ms LIMIT 1 OFFSET floor(count / 2).
    let offset = Math.floor(total / 2)
    for (const ms of [...this.durations.keys()].sort((a, b) => a - b)) {
      offset -= this.durations.get(ms)!
      if (offset < 0) {
        this.median = ms
        return ms
      }
    }
    return 0
  }

  snapshot(now: number): ApiRequestStats {
    this.expire(now)
    const first = this.lastMinute - 30
    const oldest = this.buckets.get(first)
    if (oldest) {
      let kept = 0
      for (const row of oldest.samples) {
        if (row.startedAt >= now - WINDOW) {
          oldest.samples[kept++] = row
          continue
        }
        oldest.tokens -= row.totalTokens ?? 0
        oldest.duration -= row.durationMs
        if (row.statusCode >= 400) oldest.errors--
        this.removeDuration(row.durationMs)
      }
      oldest.samples.length = kept
    }

    const reqs = new Array<number>(31).fill(0)
    const toks = new Array<number>(31).fill(0)
    const latency = new Array<number>(31).fill(0)
    const errors = new Array<number>(31).fill(0)
    let total = 0
    let failures = 0
    for (const [minute, bucket] of this.buckets) {
      const n = bucket.samples.length
      if (!n) continue
      total += n
      failures += bucket.errors
      const index = minute - first
      if (index >= reqs.length) continue
      reqs[index] = n
      toks[index] = bucket.tokens
      latency[index] = bucket.duration / n
      errors[index] = (bucket.errors / n) * 100
    }
    let recent = reqs[30]
    let tokens = toks[30]
    for (const row of this.buckets.get(this.lastMinute - 1)?.samples ?? []) {
      if (row.startedAt < now - MINUTE) continue
      recent++
      tokens += row.totalTokens ?? 0
    }
    return {
      reqPerSec: recent / 60,
      tokPerSec: tokens / 60,
      p50Latency: this.p50(total),
      errorRate: total ? (failures / total) * 100 : 0,
      sparklines: { reqs, toks, latency, errors },
    }
  }
}

let stats: RequestStats | undefined

export function seedRequestStats(sqlite: Database.Database) {
  stats = new RequestStats(sqlite, Date.now())
}

export function recordRequestStats(sample: Sample) {
  stats?.add(sample, Date.now())
}

export function getRequestStats(sqlite: Database.Database) {
  const now = Date.now()
  stats ??= new RequestStats(sqlite, now)
  return stats.snapshot(now)
}
