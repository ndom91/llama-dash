import { expect, it } from 'vitest'
import { createMigratedTestDb, insertTestRequests } from './db/test-db'
import { payloadTotals, enforcePayloadBudget } from './payload-budget'

it('evicts only the excess in success-first age order and preserves metadata', async () => {
  const db = createMigratedTestDb()
  try {
    const rows = [
      { id: 'error', startedAt: 1, statusCode: 500 },
      { id: 'new', startedAt: 3 },
      { id: 'old', startedAt: 2 },
    ]
    insertTestRequests(db, rows)
    for (const row of rows) {
      db.prepare('insert into request_payloads(request_id,started_at,request_body) values(?,?,?)').run(
        row.id,
        row.startedAt,
        'abcd',
      )
      db.prepare('insert into request_payload_sizes values(?,?,?,?,?,null)').run(
        row.id,
        row.startedAt,
        Number(!!row.statusCode),
        4,
        2,
      )
    }
    expect(payloadTotals(db)).toEqual({ storedBytes: 12, savedBytes: 6 })
    const removed: string[] = []
    const evict = (rows: { id: string }[]) => {
      expect(db.inTransaction).toBe(false)
      removed.push(...rows.map((row) => row.id))
    }
    expect(await enforcePayloadBudget(db, () => 12, evict)).toBe(0)
    expect(await enforcePayloadBudget(db, () => 9, evict)).toBe(1)
    expect(removed).toEqual(['old'])
    expect(payloadTotals(db)).toEqual({ storedBytes: 8, savedBytes: 4 })
    expect(await enforcePayloadBudget(db, () => 3, evict)).toBe(2)
    expect(removed).toEqual(['old', 'new', 'error'])
    expect(db.prepare('select count(*) from requests').pluck().get()).toBe(3)
    expect(payloadTotals(db)).toEqual({ storedBytes: 0, savedBytes: 0 })
  } finally {
    db.close()
  }
})

it('rolls back accounting and cache eviction if a budget batch fails', async () => {
  const db = createMigratedTestDb()
  try {
    insertTestRequests(db, [
      { id: 'a', startedAt: 1 },
      { id: 'b', startedAt: 2 },
    ])
    db.exec(`insert into request_payloads(request_id,started_at,request_body) select id,started_at,'test' from requests;
    insert into request_payload_sizes select id,started_at,0,4,null,null from requests;
    create trigger reject_delete before delete on request_payloads when old.request_id='b' begin select raise(abort,'failed'); end`)
    let evictions = 0
    await expect(
      enforcePayloadBudget(
        db,
        () => 1,
        () => evictions++,
      ),
    ).rejects.toThrow('failed')
    expect(evictions).toBe(0)
    expect(payloadTotals(db).storedBytes).toBe(8)
  } finally {
    db.close()
  }
})
