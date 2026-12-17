import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { AnalyticsJob, queries, QueryName } from './analytics-queries.ts'

type Pending = { job: AnalyticsJob; resolve: (value: unknown) => void; reject: (error: Error) => void }
const MAX_PENDING = 64
const pending: Pending[] = []
let active: Pending | undefined
let worker: Worker | undefined
let database: string | undefined

export function startAnalytics(filename: string) {
  // An in-memory SQLite connection cannot be shared with another thread.
  if (!filename || filename === ':memory:') return
  database = filename
}

function openWorker() {
  const file = import.meta.env.PROD ? 'dist/analytics/analytics-worker.js' : 'src/server/admin/analytics-worker.ts'
  const reader = new Worker(resolve(file), { workerData: { analyticsDatabase: database } })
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
    worker.ref()
    worker.postMessage(active.job)
  } catch (error) {
    rejectAll(error as Error)
  }
}

export async function runAnalytics<K extends QueryName>(
  name: K,
  args: Parameters<(typeof queries)[K]>,
): Promise<ReturnType<(typeof queries)[K]>> {
  const job = { name, args } as AnalyticsJob
  if (!database) {
    const { executeQuery } = await import('./analytics-queries.ts')
    return executeQuery(job)
  }
  if (pending.length >= MAX_PENDING) throw new Error('Analytics queue is full')
  return new Promise<unknown>((resolve, reject) => {
    pending.push({ job, resolve, reject })
    dispatch()
  }) as Promise<ReturnType<(typeof queries)[K]>>
}

export async function stopAnalytics() {
  database = undefined
  const reader = worker
  worker = undefined
  rejectAll(new Error('Analytics worker stopped'))
  await reader?.terminate()
}

if (import.meta.hot) import.meta.hot.dispose(stopAnalytics)
