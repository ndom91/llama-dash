import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { expect, it } from 'vitest'
import { configureWriter, checkpointDatabase, compactStorage, reclaimFreePages } from './storage'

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

it('only enables incremental vacuum on fresh databases or explicit compaction', () => {
  const fresh = new Database(':memory:')
  const dir = mkdtempSync(join(tmpdir(), 'llama-dash-vacuum-'))
  const db = new Database(join(dir, 'dash.db'))
  try {
    configureWriter(fresh)
    expect(fresh.pragma('auto_vacuum', { simple: true })).toBe(2)
    db.exec("create table history(id integer primary key, body blob); insert into history values(1,'keep')")
    configureWriter(db)
    expect(db.pragma('auto_vacuum', { simple: true })).toBe(0)
    compactStorage(db)
    expect(db.pragma('auto_vacuum', { simple: true })).toBe(2)
    const insert = db.prepare('insert into history(body) values(zeroblob(1048576))')
    db.transaction(() => {
      for (let i = 0; i < 66; i++) insert.run()
    })()
    db.exec('delete from history where id>1')
    const before = db.pragma('freelist_count', { simple: true }) as number
    reclaimFreePages(db)
    expect(db.pragma('freelist_count', { simple: true })).toBe(before - 256)
    for (let i = 0; i < 5; i++) reclaimFreePages(db)
    expect(db.pragma('freelist_count', { simple: true })).toBe(16384)
    expect(db.prepare('select body from history').pluck().all()).toEqual(['keep'])
    expect(db.pragma('quick_check', { simple: true })).toBe('ok')
  } finally {
    db.close()
    fresh.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
