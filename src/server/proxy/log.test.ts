import { beforeEach, describe, expect, it, vi } from 'vitest'

const settingsMock = vi.hoisted(() => ({
  maxBytes: (32 * 1024) as number | null,
  mcpRelayPersistSuccessBodies: false,
}))

vi.mock('../admin/settings.ts', () => ({
  getBodyLogLimits: () => ({ maxBytes: settingsMock.maxBytes }),
  getPrivacySettings: () => ({ mcpRelayPersistSuccessBodies: settingsMock.mcpRelayPersistSuccessBodies }),
}))

const inserts = vi.hoisted(() => ({ values: vi.fn(() => ({ run: vi.fn() })) }))

vi.mock('../db/index.ts', () => ({
  db: { insert: vi.fn(() => inserts) },
  sqliteDb: { transaction: (fn: () => void) => fn },
  schema: { requests: 'requests' },
}))

vi.mock('../usage-rollup.ts', () => ({ getPrunedBefore: () => 0, appendLoggedRequest: vi.fn() }))

vi.mock('../pricing.ts', () => ({
  computeCostUsd: () => null,
}))

vi.mock('./recent-bodies.ts', () => ({
  storeRecentBodies: vi.fn(),
}))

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
    inserts.values.mockClear()
    vi.mocked(storeRecentBodies).mockClear()
  })

  it('enqueues logs and flushes them later', () => {
    writeRequestLog(row())

    expect(getRequestLogQueueStats()).toEqual({ queued: 1, dropped: 0 })
    expect(inserts.values).not.toHaveBeenCalled()

    flushRequestLogQueue()

    expect(getRequestLogQueueStats()).toEqual({ queued: 0, dropped: 0 })
    expect(inserts.values).toHaveBeenCalledTimes(1)
  })

  it('persists complete large request and response bodies when no limit is set', () => {
    settingsMock.maxBytes = null
    const requestBody = 'a'.repeat(400_000)
    const responseBody = 'b'.repeat(300_000)
    writeRequestLog(row({ requestBody, responseBody }))
    flushRequestLogQueue()
    expect(inserts.values).toHaveBeenCalledWith(expect.objectContaining({ requestBody, responseBody }))
    expect(storeRecentBodies).not.toHaveBeenCalled()
  })

  it('respects small byte limits even when the marker cannot fit', () => {
    settingsMock.maxBytes = 5
    writeRequestLog(row({ requestBody: '界🙂', responseBody: 'abcdef' }))
    flushRequestLogQueue()
    expect(inserts.values).toHaveBeenCalledWith(expect.objectContaining({ requestBody: '界', responseBody: 'abcde' }))
  })

  it('counts omitted UTF-8 bytes and fits the marker within the budget', () => {
    settingsMock.maxBytes = 4 + '\n...[truncated 120 bytes]'.length
    writeRequestLog(row({ requestBody: `🙂${'界'.repeat(40)}` }))
    flushRequestLogQueue()
    expect(inserts.values).toHaveBeenCalledWith(
      expect.objectContaining({ requestBody: '🙂\n...[truncated 120 bytes]' }),
    )
  })

  it('stores no body text or recent bodies when the body byte limit is zero', () => {
    settingsMock.maxBytes = 0

    writeRequestLog(row({ requestBody: '{"prompt":"secret"}', responseBody: '{"text":"secret"}' }))
    flushRequestLogQueue()

    expect(storeRecentBodies).not.toHaveBeenCalled()
    expect(inserts.values).toHaveBeenCalledWith(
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
        firstOutputMs: 300,
        outputSpanMs: 500,
        responseBody: '{"private":true}',
      }),
    )
    flushRequestLogQueue()
    expect(inserts.values).toHaveBeenCalledWith(
      expect.objectContaining({
        prefillMs: 2307.982,
        decodeMs: 1847.728,
        firstOutputMs: 300,
        outputSpanMs: 500,
        responseBody: null,
      }),
    )
    expect(storeRecentBodies).not.toHaveBeenCalled()
  })

  it('drops logs when the queue is full', () => {
    for (let i = 0; i < 1001; i++) writeRequestLog(row())

    expect(getRequestLogQueueStats()).toEqual({ queued: 1000, dropped: 1 })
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

    expect(inserts.values).toHaveBeenCalledWith(
      expect.objectContaining({
        requestHeaders: null,
        requestBody: null,
        responseHeaders: null,
        responseBody: null,
      }),
    )
  })
})
