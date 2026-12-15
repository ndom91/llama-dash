/**
 * Epoch-aligned histogram bucket size for a time range: whole minutes, at most 240 bars
 * with room for a partial bucket on each edge, so buckets stay stable across refreshes.
 */
export function histogramBucketMs(from: number, to: number): number {
  return Math.max(60_000, Math.ceil((to - from) / (238 * 60_000)) * 60_000)
}
