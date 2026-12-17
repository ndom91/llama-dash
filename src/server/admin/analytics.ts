import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { AnalyticsJob, queries, QueryName } from './analytics-queries.ts'

type Pending = {
  job: AnalyticsJob
  bypasses: number
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}
const MAX_PENDING = 64
const MAX_METRICS_BYPASSES = 8
const METRICS_CACHE_MS = 5_000
const pending: Pending[] = []
let active: Pending | undefined
let worker: Worker | undefined
let cancelled: Int32Array
let database: string | undefined

export function startAnalytics(filename: string) {
  // An in-memory SQLite connection cannot be shared with another thread.
  if (!filename || filename === ':memory:') return
  database = filename
}

function openWorker() {
  const file = import.meta.env.PROD ? 'dist/analytics/analytics-worker.js' : 'src/server/admin/analytics-worker.ts'
  cancelled = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
  const reader = new Worker(resolve(file), {
    workerData: { analyticsDatabase: database, analyticsCancelled: cancelled },
  })
  reader.on('message', ({ value, error }: { value: unknown; error?: string }) => {
    if (worker !== reader) return
    if (error !== undefined) active?.reject(new Error(error))
    else active?.resolve(value)
    active = undefined
    dispatch()
  })
  const fail = (error: Error) => {
    if (worker !== reader) return
    worker = undefined
    rejectAll(error)
  }
  reader.on('error', fail)
  reader.on('exit', (code) => fail(new Error(`Analytics worker exited (${code})`)))
  return reader
}

function rejectAll(error: Error) {
  active?.reject(error)
  active = undefined
  for (const task of pending.splice(0)) task.reject(error)
}

// Keep the queue on the server so the worker only ever holds one SQLite job.
function dispatch() {
  if (active) return
  // Keep dashboard requests FIFO and bound how often a waiting scrape can be skipped.
  const first = pending[0]
  if (first?.job.name === 'readRequestMetrics' && first.bypasses < MAX_METRICS_BYPASSES && pending.length > 1) {
    first.bypasses++
    active = pending.splice(1, 1)[0]
  } else active = pending.shift()
  if (!active) {
    worker?.unref()
    return
  }
  try {
    worker ??= openWorker()
    Atomics.store(cancelled, 0, 0)
    worker.ref()
    worker.postMessage(active.job)
  } catch (error) {
    rejectAll(error as Error)
  }
}

export async function runAnalytics<K extends QueryName>(
  name: K,
  args: Parameters<(typeof queries)[K]>,
  signal?: AbortSignal,
): Promise<ReturnType<(typeof queries)[K]>> {
  signal?.throwIfAborted()
  const job = { name, args } as AnalyticsJob
  if (!database) {
    const { executeQuery } = await import('./analytics-queries.ts')
    signal?.throwIfAborted()
    return executeQuery(job)
  }
  if (pending.length >= MAX_PENDING) throw new Error('Analytics queue is full')
  return new Promise<ReturnType<(typeof queries)[K]>>((resolve, reject) => {
    const abort = () => {
      if (active === task) Atomics.store(cancelled, 0, 1)
      else {
        const index = pending.indexOf(task)
        if (index >= 0) pending.splice(index, 1)
      }
      reject(signal?.reason)
    }
    const task: Pending = {
      job,
      bypasses: 0,
      resolve(value) {
        signal?.removeEventListener('abort', abort)
        resolve(value as ReturnType<(typeof queries)[K]>)
      },
      reject(error) {
        signal?.removeEventListener('abort', abort)
        reject(error)
      },
    }
    signal?.addEventListener('abort', abort, { once: true })
    pending.push(task)
    // Let dashboard reads in the same turn get ahead of an idle worker's scrape.
    if (!active && name === 'readRequestMetrics') setImmediate(dispatch)
    else dispatch()
  })
}

type RequestMetrics = ReturnType<typeof queries.readRequestMetrics>
let cachedMetrics: { value: RequestMetrics; expiresAt: number } | undefined
let metricsRead: ReturnType<typeof startMetricsRead> | undefined

function startMetricsRead() {
  const controller = new AbortController()
  const promise = runAnalytics('readRequestMetrics', [], controller.signal)
    .then((value) => {
      if (!controller.signal.aborted) cachedMetrics = { value, expiresAt: Date.now() + METRICS_CACHE_MS }
      return value
    })
    .finally(() => {
      if (metricsRead?.controller === controller) metricsRead = undefined
    })
  return { controller, promise, readers: 0 }
}

// Only the SQLite aggregates are shared. Each scrape samples live gauges separately.
export async function getRequestMetrics(signal?: AbortSignal): Promise<RequestMetrics> {
  signal?.throwIfAborted()
  if (cachedMetrics && cachedMetrics.expiresAt > Date.now()) return cachedMetrics.value
  metricsRead ??= startMetricsRead()
  const read = metricsRead
  read.readers++
  if (!signal) return read.promise
  return new Promise((resolve, reject) => {
    const abort = () => {
      if (--read.readers === 0 && metricsRead === read) {
        metricsRead = undefined
        read.controller.abort()
      }
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    read.promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export async function stopAnalytics() {
  cachedMetrics = undefined
  metricsRead?.controller.abort()
  metricsRead = undefined
  database = undefined
  const reader = worker
  worker = undefined
  rejectAll(new Error('Analytics worker stopped'))
  await reader?.terminate()
}

if (import.meta.hot) import.meta.hot.dispose(stopAnalytics)
