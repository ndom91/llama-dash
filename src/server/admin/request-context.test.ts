import { zstdCompressSync } from 'node:zlib'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import * as v from 'valibot'
import { RequestContextSchema } from '../../lib/schemas/request-context'
import { sqliteDb } from '../db/index'
import { insertTestRequests } from '../db/test-db'
import { getRequestContext } from './request-context'

const settings = vi.hoisted(() => ({ enabled: true }))
vi.mock('./settings.ts', () => ({ getNetworkProxySettings: () => settings }))
vi.mock('../db/index.ts', async () => {
  const { createMigratedTestDb } = await import('../db/test-db')
  const { drizzle } = await import('drizzle-orm/better-sqlite3')
  const schema = await import('../db/schema')
  const sqliteDb = createMigratedTestDb()
  return { sqliteDb, schema, db: drizzle(sqliteDb, { schema }) }
})

afterAll(() => sqliteDb.close())
beforeEach(() => {
  sqliteDb.exec('delete from requests; delete from network_connections')
  settings.enabled = true
})
const now = 1_800_000_000_000
const signal = new AbortController().signal
async function context(id: string) {
  return v.parse(RequestContextSchema, await getRequestContext(id, signal))
}
function timing(id: string, data: unknown) {
  sqliteDb.prepare('update requests set proxy_timing_json=? where id=?').run(JSON.stringify(data), id)
}

it('keeps the anchor separate, groups consecutive same-key errors and reads compressed captures', async () => {
  const failure = { keyId: 'k', statusCode: 400, durationMs: 506, streamed: false }
  insertTestRequests(sqliteDb, [
    ...['a', 'b', 'c', 'd'].map((id, i) => ({ ...failure, id, startedAt: now - i * 1000 })),
    { id: 'other', startedAt: now - 5, keyId: 'z' },
    { id: 'old', startedAt: now - 900001, keyId: 'k' },
    { id: 'ok', startedAt: now - 900000, keyId: 'k' },
    { id: 'relay', startedAt: now - 30, keyId: 'k', requestClass: 'mcp_relay' },
  ])
  timing('a', { authMs: 1, routeMs: 0.75, sent: 2, headers: 500 })
  const response = JSON.stringify({
    error: { type: 'exceed_context_size_error', n_ctx: 32768, n_prompt_tokens: 112524 },
  })
  const prompt = JSON.stringify({ tools: [{ description: 'ä'.repeat(500) }] })
  for (const id of ['a', 'b', 'c', 'd'])
    sqliteDb
      .prepare(
        'insert into request_payloads(request_id,started_at,request_body_zstd,response_body_zstd) values (?,?,?,?)',
      )
      .run(id, now, zstdCompressSync(prompt), zstdCompressSync(response))
  const result = await context('a')
  expect(result.diagnosis).toMatchObject({
    kind: 'exceed_context_size_error',
    prompt: 112524,
    context: 32768,
    tools: { count: 1 },
  })
  expect(result.lifecycle.map((p) => [p.name, p.durationMs])).toEqual([
    ['received', 0],
    ['auth + policy', 1],
    ['route', 0.75],
    ['upstream: tokenize', 498],
    ['error returned', 6],
  ])
  expect(result.related?.rows.map((r) => [r.id, r.repeats])).toEqual([
    ['a', undefined],
    ['b', 3],
    ['ok', undefined],
  ])
  expect(result.related?.footer).toEqual({ kind: 'errors', count: 4, since: now - 3000 })
  expect(JSON.stringify(result)).not.toContain('description')
  sqliteDb
    .prepare('update request_payloads set request_headers=?')
    .run(JSON.stringify({ 'x-stainless-retry-count': '0' }))
  expect((await context('a')).related?.footer).toMatchObject({ noRetries: true })
})

it('numbers tied starts across retained session rows, with SSE tools and cached prefill', async () => {
  insertTestRequests(
    sqliteDb,
    Array.from('gfedcba', (id) => ({ id, startedAt: now, keyId: 'k', sessionId: 's' })),
  )
  timing('d', { routeMs: 1, alias: true })
  sqliteDb.exec(
    "update requests set cache_read_tokens=16904,prefill_ms=100,decode_ms=700,stream_close_ms=5 where id='d'",
  )
  const data = { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'Edit', arguments: 'secret' } }] } }] }
  sqliteDb
    .prepare("insert into request_payloads(request_id,started_at,response_body) values('d',?,?)")
    .run(now, `data: ${JSON.stringify(data)}\n\ndata: [DONE]\n\n`)
  const result = await context('d')
  expect(result.related).toMatchObject({ kind: 'session', sessionId: 's', total: 7 })
  expect(result.related?.rows.map((r) => [r.turn, r.id])).toEqual([
    [2, 'b'],
    [3, 'c'],
    [4, 'd'],
    [5, 'e'],
    [6, 'f'],
  ])
  expect(result.related?.rows[2].summary).toBe('Edit')
  expect(JSON.stringify(result)).not.toContain('secret')
  expect(result.lifecycle.slice(1)).toMatchObject([
    { detail: 'alias rewrite' },
    { name: 'prefill', detail: '16.9k cached', offsetMs: 195 },
    { name: 'decode', offsetMs: 295 },
    { name: 'close', offsetMs: 995 },
  ])
})

it('limits network matches to the exact client and inclusive minute on either side', async () => {
  insertTestRequests(sqliteDb, [{ id: 'a', startedAt: now, clientHost: 'client' }])
  for (const [i, offset] of [-60001, -60000, 60000, 60001, 0].entries()) {
    sqliteDb
      .prepare(
        "insert into network_connections(id,started_at,duration_ms,client_host,target_host,target_port,outcome,status_code) values (?,?,20,?,'example.org',443,'ok',200)",
      )
      .run(`net_${i}`, now + offset, i === 4 ? 'other' : 'client')
  }
  expect((await context('a')).network?.rows.map((n) => n.id)).toEqual(['net_2', 'net_1'])
  settings.enabled = false
  expect((await context('a')).network).toBeUndefined()
})

it('links a concurrent waiter to the request that initiated a swap', async () => {
  insertTestRequests(sqliteDb, [
    { id: 'first', startedAt: now, durationMs: 16900 },
    { id: 'second', startedAt: now + 2000, durationMs: 14900 },
  ])
  const load = {
    model: 'gemma',
    start: 1100,
    ready: 14200,
    initiatorAt: now,
    ttl: 300,
    unload: { model: 'qwen', start: 0, end: 1100 },
  }
  timing('first', { load })
  timing('second', { load: { ...load, start: 0, ready: 12200, unload: { model: 'qwen', start: 0, end: 0 } } })
  const first = await context('first')
  expect(first.diagnosis).toMatchObject({ kind: 'cold_start', waitMs: 14200, unloaded: 'qwen' })
  expect(first.lifecycle.slice(1).map((p) => p.durationMs)).toEqual([1100, 13100])
  expect((await context('second')).swap).toEqual({ requestId: 'first', model: 'gemma', resident: 'qwen', ttl: 300 })
})

it('does not invent phases or group unrelated keyless requests when captures are missing', async () => {
  insertTestRequests(sqliteDb, [
    { id: 'a', startedAt: now },
    { id: 'b', startedAt: now - 1 },
  ])
  const result = await context('a')
  expect(result.diagnosis).toBeUndefined()
  expect(result.related).toBeUndefined()
  expect(result.lifecycle).toMatchObject([{ name: 'received' }])
  expect(await getRequestContext('missing', signal)).toBeNull()
})

it('only calls follow-ups warm with a positive residency observation', async () => {
  insertTestRequests(sqliteDb, [
    { id: 'cold', startedAt: now, keyId: 'k', durationMs: 12000 },
    { id: 'one', startedAt: now + 15000, keyId: 'k', durationMs: 1900 },
    { id: 'two', startedAt: now + 20000, keyId: 'k', durationMs: 2100 },
  ])
  timing('cold', { load: { model: 'model-a', start: 5, ready: 10000 } })
  timing('one', { resident: true })
  expect((await context('cold')).related?.footer).toBeUndefined()
  timing('two', { resident: true })
  expect((await context('cold')).related?.footer).toEqual({ kind: 'warm', averageMs: 2000 })
})

it('labels prefill with fresh tokens when the prompt includes cached input', async () => {
  insertTestRequests(sqliteDb, [{ id: 'local', startedAt: now, promptTokens: 1024 }])
  sqliteDb.exec("update requests set fresh_prompt_tokens=256,reused_prompt_tokens=768,prefill_ms=10 where id='local'")
  expect((await context('local')).lifecycle.find((p) => p.name === 'prefill')?.detail).toBe('256 fresh')
})
