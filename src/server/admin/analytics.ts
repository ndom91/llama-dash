import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { AnalyticsJob, queries, QueryName } from './analytics-queries.ts'

type Pending = { job: AnalyticsJob; resolve: (value: unknown) => void; reject: (error: Error) => void }
const MAX_PENDING = 64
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
  active = pending.shift()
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
    dispatch()
  })
}

export async function stopAnalytics() {
  database = undefined
  const reader = worker
  worker = undefined
  rejectAll(new Error('Analytics worker stopped'))
  await reader?.terminate()
}

if (import.meta.hot) import.meta.hot.dispose(stopAnalytics)
