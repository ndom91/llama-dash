import { getTableColumns, type Placeholder, sql } from 'drizzle-orm'
import { ulid } from 'ulidx'
import { getApiKeyName } from '../admin/api-keys.ts'
import { publishAdminEvent } from '../admin/events.ts'
import { toRequestRow } from '../admin/requests.ts'
import { getPrivacySettings } from '../admin/settings.ts'
import { db, schema, sqliteDb } from '../db/index.ts'
import { config } from '../config.ts'
import { compressBodies } from '../payload-codec.ts'
import { recordModelActivity } from '../model-activity.ts'
import { recordRequestStats } from '../request-stats.ts'
import { computeCostUsd } from '../pricing.ts'
import { appendLoggedRequest } from '../usage-rollup.ts'
import { storeRecentBodies } from './recent-bodies.ts'
import { utf8Prefix } from './text-capture.ts'

const MAX_LOG_QUEUE_SIZE = 1_000
const MAX_LOG_QUEUE_BYTES = 32 * 1024 * 1024
const BATCH_SIZE = 100
const LOG_FLUSH_INTERVAL_MS = 25

const queue: { row: RequestLogInput; bytes: number }[] = []
let continuation: NodeJS.Immediate | undefined
let flushTimer: ReturnType<typeof setTimeout> | undefined
let droppedLogs = 0
let queuedBytes = 0
let droppedPayloads = 0

function truncateBody(body: string | null, maxBytes: number | null): string | null {
  if (body == null) return null
  if (maxBytes == null) return body
  if (maxBytes <= 0) return null
  const fullBytes = Buffer.byteLength(body, 'utf8')
  if (fullBytes <= maxBytes) return body
  const marker = (bytes: number) => `\n...[truncated ${bytes} bytes]`
  const reserve = marker(fullBytes).length
  if (maxBytes < reserve) return utf8Prefix(body, maxBytes).text
  const prefix = utf8Prefix(body, maxBytes - reserve)
  return prefix.text + marker(fullBytes - prefix.bytes)
}

export type RequestLogInput = {
  startedAt: number
  durationMs: number
  requestClass: 'inference' | 'mcp_relay'
  method: string
  endpoint: string
  model: string | null
  statusCode: number
  promptTokens: number | null
  completionTokens: number | null
  totalTokens: number | null
  cacheCreationTokens: number | null
  cacheReadTokens: number | null
  // Used only to price this log entry; it is not persisted.
  cacheReadTokensIncludedInPrompt?: boolean
  streamed: boolean
  error: string | null
  requestHeaders: string | null
  requestBody: string | null
  responseHeaders: string | null
  responseBody: string | null
  streamCloseMs: number | null
  prefillMs?: number | null
  decodeMs?: number | null
  firstOutputMs?: number | null
  outputSpanMs?: number | null
  keyId: string | null
  clientHost: string | null
  clientName: string | null
  endUserId: string | null
  sessionId: string | null
  routingRuleId: string | null
  routingRuleName: string | null
  routingActionType: string | null
  routingAuthMode: string | null
  routingPreserveAuthorization: boolean
  routingTargetType: string | null
  routingTargetBaseUrl: string | null
  routingTargetCredentialId: string | null
  routingRequestedModel: string | null
  routingRoutedModel: string | null
  routingRejectReason: string | null
  credentialInjectionJson?: string | null
}

function stringBytes(row: RequestLogInput) {
  let total = 0
  for (const value of Object.values(row)) if (typeof value === 'string') total += Buffer.byteLength(value)
  return total
}

export function writeRequestLog(row: RequestLogInput) {
  if (queue.length >= MAX_LOG_QUEUE_SIZE) {
    droppedLogs++
    return
  }
  let bytes = stringBytes(row)
  if (queuedBytes + bytes > MAX_LOG_QUEUE_BYTES) {
    // Preserve usage, timings and attribution even when a large capture won't fit.
    row = { ...row, requestBody: null, responseBody: null, requestHeaders: null, responseHeaders: null }
    bytes = stringBytes(row)
    if (queuedBytes + bytes > MAX_LOG_QUEUE_BYTES) {
      droppedLogs++
      return
    }
    droppedPayloads++
  }
  queuedBytes += bytes
  queue.push({ row, bytes })
  if (!flushTimer && !continuation) flushTimer = setTimeout(flushNextBatch, LOG_FLUSH_INTERVAL_MS).unref()
}

export function getRequestLogQueueStats() {
  return { queued: queue.length, dropped: droppedLogs, queuedBytes, droppedPayloads }
}

function cancelScheduledFlush() {
  clearTimeout(flushTimer)
  clearImmediate(continuation)
  flushTimer = undefined
  continuation = undefined
}

export function resetRequestLogQueueForTest() {
  cancelScheduledFlush()
  queue.length = 0
  queuedBytes = 0
  droppedLogs = 0
  droppedPayloads = 0
}

async function flushNextBatch() {
  // Leave the original entries charged to the queue until compression finishes.
  // Shutdown can drain them as plain text while native work is still in flight.
  const first = queue[0]
  const entries = queue.slice(0, BATCH_SIZE)
  let prepared: ReturnType<typeof prepareBatch> | undefined
  try {
    prepared = prepareBatch(entries.map((entry) => entry.row))
    for (const entry of prepared.batch) {
      if (entry.payload) entry.savedBytes = await compressBodies(entry.payload, config.payloadCompressionMinBytes)
      if (queue[0] !== first) return
    }
  } catch {
    // The usual write path retries individual rows if preparation fails.
    prepared = undefined
  }
  if (queue[0] !== first) return
  flushBatch(entries.length, prepared)
  flushTimer = undefined
  // Keep the immediate referenced so idle servers don't wait for unrelated I/O.
  continuation = queue.length ? setImmediate(flushNextBatch) : undefined
}

// Shutdown must finish all pending writes before the process exits.
export function flushRequestLogQueue() {
  while (queue.length) flushBatch()
  cancelScheduledFlush()
}

function flushBatch(count = BATCH_SIZE, prepared?: ReturnType<typeof prepareBatch>) {
  const batch = queue.splice(0, count).map(({ row, bytes }) => {
    queuedBytes -= bytes
    return row
  })
  try {
    writeBatch(batch, prepared)
  } catch (err) {
    // A failed transaction rolled back the whole batch. Isolate bad rows.
    if (batch.length === 1) {
      droppedLogs++
      console.warn('Failed to write request log', err)
      return
    }
    for (const row of batch) {
      try {
        writeRequestLogNow(row)
      } catch (error) {
        droppedLogs++
        console.warn('Failed to write request log', error)
      }
    }
  }
}

function prepareInsert() {
  const bindings = Object.fromEntries(
    Object.keys(getTableColumns(schema.requests)).map((key) => [key, sql.placeholder(key)]),
  ) as Record<keyof typeof schema.requests.$inferSelect, Placeholder>
  return db.insert(schema.requests).values(bindings).prepare()
}

let insert: ReturnType<typeof prepareInsert> | undefined

function prepareLog(row: RequestLogInput, maxBytes: number | null, persistMcp: boolean) {
  const successfulRelay = row.requestClass === 'mcp_relay' && row.statusCode < 400 && row.error == null
  const capture = !successfulRelay || persistMcp
  const { requestBody, responseBody, requestHeaders, responseHeaders, ...metadata } = row
  const payload: Omit<typeof schema.requestPayloads.$inferSelect, 'requestId' | 'startedAt'> = {
    requestBodyZstd: null,
    responseBodyZstd: null,
    requestBody: capture ? truncateBody(requestBody, maxBytes) : null,
    responseBody: capture ? truncateBody(responseBody, maxBytes) : null,
    requestHeaders: capture ? requestHeaders : null,
    responseHeaders: capture ? responseHeaders : null,
  }
  const record = {
    ...metadata,
    id: `req_${ulid()}`,
    startedAt: new Date(row.startedAt),
    costUsd: computeCostUsd(row.model, row),
    prefillMs: row.prefillMs ?? null,
    decodeMs: row.decodeMs ?? null,
    firstOutputMs: row.firstOutputMs ?? null,
    outputSpanMs: row.outputSpanMs ?? null,
    credentialInjectionJson: row.credentialInjectionJson ?? null,
  } satisfies typeof schema.requests.$inferSelect
  const recent =
    capture && maxBytes != null && maxBytes > 0 && (row.requestBody != null || row.responseBody != null)
      ? { requestBody: row.requestBody, responseBody: row.responseBody }
      : null
  return {
    record,
    recent,
    savedBytes: 0,
    payload: Object.values(payload).some((value) => value != null) ? payload : null,
  }
}

let insertPayloadSize: ReturnType<typeof sqliteDb.prepare> | undefined
let insertPayload: ReturnType<typeof sqliteDb.prepare> | undefined

function prepareBatch(rows: RequestLogInput[], privacy = getPrivacySettings()) {
  const batch = rows.map((row) => prepareLog(row, privacy.maxStoredBodyBytes, privacy.mcpRelayPersistSuccessBodies))
  return { batch, privacy }
}

function writeBatch(rows: RequestLogInput[], prepared?: ReturnType<typeof prepareBatch>) {
  const privacy = getPrivacySettings()
  // Capture limits may have changed while native compression was in progress.
  const batch =
    prepared &&
    prepared.privacy.maxStoredBodyBytes === privacy.maxStoredBodyBytes &&
    prepared.privacy.mcpRelayPersistSuccessBodies === privacy.mcpRelayPersistSuccessBodies
      ? prepared.batch
      : prepareBatch(rows, privacy).batch
  insert ??= prepareInsert()
  const statement = insert
  sqliteDb.transaction(() => {
    for (const { record, payload, savedBytes } of batch) {
      statement.run(record)
      if (payload) {
        insertPayload ??= sqliteDb.prepare(`insert into request_payloads
          (request_id,started_at,request_headers,request_body,response_headers,response_body,request_body_zstd,response_body_zstd)
          values (@id,@startedAt,@requestHeaders,@requestBody,@responseHeaders,@responseBody,@requestBodyZstd,@responseBodyZstd)`)
        insertPayload.run({ id: record.id, startedAt: record.startedAt.getTime(), ...payload })
        insertPayloadSize ??= sqliteDb.prepare(`insert into request_payload_sizes
          (request_id,started_at,failed,stored_bytes,saved_bytes) values(@id,@startedAt,@failed,@storedBytes,@savedBytes)`)
        let storedBytes = 0
        for (const value of Object.values(payload)) if (value != null) storedBytes += Buffer.byteLength(value)
        insertPayloadSize.run({
          id: record.id,
          startedAt: record.startedAt.getTime(),
          failed: Number(record.statusCode >= 400 || record.error != null),
          storedBytes,
          savedBytes,
        })
      }
      if (record.requestClass === 'inference') {
        appendLoggedRequest(sqliteDb, record.id, record.startedAt.getTime())
      }
    }
  })()

  // Never retry committed rows if a subscriber or recent-body cache fails.
  for (const { record, recent } of batch) {
    try {
      if (record.requestClass === 'inference') {
        recordModelActivity(record.model, record.startedAt.getTime(), record.statusCode)
        recordRequestStats({
          startedAt: record.startedAt.getTime(),
          durationMs: record.durationMs,
          statusCode: record.statusCode,
          totalTokens: record.totalTokens,
        })
      }
      if (recent) storeRecentBodies(record.id, recent)
      publishAdminEvent('request.completed', {
        request: toRequestRow(record, record.keyId ? getApiKeyName(record.keyId) : null),
      })
    } catch (err) {
      console.warn('Failed to publish committed request log', err)
    }
  }
}

export function writeRequestLogNow(row: RequestLogInput) {
  writeBatch([row])
}
