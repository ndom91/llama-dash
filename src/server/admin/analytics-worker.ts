import { parentPort } from 'node:worker_threads'
import { sqliteDb } from '../db/index.ts'
import { invalidateKeyCache } from './api-keys.ts'
import { type AnalyticsJob, executeQuery } from './analytics-queries.ts'

if (!sqliteDb.readonly || !parentPort) throw new Error('Analytics requires a read-only worker connection')
const port = parentPort
const read = sqliteDb.transaction((job: AnalyticsJob) => {
  // The writer's in-process key cache invalidations cannot reach this thread.
  invalidateKeyCache()
  return executeQuery(job)
})
port.on('message', (job: AnalyticsJob) => {
  try {
    port.postMessage({ value: read(job) })
  } catch (error) {
    port.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
})
