import { eq, sql } from 'drizzle-orm'
import { parseTranscriptResponse } from '../../features/requests/sessionTranscript.ts'
import { diagnoseRequest, upstreamError } from '../../lib/request-diagnosis.ts'
import type { RequestContext, RelatedRow } from '../../lib/schemas/request-context.ts'
import { db, schema } from '../db/index.ts'
import { decodeBody } from '../payload-codec.ts'
import { getRecentBodies } from '../proxy/recent-bodies.ts'
import { SseUsageScanner, usageFromJsonBody } from '../proxy/usage.ts'
import { runAnalytics } from './analytics.ts'
import { readTiming, type requestContextSnapshot } from './request-context-queries.ts'
import { requestLifecycle, tokenCount } from './request-lifecycle.ts'
import { getNetworkProxySettings } from './settings.ts'

type Snapshot = NonNullable<ReturnType<typeof requestContextSnapshot>>
type Related = NonNullable<Snapshot['related']>
type Row = Related['rows'][number]

// Never fetch neighboring prompts. Bound response reads (including decoded
// size) and use only the selected request's prompt for a context-size error.
async function capture(id: string, side: 'requestBody' | 'responseBody', limit: number) {
  const recent = getRecentBodies(id)?.[side]
  if (recent != null) return Buffer.byteLength(recent) <= limit ? recent : null
  const p = schema.requestPayloads
  const packed = side === 'responseBody' ? p.responseBodyZstd : p.requestBodyZstd
  const row = db
    .select({
      text: sql<string | null>`case when octet_length(${p[side]})<=${limit} then ${p[side]} end`,
      compressed: sql<Buffer | null>`case when length(${packed})<=${limit} then ${packed} end`,
    })
    .from(p)
    .where(eq(p.requestId, id))
    .get()
  if (!row?.compressed) return row?.text ?? null
  try {
    return await decodeBody(row.compressed, limit)
  } catch {
    return null
  }
}

function summary(row: Row, body: string | null, session: boolean) {
  if (row.statusCode >= 400) {
    const type = upstreamError(body)?.type
    if (type === 'exceed_context_size_error') return 'exceed_context'
    return type && /^[\w.-]{1,60}$/.test(type) ? type : `HTTP ${row.statusCode}`
  }
  if (session && body) {
    try {
      const first = parseTranscriptResponse(body, row.streamed).find((part) => part.kind === 'tool' && part.name)
      if (first?.name) return first.name.slice(0, 64)
    } catch {
      /* An incomplete capture can still show token counts. */
    }
  }
  if (row.promptTokens != null && row.completionTokens != null)
    return `${tokenCount(row.promptTokens)} → ${tokenCount(row.completionTokens)} tok`
  return row.endpoint
}

// A missing counter says nothing about retries. Only make this claim
// when every matching row explicitly identifies itself as attempt zero.
function isInitialAttempt(id: string) {
  const headers = db
    .select({ headers: schema.requestPayloads.requestHeaders })
    .from(schema.requestPayloads)
    .where(eq(schema.requestPayloads.requestId, id))
    .get()?.headers
  try {
    return Boolean(headers && JSON.parse(headers)?.['x-stainless-retry-count'] === '0')
  } catch {
    return false
  }
}

async function relatedRequests(
  related: Related,
  anchor: Snapshot['row'],
  anchorBody: string | null,
  signal: AbortSignal,
): Promise<RequestContext['related']> {
  const session = related.kind === 'session'
  const rows: RelatedRow[] = []
  let lastError: string | undefined
  let anchorError: string | undefined
  let count = 0
  let noRetries = true
  let since = anchor.startedAt
  const warm: number[] = []
  for (const [index, row] of related.rows.entries()) {
    signal.throwIfAborted()
    const current = row.id === anchor.id
    const body = current
      ? anchorBody
      : session || row.statusCode >= 400
        ? await capture(row.id, 'responseBody', session ? 512 * 1024 : 32 * 1024)
        : null
    const { load, resident } = readTiming(row.proxyTimingJson)
    const slow = diagnoseRequest({ ...row, load })?.kind === 'cold_start'
    const label = summary(row, body, session)
    const errorType = row.statusCode >= 400 ? (upstreamError(body)?.type ?? row.error) : null
    const error = errorType ? JSON.stringify([row.statusCode, row.model, errorType]) : undefined
    if (current) anchorError = error
    if (!session && error && error === anchorError) {
      noRetries &&= isInitialAttempt(row.id)
      count++
      since = Math.min(since, row.startedAt)
    }
    const prev = rows.at(-1)
    if (!session && error && error === lastError && prev && prev.id !== anchor.id) {
      prev.repeats = (prev.repeats ?? 1) + 1
      continue
    }
    if (rows.length === 6) break
    lastError = error
    if (
      !session &&
      !current &&
      row.startedAt > anchor.startedAt &&
      resident &&
      row.model === anchor.model &&
      row.statusCode >= 200 &&
      row.statusCode < 300
    )
      warm.push(row.durationMs)
    rows.push({
      id: row.id,
      statusCode: row.statusCode,
      startedAt: row.startedAt,
      durationMs: row.durationMs,
      summary: label,
      slow,
      turn: session ? related.firstTurn + index : undefined,
    })
  }
  if (session) return { kind: 'session', rows, sessionId: related.sessionId, total: related.total }
  const footer =
    count > 1
      ? { kind: 'errors' as const, count, since, ...(noRetries && { noRetries }) }
      : rows[0]?.slow && warm.length >= 2 && warm.length === rows.length - 1
        ? { kind: 'warm' as const, averageMs: warm.reduce((a, b) => a + b, 0) / warm.length }
        : undefined
  return { kind: 'key', rows, footer }
}

export async function getRequestContext(id: string, signal: AbortSignal): Promise<RequestContext | null> {
  const snapshot = await runAnalytics('requestContextSnapshot', [id, getNetworkProxySettings().enabled], signal)
  if (!snapshot) return null
  const { row, timing, network, swap, related } = snapshot
  const legacy = row.prefillMs == null && row.decodeMs == null
  const responseBody =
    row.statusCode >= 400 || related?.kind === 'session' || legacy
      ? await capture(id, 'responseBody', 512 * 1024)
      : null
  const contextError = row.statusCode >= 400 && upstreamError(responseBody)?.type === 'exceed_context_size_error'
  const requestBody = contextError ? await capture(id, 'requestBody', 10 * 1024 * 1024) : null
  const diagnosis = diagnoseRequest({ ...row, load: timing.load, requestBody, responseBody })
  if (legacy && responseBody && row.statusCode < 400) {
    const scanner = new SseUsageScanner()
    if (row.streamed) scanner.feed(responseBody, 0)
    const usage = row.streamed ? scanner.done(0) : usageFromJsonBody(responseBody)
    row.freshPromptTokens ??= usage.freshPromptTokens ?? null
    row.prefillMs = usage.prefillMs ?? null
    row.decodeMs = usage.decodeMs ?? null
  }
  return {
    diagnosis,
    lifecycle: requestLifecycle(row, timing, contextError),
    network,
    swap,
    related: related ? await relatedRequests(related, row, responseBody, signal) : undefined,
  }
}
