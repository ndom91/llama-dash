import type Database from 'better-sqlite3'

export function configureWriter(sqlite: Database.Database) {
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
