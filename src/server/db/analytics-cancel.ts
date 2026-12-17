import { workerData } from 'node:worker_threads'

// A synchronous SQLite statement can't receive a message until it returns.
// The parent owns this flag for the duration of a single job.
const cancelled: Int32Array | undefined = workerData?.analyticsCancelled
export function checkAnalyticsCancellation() {
  if (cancelled && Atomics.load(cancelled, 0)) throw new DOMException('Query cancelled', 'AbortError')
}
