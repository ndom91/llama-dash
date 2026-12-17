import type Database from 'better-sqlite3'

export function configureWriter(sqlite: Database.Database) {
  if (sqlite.pragma('page_count', { simple: true }) === 0) sqlite.pragma('auto_vacuum = INCREMENTAL')
  sqlite.pragma('journal_mode = WAL')
  // SQLite trims the file on WAL reuse. A live transaction can exceed this.
  sqlite.pragma('journal_size_limit = 67108864')
}

// Don't stall proxy traffic waiting for a long-lived reader.
export function checkpointDatabase(sqlite: Database.Database) {
  const timeout = sqlite.pragma('busy_timeout', { simple: true })
  try {
    sqlite.pragma('busy_timeout = 0')
    const [result] = sqlite.pragma('wal_checkpoint(TRUNCATE)') as { busy: number; log: number }[]
    if (result.busy) throw new Error('Database is busy. Retry the checkpoint when traffic is quiet.')
    if (result.log < 0) throw new Error('WAL mode is unavailable for this database.')
    return { ok: true }
  } finally {
    sqlite.pragma(`busy_timeout = ${timeout}`)
  }
}

// A populated database needs a full rewrite to add SQLite's pointer map.
// Only the explicit Compact action should incur that cost.
export function compactStorage(sqlite: Database.Database): { ok: true } {
  const wal = sqlite.pragma('journal_mode', { simple: true }) === 'wal'
  if (wal) checkpointDatabase(sqlite)
  sqlite.pragma('auto_vacuum = INCREMENTAL')
  sqlite.exec('VACUUM')
  if (wal) {
    // A reader may have started during VACUUM. The rewrite already committed.
    try {
      checkpointDatabase(sqlite)
    } catch (err) {
      console.warn('Post-compaction checkpoint deferred', err)
    }
  }
  return { ok: true }
}

export function reclaimFreePages(sqlite: Database.Database) {
  if (sqlite.pragma('auto_vacuum', { simple: true }) !== 2) return
  const pageSize = sqlite.pragma('page_size', { simple: true }) as number
  const free = sqlite.pragma('freelist_count', { simple: true }) as number
  const reserve = Math.ceil((64 * 1024 * 1024) / pageSize)
  const pages = Math.min(free - reserve, Math.floor((1024 * 1024) / pageSize))
  if (pages > 0) sqlite.pragma(`incremental_vacuum(${pages})`)
}
