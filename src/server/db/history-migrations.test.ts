import Database from 'better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { expect, it } from 'vitest'

it('upgrades retained history including sparse rowids and header-only captures', () => {
  const sqlite = new Database(':memory:')
  try {
    const migrations = readMigrationFiles({ migrationsFolder: 'drizzle' })
    const apply = (from: number, to: number) =>
      sqlite.transaction(() => {
        for (const migration of migrations.slice(from, to)) for (const sql of migration.sql) sqlite.exec(sql)
      })()
    apply(0, 52)
    const body = '🌍'.repeat(100_000)
    const add =
      sqlite.prepare(`insert into requests(rowid,id,started_at,duration_ms,method,endpoint,status_code,request_headers,request_body,response_headers,response_body)
      values(?,?,5,100,'POST','/example',200,?,?,?,?)`)
    add.run(3, 'large', '{}', body, 'response-headers', '')
    add.run(7, 'legacy', '{"session-id":"session"}', null, null, null)
    add.run(10, 'empty', null, null, null, null)
    apply(52, 54)
    expect(sqlite.prepare('select request_id from request_payloads order by request_id').pluck().all()).toEqual([
      'large',
      'legacy',
    ])
    expect(sqlite.prepare("select * from request_payloads where request_id='large'").get()).toEqual({
      request_id: 'large',
      started_at: 5,
      request_headers: '{}',
      request_body: body,
      response_headers: 'response-headers',
      response_body: '',
    })
    expect(sqlite.prepare('select * from requests limit 1').get()).not.toHaveProperty('request_body')
    sqlite.exec("delete from requests where id='large'; vacuum")
    expect(sqlite.prepare('select request_id from request_payloads').pluck().all()).toEqual(['legacy'])
    expect(
      sqlite
        .prepare(
          "select id from requests where rowid in (select rowid from request_search where request_search match 'exa') order by id",
        )
        .pluck()
        .all(),
    ).toEqual(['empty', 'legacy'])
    expect(sqlite.pragma('foreign_key_check')).toEqual([])
  } finally {
    sqlite.close()
  }
})
