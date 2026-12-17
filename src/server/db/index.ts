import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { workerData } from 'node:worker_threads'
import Database from 'better-sqlite3'
import { configureWriter } from './storage.ts'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { checkAnalyticsCancellation } from './analytics-cancel.ts'
import { config } from '../config.ts'
import * as schema from './schema.ts'

export function resolveDatabasePath(path: string): { filename: string; needsDirectory: boolean } {
  if (path === ':memory:' || path.startsWith('file:')) return { filename: path, needsDirectory: false }
  return { filename: resolve(process.cwd(), path), needsDirectory: true }
}

const reader = workerData?.analyticsDatabase as string | undefined
const dbPath = resolveDatabasePath(reader ?? config.databasePath)
if (!reader && dbPath.needsDirectory) mkdirSync(dirname(dbPath.filename), { recursive: true })

const sqlite = new Database(dbPath.filename, { readonly: !!reader })
if (!reader) configureWriter(sqlite)
sqlite.pragma('foreign_keys = ON')

export const db = drizzle(sqlite, {
  schema,
  // Check between statements of multi-query reports and facet scans.
  logger: reader ? { logQuery: checkAnalyticsCancellation } : false,
})
export const sqliteDb = sqlite
export const databasePathInfo = dbPath
export { schema }
