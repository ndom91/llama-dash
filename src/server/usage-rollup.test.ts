import type Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { backfillTestUsage, createMigratedTestDb, insertTestRequests } from './db/test-db'
import {
  appendLoggedRequest,
  backfillDay,
  backfillDays,
  loadDailyRows,
  loadRawUsageRows,
  markPrunedBefore,
  rebuildDailyStats,
  refreshDailyStats,
  utcDay,
  utcDayStartMs,
} from './usage-rollup'

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
// 2026-03-10T15:00:00Z
const NOW = Date.UTC(2026, 2, 10, 15)
const TODAY = utcDayStartMs(NOW)

function rollupRows(sqlite: Database.Database) {
  return sqlite
    .prepare(
      `select day, model, client_name as clientName, key_id as keyId, status_class as statusClass,
        routing_action as routingAction, client_host as clientHost, end_user_id as endUserId, requests, errors,
        prompt_tokens as promptTokens, completion_tokens as completionTokens, total_tokens as totalTokens,
        duration_ms_sum as durationMsSum, cost_usd_sum as costUsdSum,
        gen_completion_tokens as genCompletionTokens, gen_duration_ms as genDurationMs
       from request_daily_stats order by day, model, client_name, key_id, status_class`,
    )
    .all() as Array<Record<string, unknown>>
}

describe('utc day helpers', () => {
  it('formats UTC calendar days and their start', () => {
    expect(utcDay(Date.UTC(2026, 0, 1, 23, 59, 59))).toBe('2026-01-01')
    expect(utcDay(Date.UTC(2026, 0, 2))).toBe('2026-01-02')
    expect(utcDayStartMs(Date.UTC(2026, 0, 2, 13, 5))).toBe(Date.UTC(2026, 0, 2))
  })
})

describe('request daily stats rollup', () => {
  let sqlite: Database.Database

  beforeEach(() => {
    sqlite = createMigratedTestDb()
  })

  it('groups inference requests per UTC day, routed model, client and key', () => {
    insertTestRequests(sqlite, [
      { id: 'a', startedAt: TODAY + HOUR_MS, clientName: 'app', keyId: 'k1', durationMs: 2000, costUsd: 0.01 },
      { id: 'b', startedAt: TODAY + 2 * HOUR_MS, clientName: 'app', keyId: 'k1', durationMs: 1000, costUsd: 0.02 },
      // routed model wins over requested model
      { id: 'c', startedAt: TODAY + 3 * HOUR_MS, model: 'alias', routedModel: 'model-b', clientName: 'app' },
      // errors are counted but excluded from generation speed
      { id: 'd', startedAt: TODAY + 4 * HOUR_MS, statusCode: 500, completionTokens: 0, promptTokens: 5 },
      // non-streamed requests are excluded from generation speed
      { id: 'e', startedAt: TODAY + 5 * HOUR_MS, streamed: false, clientName: 'app', keyId: 'k1' },
      // MCP relay traffic is not inference usage
      { id: 'f', startedAt: TODAY + 6 * HOUR_MS, requestClass: 'mcp_relay', model: null },
      // previous day
      { id: 'g', startedAt: TODAY - 1, clientName: 'app', keyId: 'k1' },
    ])

    rebuildDailyStats(sqlite, [utcDay(TODAY), utcDay(TODAY - DAY_MS)])

    expect(rollupRows(sqlite)).toEqual([
      {
        day: '2026-03-09',
        model: 'model-a',
        clientName: 'app',
        keyId: 'k1',
        statusClass: '2xx',
        routingAction: null,
        clientHost: null,
        endUserId: null,
        requests: 1,
        errors: 0,
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        durationMsSum: 1000,
        costUsdSum: null,
        genCompletionTokens: 20,
        genDurationMs: 1000,
      },
      {
        day: '2026-03-10',
        model: 'model-a',
        clientName: null,
        keyId: null,
        statusClass: '5xx',
        routingAction: null,
        clientHost: null,
        endUserId: null,
        requests: 1,
        errors: 1,
        promptTokens: 5,
        completionTokens: 0,
        totalTokens: 5,
        durationMsSum: 1000,
        costUsdSum: null,
        genCompletionTokens: 0,
        genDurationMs: 0,
      },
      {
        day: '2026-03-10',
        model: 'model-a',
        clientName: 'app',
        keyId: 'k1',
        statusClass: '2xx',
        routingAction: null,
        clientHost: null,
        endUserId: null,
        requests: 3,
        errors: 0,
        promptTokens: 30,
        completionTokens: 60,
        totalTokens: 90,
        durationMsSum: 4000,
        costUsdSum: expect.closeTo(0.03, 6),
        genCompletionTokens: 40,
        genDurationMs: 3000,
      },
      {
        day: '2026-03-10',
        model: 'model-b',
        clientName: 'app',
        keyId: null,
        statusClass: '2xx',
        routingAction: null,
        clientHost: null,
        endUserId: null,
        requests: 1,
        errors: 0,
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        durationMsSum: 1000,
        costUsdSum: null,
        genCompletionTokens: 20,
        genDurationMs: 1000,
      },
    ])
  })

  it('rolls up status class, routing action, client host and end user as dimensions', () => {
    insertTestRequests(sqlite, [
      {
        id: 'ok',
        startedAt: TODAY + HOUR_MS,
        clientHost: '10.0.0.2',
        endUserId: 'alice',
        routingActionType: 'continue',
      },
      {
        id: 'ok2',
        startedAt: TODAY + HOUR_MS,
        clientHost: '10.0.0.2',
        endUserId: 'alice',
        routingActionType: 'continue',
      },
      { id: 'redirect', startedAt: TODAY + HOUR_MS, statusCode: 302 },
      { id: 'client-err', startedAt: TODAY + HOUR_MS, statusCode: 429 },
      { id: 'aborted', startedAt: TODAY + HOUR_MS, statusCode: 200, error: 'client disconnected' },
      { id: 'rejected', startedAt: TODAY + HOUR_MS, statusCode: 403, routingActionType: 'reject' },
      { id: 'session-only', startedAt: TODAY + HOUR_MS, sessionId: 's-1' },
    ])
    rebuildDailyStats(sqlite, [utcDay(TODAY)])

    const rows = rollupRows(sqlite).map((r) => [
      r.statusClass,
      r.routingAction,
      r.clientHost,
      r.endUserId,
      r.requests,
      r.errors,
    ])
    expect(rows.sort()).toEqual(
      [
        ['2xx', 'continue', '10.0.0.2', 'alice', 2, 0],
        // session ids are not a rollup dimension: this row merges with other unattributed 2xx traffic
        ['2xx', null, null, null, 1, 0],
        ['3xx', null, null, null, 1, 0],
        ['4xx', null, null, null, 1, 1],
        ['4xx', 'reject', null, null, 1, 1],
        ['error', null, null, null, 1, 1],
      ].sort(),
    )
  })

  it('upgrades rollups written before the extra dimensions on backfill, keeping pruned days as they are', () => {
    const legacy = sqlite.prepare(
      `insert into request_daily_stats (day, model, requests, errors, prompt_tokens, completion_tokens, total_tokens,
        duration_ms_sum, gen_completion_tokens, gen_duration_ms) values (?, 'model-a', 1, 0, 10, 20, 30, 1000, 20, 1000)`,
    )
    legacy.run(utcDay(TODAY - 40 * DAY_MS)) // raw rows long pruned
    legacy.run(utcDay(TODAY - 2 * DAY_MS)) // raw rows still retained
    insertTestRequests(sqlite, [{ id: 'a', startedAt: TODAY - 2 * DAY_MS + HOUR_MS, clientHost: 'box' }])

    backfillTestUsage(sqlite, NOW, 30)

    expect(rollupRows(sqlite).map((r) => [r.day, r.statusClass, r.clientHost])).toEqual([
      [utcDay(TODAY - 40 * DAY_MS), null, null],
      [utcDay(TODAY - 2 * DAY_MS), '2xx', 'box'],
    ])
  })

  it('derives total tokens when the upstream did not report one', () => {
    insertTestRequests(sqlite, [{ id: 'a', startedAt: TODAY, promptTokens: 7, completionTokens: 3, totalTokens: null }])
    rebuildDailyStats(sqlite, [utcDay(TODAY)])
    expect(rollupRows(sqlite)[0]).toMatchObject({ totalTokens: 10 })
  })

  it('matches a raw aggregation across nullable dimensions, routed models, errors and mixed costs', () => {
    const inputs = [
      { id: 'a', model: null },
      { id: 'b', model: null, costUsd: 0.25, streamed: false },
      { id: 'c', model: null, costUsd: 0.125, totalTokens: null },
      { id: 'd', model: null },
      { id: 'empty', model: '' },
      { id: 'literal', model: 'null' },
      {
        id: 'alias',
        routedModel: 'm',
        clientName: 'app',
        keyId: 'k',
        clientHost: 'host',
        endUserId: 'user',
        routingActionType: 'rewrite',
      },
      { id: 'error', error: 'abort' },
      { id: 'aborted', error: 'disconnected' },
      { id: 'server', statusCode: 503 },
      { id: 'second', statusCode: 500 },
    ]
    sqlite.transaction(() => {
      for (const row of inputs) {
        insertTestRequests(sqlite, [{ ...row, startedAt: NOW }])
        appendLoggedRequest(sqlite, row.id, NOW)
      }
    })()
    const rows = rollupRows(sqlite)
    expect(rows).toHaveLength(6)
    expect(rows).toEqual(expect.arrayContaining(loadRawUsageRows(sqlite, TODAY, TODAY + DAY_MS)))
    expect(rows.find((row) => row.model === null)).toMatchObject({ requests: 4, costUsdSum: 0.375 })
    expect(rows.find((row) => row.statusClass === '5xx')).toMatchObject({ requests: 2, costUsdSum: null })
  })

  it('seeds an unprocessed day once and skips rewriting matching totals at maintenance', () => {
    insertTestRequests(sqlite, [
      { id: 'legacy', startedAt: TODAY },
      { id: 'new', startedAt: NOW },
    ])
    appendLoggedRequest(sqlite, 'new', NOW)
    sqlite.exec(
      "create trigger reject_rebuild before delete on request_daily_stats begin select raise(abort,'unexpected rebuild'); end",
    )
    insertTestRequests(sqlite, [{ id: 'later', startedAt: NOW }])
    appendLoggedRequest(sqlite, 'later', NOW)
    expect(refreshDailyStats(sqlite, { now: NOW, retentionDays: 30 })).toEqual([])
    expect(rollupRows(sqlite)).toEqual([expect.objectContaining({ requests: 3 })])
  })

  it('uses the raw log for recent days during backfill and only the rollup after completion', () => {
    insertTestRequests(sqlite, [{ id: 'legacy', startedAt: NOW }])
    const options = { fromDay: utcDay(NOW), toDay: utcDay(NOW), now: NOW, retentionDays: 30 }
    expect(backfillDays(sqlite, NOW, 30)).toEqual([utcDay(NOW)])
    expect(loadDailyRows(sqlite, options)).toEqual([expect.objectContaining({ requests: 1 })])
    backfillTestUsage(sqlite, NOW, 30)
    sqlite.exec('delete from requests')
    expect(loadDailyRows(sqlite, options)).toEqual([expect.objectContaining({ requests: 1 })])
  })

  it('is idempotent when rerun', () => {
    insertTestRequests(sqlite, [
      { id: 'a', startedAt: TODAY + HOUR_MS },
      { id: 'b', startedAt: TODAY - DAY_MS + HOUR_MS },
    ])
    refreshDailyStats(sqlite, { now: NOW, retentionDays: 30 })
    const first = rollupRows(sqlite)
    refreshDailyStats(sqlite, { now: NOW, retentionDays: 30 })
    backfillTestUsage(sqlite, NOW, 30)
    expect(rollupRows(sqlite)).toEqual(first)
    expect(first).toHaveLength(2)
  })

  it('picks up requests that arrived since the last refresh', () => {
    insertTestRequests(sqlite, [{ id: 'a', startedAt: TODAY + HOUR_MS }])
    refreshDailyStats(sqlite, { now: NOW, retentionDays: 30 })
    insertTestRequests(sqlite, [{ id: 'b', startedAt: TODAY + 2 * HOUR_MS }])
    refreshDailyStats(sqlite, { now: NOW + HOUR_MS, retentionDays: 30 })
    expect(rollupRows(sqlite)).toEqual([expect.objectContaining({ day: '2026-03-10', requests: 2 })])
  })

  it('backfills every day still present in the request log on startup', () => {
    insertTestRequests(sqlite, [
      { id: 'a', startedAt: TODAY - 20 * DAY_MS },
      { id: 'b', startedAt: TODAY - 5 * DAY_MS },
      { id: 'c', startedAt: TODAY + HOUR_MS },
    ])
    // the hourly refresh only touches today and yesterday
    refreshDailyStats(sqlite, { now: NOW, retentionDays: 30 })
    expect(rollupRows(sqlite).map((r) => r.day)).toEqual(['2026-03-10'])

    backfillTestUsage(sqlite, NOW, 30)
    expect(rollupRows(sqlite).map((r) => r.day)).toEqual(['2026-02-18', '2026-03-05', '2026-03-10'])
  })

  it('resumes backfill from committed days after interruption', () => {
    insertTestRequests(sqlite, [
      { id: 'a', startedAt: TODAY - 20 * DAY_MS },
      { id: 'b', startedAt: TODAY - 5 * DAY_MS },
    ])
    const pending = backfillDays(sqlite, NOW, 30)
    expect(pending).toEqual([utcDay(TODAY - 20 * DAY_MS), utcDay(TODAY - 5 * DAY_MS)])
    backfillDay(sqlite, pending[0], NOW)
    expect(backfillDays(sqlite, NOW, 30)).toEqual([pending[1]])
  })

  it('skips unchanged retained days after a completed backfill and repairs a changed count', () => {
    const day = TODAY - 3 * DAY_MS
    insertTestRequests(sqlite, [{ id: 'first', startedAt: day + HOUR_MS }])
    backfillTestUsage(sqlite, NOW, 30)
    expect(backfillDays(sqlite, NOW, 30)).toEqual([])
    insertTestRequests(sqlite, [{ id: 'second', startedAt: day + 2 * HOUR_MS }])
    expect(backfillDays(sqlite, NOW, 30)).toEqual([utcDay(day)])
  })

  it('restarts an interrupted backfill when its aggregation version changes', () => {
    const day = TODAY - 3 * DAY_MS
    insertTestRequests(sqlite, [{ id: 'first', startedAt: day + HOUR_MS }])
    backfillTestUsage(sqlite, NOW, 30)
    sqlite.prepare('update settings set value = ? where key = ?').run('old', 'usage_rollup_backfill_version')
    sqlite.prepare('update settings set value = ? where key = ?').run('old', 'usage_rollup_backfill_run_version')
    sqlite.prepare('update settings set value = ? where key = ?').run(utcDay(TODAY), 'usage_rollup_backfill_cursor')
    expect(backfillDays(sqlite, NOW, 30)).toEqual([utcDay(day)])
  })

  it('keeps a processed day current when a request completes before backfill resumes', () => {
    const day = TODAY - 3 * DAY_MS
    insertTestRequests(sqlite, [{ id: 'first', startedAt: day + HOUR_MS, completionTokens: 100 }])
    const pending = backfillDays(sqlite, NOW - 2 * DAY_MS, 30)
    backfillDay(sqlite, pending[0], NOW - 2 * DAY_MS)
    sqlite.transaction(() => {
      insertTestRequests(sqlite, [{ id: 'late', startedAt: day + 23 * HOUR_MS, completionTokens: 200 }])
      appendLoggedRequest(sqlite, 'late', day + 23 * HOUR_MS)
    })()
    expect(backfillDays(sqlite, NOW, 30)).toEqual([])
    expect(rollupRows(sqlite).reduce((sum, row) => sum + Number(row.completionTokens), 0)).toBe(300)
  })

  it('keeps rollups for requests removed by retention pruning', () => {
    insertTestRequests(sqlite, [
      { id: 'old', startedAt: TODAY - 40 * DAY_MS + HOUR_MS },
      { id: 'new', startedAt: TODAY + HOUR_MS },
    ])
    backfillTestUsage(sqlite, NOW, 60)
    sqlite.prepare('delete from requests where id = ?').run('old')

    refreshDailyStats(sqlite, { now: NOW, retentionDays: 30 })
    backfillTestUsage(sqlite, NOW, 30)

    expect(rollupRows(sqlite).map((r) => [r.day, r.requests])).toEqual([
      ['2026-01-29', 1],
      ['2026-03-10', 1],
    ])
  })

  it('does not overwrite a complete rollup with a partially pruned day', () => {
    // A day straddling the retention cutoff: its early rows are already pruned.
    const edgeDay = TODAY - 30 * DAY_MS
    insertTestRequests(sqlite, [
      { id: 'early', startedAt: edgeDay + HOUR_MS },
      { id: 'late', startedAt: edgeDay + 20 * HOUR_MS },
    ])
    rebuildDailyStats(sqlite, [utcDay(edgeDay)])
    sqlite.prepare('delete from requests where id = ?').run('early')

    backfillTestUsage(sqlite, NOW, 30)

    expect(rollupRows(sqlite)).toEqual([expect.objectContaining({ day: utcDay(edgeDay), requests: 2 })])
  })

  it('keeps a complete rollup after retention increases and backfill resumes', () => {
    const edgeDay = TODAY - 30 * DAY_MS
    insertTestRequests(sqlite, [
      { id: 'early', startedAt: edgeDay + HOUR_MS, completionTokens: 100 },
      { id: 'late', startedAt: edgeDay + 20 * HOUR_MS, completionTokens: 200 },
    ])
    backfillTestUsage(sqlite, NOW - DAY_MS, 30)
    markPrunedBefore(sqlite, NOW, 30)
    sqlite.prepare('delete from requests where id = ?').run('early')
    backfillTestUsage(sqlite, NOW, 90)
    expect(rollupRows(sqlite)).toEqual([expect.objectContaining({ day: utcDay(edgeDay), completionTokens: 300 })])
  })

  it('adds sub-24-hour late completions to a frozen day without rebuilding pruned rows', () => {
    const yesterday = TODAY - DAY_MS
    insertTestRequests(sqlite, [{ id: 'first', startedAt: yesterday + 22 * HOUR_MS, completionTokens: 100 }])
    backfillTestUsage(sqlite, NOW, 1)
    markPrunedBefore(sqlite, NOW, 1)
    sqlite.transaction(() => {
      insertTestRequests(sqlite, [{ id: 'late', startedAt: yesterday + 23 * HOUR_MS, completionTokens: 200 }])
      appendLoggedRequest(sqlite, 'late', yesterday + 23 * HOUR_MS)
    })()
    const rows = loadDailyRows(sqlite, {
      fromDay: utcDay(yesterday),
      toDay: utcDay(yesterday),
      now: NOW,
      retentionDays: 1,
    })
    expect(rows.reduce((sum, row) => sum + row.completionTokens, 0)).toBe(300)
  })

  it('rebuilds stale fully retained historical days on a fresh backfill', () => {
    const day = TODAY - 3 * DAY_MS
    insertTestRequests(sqlite, [{ id: 'first', startedAt: day + HOUR_MS, completionTokens: 100 }])
    backfillTestUsage(sqlite, NOW - DAY_MS, 30)
    insertTestRequests(sqlite, [{ id: 'late', startedAt: day + 23 * HOUR_MS, completionTokens: 200 }])
    backfillTestUsage(sqlite, NOW, 30)
    expect(rollupRows(sqlite)).toEqual([expect.objectContaining({ day: utcDay(day), completionTokens: 300 })])
  })

  it('rolls back both a late request and its rollup contribution on failure', () => {
    const yesterday = TODAY - DAY_MS
    insertTestRequests(sqlite, [{ id: 'first', startedAt: yesterday + HOUR_MS }])
    backfillTestUsage(sqlite, NOW, 1)
    expect(() =>
      sqlite.transaction(() => {
        insertTestRequests(sqlite, [{ id: 'late', startedAt: yesterday + 2 * HOUR_MS }])
        appendLoggedRequest(sqlite, 'late', yesterday + 2 * HOUR_MS)
        throw new Error('failure')
      })(),
    ).toThrow('failure')
    expect(sqlite.prepare('select count(*) as n from requests').get()).toEqual({ n: 1 })
    expect(rollupRows(sqlite)).toEqual([expect.objectContaining({ requests: 1 })])
  })

  it('reads recent completions and pruned history from the same rollup after backfill', () => {
    insertTestRequests(sqlite, [
      { id: 'a', startedAt: TODAY - 3 * DAY_MS },
      { id: 'b', startedAt: TODAY - DAY_MS },
    ])
    backfillTestUsage(sqlite, NOW, 30)
    // A request arrives after backfill.
    insertTestRequests(sqlite, [{ id: 'c', startedAt: TODAY + 2 * HOUR_MS }])
    appendLoggedRequest(sqlite, 'c', TODAY + 2 * HOUR_MS)
    // pruned from the raw log: only visible through the rollup
    sqlite.prepare('delete from requests where id = ?').run('a')

    const rows = loadDailyRows(sqlite, {
      fromDay: utcDay(TODAY - 6 * DAY_MS),
      toDay: utcDay(TODAY),
      now: NOW,
      retentionDays: 30,
    })
    expect(rows.map((r) => [r.day, r.requests]).sort()).toEqual([
      ['2026-03-07', 1],
      ['2026-03-09', 1],
      ['2026-03-10', 1],
    ])
  })
})
