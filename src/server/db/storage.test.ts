import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { expect, it } from 'vitest'
import { configureWriter, checkpointDatabase } from './storage'

it('limits WAL reuse and reports a pinned reader without waiting or losing data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'llama-dash-wal-'))
  const writer = new Database(join(dir, 'dash.db'))
  const reader = new Database(writer.name, { readonly: true })
  try {
    configureWriter(writer)
    expect(writer.pragma('journal_size_limit', { simple: true })).toBe(64 * 1024 * 1024)
    writer.exec('create table t(a); insert into t values(1)')
    reader.exec('begin; select * from t')
    writer.exec('insert into t values(2)')
    const timeout = writer.pragma('busy_timeout')
    expect(() => checkpointDatabase(writer)).toThrow('busy')
    expect(writer.pragma('busy_timeout')).toEqual(timeout)
    reader.exec('commit')
    expect(checkpointDatabase(writer)).toEqual({ ok: true })
    expect(statSync(`${writer.name}-wal`).size).toBe(0)
    expect(reader.prepare('select sum(a) from t').pluck().get()).toBe(3)
  } finally {
    reader.close()
    writer.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
