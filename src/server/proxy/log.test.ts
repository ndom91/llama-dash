import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const settingsMock = vi.hoisted(() => ({
  maxBytes: (32 * 1024) as number | null,
  mcpRelayPersistSuccessBodies: false,
}))

vi.mock('../admin/settings.ts', () => ({
  getPrivacySettings: () => ({
    maxStoredBodyBytes: settingsMock.maxBytes,
    mcpRelayPersistSuccessBodies: settingsMock.mcpRelayPersistSuccessBodies,
  }),
}))

vi.mock('../db/index.ts', async () => {
  const { createMigratedTestDb } = await import('../db/test-db')
  const { drizzle } = await import('drizzle-orm/better-sqlite3')
  const schema = await import('../db/schema')
  const sqliteDb = createMigratedTestDb()
  return { db: drizzle(sqliteDb, { schema }), sqliteDb, schema }
})

import { eq, getTableColumns } from 'drizzle-orm'
import { getRequestMetadataById } from '../admin/requests'
import { subscribeAdminEvents } from '../admin/events'
import { db, schema, sqliteDb } from '../db/index'
import { getRequestStats, seedRequestStats } from '../request-stats'

const persisted = () =>
  db
    .select({ ...getTableColumns(schema.requests), ...getTableColumns(schema.requestPayloads) })
    .from(schema.requests)
    .leftJoin(schema.requestPayloads, eq(schema.requests.id, schema.requestPayloads.requestId))
    .all()
afterAll(() => sqliteDb.close())

vi.mock('../usage-rollup.ts', () => ({ appendLoggedRequest: vi.fn() }))

vi.mock('../pricing.ts', () => ({
  computeCostUsd: () => null,
}))

vi.mock('./recent-bodies.ts', () => ({
  storeRecentBodies: vi.fn(),
  getRecentBodies: () => null,
}))

import { getRequestPayloadsById } from '../admin/requests'
import * as codec from '../payload-codec'
import {
  flushRequestLogQueue,
  getRequestLogQueueStats,
  type RequestLogInput,
  resetRequestLogQueueForTest,
  writeRequestLog,
} from './log'
import { storeRecentBodies } from './recent-bodies'

function row(overrides: Partial<RequestLogInput> = {}): RequestLogInput {
  return {
    startedAt: Date.now(),
    durationMs: 1,
    requestClass: 'inference',
    method: 'POST',
    endpoint: '/v1/messages',
    model: 'model',
    statusCode: 200,
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    cacheCreationTokens: null,
    cacheReadTokens: null,
    streamed: false,
    error: null,
    requestHeaders: null,
    requestBody: null,
    responseHeaders: null,
    responseBody: null,
    streamCloseMs: null,
    keyId: null,
    clientHost: null,
    clientName: null,
    endUserId: null,
    sessionId: null,
    routingRuleId: null,
    routingRuleName: null,
    routingActionType: null,
    routingAuthMode: null,
    routingPreserveAuthorization: false,
    routingTargetType: null,
    routingTargetBaseUrl: null,
    routingTargetCredentialId: null,
    routingRequestedModel: null,
    routingRoutedModel: null,
    routingRejectReason: null,
    ...overrides,
  }
}

describe('request log queue', () => {
  beforeEach(() => {
    resetRequestLogQueueForTest()
    settingsMock.maxBytes = 32 * 1024
    settingsMock.mcpRelayPersistSuccessBodies = false
    sqliteDb.exec('delete from requests')
    vi.mocked(storeRecentBodies).mockClear()
  })

  it('enqueues logs and flushes them later', () => {
    writeRequestLog(row())

    expect(getRequestLogQueueStats()).toMatchObject({ queued: 1, dropped: 0 })
    expect(persisted()).toHaveLength(0)

    flushRequestLogQueue()

    expect(getRequestLogQueueStats()).toMatchObject({ queued: 0, dropped: 0 })
    expect(persisted()).toHaveLength(1)
  })

  it('yields between scheduled batches while tracking pending bytes and preserving order', () => {
    vi.useFakeTimers()
    try {
      const models = Array.from({ length: 202 }, (_, i) => String(i).padStart(3, '0'))
      writeRequestLog(row({ model: models[0] }))
      const bytes = getRequestLogQueueStats().queuedBytes
      for (const model of models.slice(1, 201)) writeRequestLog(row({ model }))
      vi.advanceTimersByTime(25)
      expect(persisted()).toHaveLength(100)
      expect(getRequestLogQueueStats()).toMatchObject({ queued: 101, queuedBytes: 101 * bytes })
      writeRequestLog(row({ model: models[201] }))
      vi.advanceTimersToNextTimer()
      expect(getRequestLogQueueStats()).toMatchObject({ queued: 2, queuedBytes: 2 * bytes })
      vi.advanceTimersToNextTimer()
      expect(getRequestLogQueueStats()).toMatchObject({ queued: 0, queuedBytes: 0 })
      expect(sqliteDb.prepare('select model from requests order by rowid').pluck().all()).toEqual(models)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      resetRequestLogQueueForTest()
      vi.useRealTimers()
    }
  })

  it('compresses after truncation and serves mixed plain and compressed captures', async () => {
    settingsMock.maxBytes = 5000
    const requestBody = '界'.repeat(5000)
    writeRequestLog(row({ requestBody, responseBody: 'small', requestHeaders: '{}' }))
    await vi.waitFor(() => expect(getRequestLogQueueStats().queued).toBe(0))
    const [saved] = persisted()
    expect(saved).toMatchObject({ requestBody: null, responseBody: 'small', responseBodyZstd: null })
    expect(saved.requestBodyZstd!.length).toBeLessThan(5000)
    const totals = sqliteDb.prepare('select * from payload_totals').get() as {
      stored_bytes: number
      saved_bytes: number
    }
    expect(totals.stored_bytes).toBe(saved.requestBodyZstd!.length + 7)
    const body = await getRequestPayloadsById(saved.id)
    expect(body).toMatchObject({ requestHeaders: '{}', responseBody: 'small' })
    expect(body!.requestBody).toMatch(/^界+\n\.\.\.\[truncated \d+ bytes\]$/)
    expect(Buffer.byteLength(body!.requestBody!)).toBeLessThanOrEqual(5000)
    expect(totals.saved_bytes).toBe(Buffer.byteLength(body!.requestBody!) - saved.requestBodyZstd!.length)
    expect(storeRecentBodies).toHaveBeenCalledWith(saved.id, { requestBody, responseBody: 'small' })
  })

  it('skips disabled compression and keeps text if compression costs more', async () => {
    const body = { requestBody: 'a'.repeat(5000), responseBody: 'x', requestBodyZstd: null, responseBodyZstd: null }
    await codec.compressBodies(body, 0)
    expect(body.requestBodyZstd).toBeNull()
    await codec.compressBodies(body, 1)
    expect(body.responseBody).toBe('x')
    expect(body.responseBodyZstd).toBeNull()
    expect(body.requestBodyZstd).not.toBeNull()
  })

  it.each(['shutdown', 'disable capture'])('handles %s during compression', async (action) => {
    vi.useFakeTimers()
    const pending = Promise.resolve(0)
    const compress = vi.spyOn(codec, 'compressBodies').mockReturnValueOnce(pending)
    try {
      const requestBody = 'a'.repeat(5000)
      writeRequestLog(row({ requestBody }))
      vi.advanceTimersByTime(25)
      expect(compress).toHaveBeenCalledOnce()
      expect(getRequestLogQueueStats().queuedBytes).toBeGreaterThan(5000)
      if (action === 'shutdown') flushRequestLogQueue()
      else settingsMock.maxBytes = 0
      await pending
      expect(persisted()).toEqual([
        expect.objectContaining({ requestBody: action === 'shutdown' ? requestBody : null, requestBodyZstd: null }),
      ])
      expect(getRequestLogQueueStats()).toMatchObject({ queued: 0, queuedBytes: 0, dropped: 0 })
    } finally {
      compress.mockRestore()
      vi.useRealTimers()
    }
  })

  it('drains synchronously at shutdown even when a continuation is scheduled', () => {
    vi.useFakeTimers()
    try {
      for (let i = 0; i < 305; i++) writeRequestLog(row())
      vi.advanceTimersByTime(25)
      expect(persisted()).toHaveLength(100)
      flushRequestLogQueue()
      expect(persisted()).toHaveLength(305)
      expect(getRequestLogQueueStats()).toMatchObject({ queued: 0, queuedBytes: 0 })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      resetRequestLogQueueForTest()
      vi.useRealTimers()
    }
  })

  it('publishes the whole batch after commit and isolates failed rows on retry', () => {
    seedRequestStats(sqliteDb)
    const sizes: number[] = []
    const stop = subscribeAdminEvents(() => {
      sizes.push(sqliteDb.inTransaction ? -1 : persisted().length)
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      writeRequestLog(row({ streamed: true }))
      writeRequestLog(row())
      flushRequestLogQueue()
      expect(sizes).toEqual([2, 2])
      expect(persisted().map((r) => r.streamed)).toEqual([true, false])
      sqliteDb.exec(
        "create trigger fail_insert before insert on requests when new.model='bad' begin select raise(abort,'bad row'); end",
      )
      for (const model of ['a', 'bad', 'b']) writeRequestLog(row({ model, requestBody: model }))
      flushRequestLogQueue()
      expect(persisted().map((r) => r.model)).toEqual(['model', 'model', 'a', 'b'])
      expect(sizes).toEqual([2, 2, 3, 4])
      expect(getRequestStats(sqliteDb).reqPerSec).toBe(4 / 60)
      expect(getRequestLogQueueStats().dropped).toBe(1)
      expect(storeRecentBodies).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ requestBody: 'bad' }),
      )
    } finally {
      sqliteDb.exec('drop trigger if exists fail_insert')
      warn.mockRestore()
      stop()
    }
  })

  it('persists complete large request and response bodies when no limit is set', () => {
    settingsMock.maxBytes = null
    const requestBody = 'a'.repeat(400_000)
    const responseBody = 'b'.repeat(300_000)
    writeRequestLog(row({ requestBody, responseBody }))
    flushRequestLogQueue()
    expect(persisted()[0]).toEqual(expect.objectContaining({ requestBody, responseBody }))
    expect(storeRecentBodies).not.toHaveBeenCalled()
  })

  it('keeps metadata and captures atomic and skips empty payload rows', () => {
    writeRequestLog(row())
    writeRequestLog(row({ requestBody: 'captured' }))
    flushRequestLogQueue()
    expect(sqliteDb.prepare('select count(*) from request_payloads').pluck().get()).toBe(1)
    sqliteDb.exec(
      "create trigger fail_capture before insert on request_payloads begin select raise(abort,'capture failure'); end",
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      writeRequestLog(row({ model: 'bad', requestBody: 'failed' }))
      writeRequestLog(row({ model: 'ok' }))
      flushRequestLogQueue()
      expect(persisted().map((r) => r.model)).toEqual(['model', 'model', 'ok'])
      expect(getRequestLogQueueStats().dropped).toBe(1)
    } finally {
      sqliteDb.exec('drop trigger fail_capture')
      warn.mockRestore()
    }
  })

  it('respects small byte limits even when the marker cannot fit', () => {
    settingsMock.maxBytes = 5
    writeRequestLog(row({ requestBody: '界🙂', responseBody: 'abcdef' }))
    flushRequestLogQueue()
    expect(persisted()[0]).toEqual(expect.objectContaining({ requestBody: '界', responseBody: 'abcde' }))
  })

  it('counts omitted UTF-8 bytes and fits the marker within the budget', () => {
    settingsMock.maxBytes = 4 + '\n...[truncated 120 bytes]'.length
    writeRequestLog(row({ requestBody: `🙂${'界'.repeat(40)}` }))
    flushRequestLogQueue()
    expect(persisted()[0]).toEqual(expect.objectContaining({ requestBody: '🙂\n...[truncated 120 bytes]' }))
  })

  it('stores no body text or recent bodies when the body byte limit is zero', () => {
    settingsMock.maxBytes = 0

    writeRequestLog(row({ requestBody: '{"prompt":"secret"}', responseBody: '{"text":"secret"}' }))
    flushRequestLogQueue()

    expect(storeRecentBodies).not.toHaveBeenCalled()
    expect(persisted()[0]).toEqual(
      expect.objectContaining({
        requestBody: null,
        responseBody: null,
      }),
    )
  })

  it('persists numeric phase timings without retaining response bodies', () => {
    settingsMock.maxBytes = 0
    writeRequestLog(
      row({
        prefillMs: 2307.982,
        decodeMs: 1847.728,
        freshPromptTokens: 100,
        reusedPromptTokens: 300,
        draftTokens: 16,
        acceptedDraftTokens: 0,
        firstOutputMs: 300,
        outputSpanMs: 500,
        responseBody: '{"private":true}',
      }),
    )
    flushRequestLogQueue()
    expect(persisted()[0]).toEqual(
      expect.objectContaining({
        prefillMs: 2307.982,
        decodeMs: 1847.728,
        freshPromptTokens: 100,
        reusedPromptTokens: 300,
        draftTokens: 16,
        acceptedDraftTokens: 0,
        firstOutputMs: 300,
        outputSpanMs: 500,
        responseBody: null,
      }),
    )
    expect(getRequestMetadataById(persisted()[0].id)?.efficiency).toEqual({
      cache: { fresh: 100, reused: 300 },
      draft: { proposed: 16, accepted: 0 },
    })
    expect(storeRecentBodies).not.toHaveBeenCalled()
  })

  it('discards captures under byte pressure while preserving metadata and recovering after flush', () => {
    const body = '界'.repeat(6 * 1024 * 1024)
    writeRequestLog(row({ requestBody: body }))
    writeRequestLog(row({ responseBody: body, requestHeaders: 'hdr', totalTokens: 42 }))
    const stats = getRequestLogQueueStats()
    expect(stats.queuedBytes).toBeGreaterThanOrEqual(Buffer.byteLength(body))
    expect(stats.queuedBytes).toBeLessThanOrEqual(32 * 1024 * 1024)
    expect(stats).toMatchObject({ queued: 2, dropped: 0, droppedPayloads: 1 })
    flushRequestLogQueue()
    expect(persisted()).toContainEqual(
      expect.objectContaining({ responseBody: null, requestHeaders: null, totalTokens: 42 }),
    )
    expect(getRequestLogQueueStats().queuedBytes).toBe(0)
    writeRequestLog(row({ requestBody: body }))
    expect(getRequestLogQueueStats().droppedPayloads).toBe(1)
    resetRequestLogQueueForTest()
  })

  it('counts captures discarded during streaming and preserves usage', () => {
    writeRequestLog({ ...row({ requestBody: 'body', totalTokens: 123 }), captureOverflow: true })
    expect(getRequestLogQueueStats()).toMatchObject({ droppedPayloads: 1, dropped: 0 })
    flushRequestLogQueue()
    expect(persisted()[0]).toMatchObject({ totalTokens: 123, requestBody: null, responseBody: null })
  })

  it('drops logs when the queue is full', () => {
    for (let i = 0; i < 1001; i++) writeRequestLog(row())

    expect(getRequestLogQueueStats()).toMatchObject({ queued: 1000, dropped: 1 })
  })

  it('stores only metadata for successful MCP relay logs by default', () => {
    writeRequestLog(
      row({
        requestClass: 'mcp_relay',
        endpoint: '/mcp-relays/github',
        requestHeaders: '{"content-type":"application/json"}',
        requestBody: '{"jsonrpc":"2.0"}',
        responseHeaders: '{"content-type":"application/json"}',
        responseBody: '{"result":true}',
      }),
    )
    flushRequestLogQueue()

    expect(persisted()[0]).toEqual(
      expect.objectContaining({
        requestHeaders: null,
        requestBody: null,
        responseHeaders: null,
        responseBody: null,
      }),
    )
  })
})
