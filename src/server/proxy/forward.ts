import type { ProxyTiming } from '../../lib/schemas/request-context.ts'
import { modelIsResident, observeModelLoad } from '../inference/load-timing.ts'
import { Agent, type RequestInit as UndiciRequestInit, fetch as undiciFetch } from 'undici'
import { getPrivacySettings } from '../admin/settings.ts'
import { config } from '../config.ts'
import type { ApiKey } from '../db/schema.ts'
import { errorMessage } from '../error-message.ts'
import { inferencePaused } from '../inference/pause-state.ts'
import type { RequestAttribution } from './attribution.ts'
import type { ProxyForwardBody } from './body.ts'
import { filterResponseHeaders, headersToRecord, redactSensitiveHeaders } from './headers.ts'
import { type RequestLogInput, writeRequestLog } from './log.ts'
import { recordTokenUsage } from './rate-limiter.ts'
import { MAX_USAGE_SCAN_BYTES, TextCapture } from './text-capture.ts'
import type { RoutingOutcome } from './transforms.ts'
import { SseUsageScanner, type UsageWithClose, usageFromJsonBody } from './usage.ts'

export type ProxyLogInput = {
  startedAt: number
  timing?: ProxyTiming
  status: number
  requestClass?: RequestLogInput['requestClass']
  method: string
  endpoint: string
  usage: UsageWithClose
  streamed: boolean
  error: string | null
  reqHeaders: string | null
  reqBody: string | null
  resHeaders: string | null
  resBody: string | null
  captureOverflow?: boolean
  keyId: string | null
  reqModel: string | null
  attribution: RequestAttribution
  routing: RoutingOutcome
  credentialInjectionJson?: string | null
}

function formatUpstreamError(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  const cause = err.cause instanceof Error ? `: ${err.cause.message}` : err.cause ? `: ${String(err.cause)}` : ''
  return `${err.message}${cause}`
}

export function nullUsage(model?: string | null): UsageWithClose {
  return {
    model: model ?? null,
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    cacheCreationTokens: null,
    cacheReadTokens: null,
    streamCloseMs: null,
  }
}

function isChatGptCodexResponsesUrl(upstream: string): boolean {
  const url = new URL(upstream)
  return url.origin === 'https://chatgpt.com' && url.pathname === '/backend-api/codex/responses'
}

function isStreamingRequest(body: ProxyForwardBody): boolean {
  if (typeof body !== 'string') return false
  try {
    return JSON.parse(body).stream === true
  } catch {
    return false
  }
}

function deriveClientHost(reqHeadersJson: string | null): string | null {
  if (!reqHeadersJson) return null
  try {
    const headers = JSON.parse(reqHeadersJson) as Record<string, string>
    const origin = headers.origin
    if (origin) {
      try {
        return new URL(origin).hostname
      } catch {
        return origin
      }
    }
    const xff = headers['x-forwarded-for']
    if (xff) return xff.split(',')[0].trim() || null
    return null
  } catch {
    return null
  }
}

// GETs through llama-swap's embedded UI passthroughs are page assets and polling
// (JS, CSS, images, queue state). Log them, but don't store their bodies.
function isUiPassthroughRead(method: string, endpoint: string): boolean {
  if (method !== 'GET') return false
  return ['/comfyui', '/audiocpp'].some((prefix) => endpoint === prefix || endpoint.startsWith(`${prefix}/`))
}

// llama-swap answers every local-model request with 503 while inference is paused.
function pausedUpstreamError(status: number): string | null {
  if (status !== 503 || inferencePaused() !== true) return null
  return 'inference_paused: llama-swap rejected the request because inference is paused'
}

export function writeProxyLog(input: ProxyLogInput) {
  const loggedModel = input.routing.routedModel ?? input.routing.requestedModel ?? input.reqModel ?? input.usage.model

  writeRequestLog({
    startedAt: input.startedAt,
    durationMs: Date.now() - input.startedAt,
    proxyTimingJson: input.timing ? JSON.stringify(input.timing) : null,
    requestClass: input.requestClass ?? 'inference',
    method: input.method,
    endpoint: input.endpoint,
    model: loggedModel,
    statusCode: input.status,
    promptTokens: input.usage.promptTokens,
    completionTokens: input.usage.completionTokens,
    totalTokens: input.usage.totalTokens,
    cacheCreationTokens: input.usage.cacheCreationTokens,
    cacheReadTokens: input.usage.cacheReadTokens,
    cacheReadTokensIncludedInPrompt: input.usage.cacheReadTokensIncludedInPrompt,
    streamed: input.streamed,
    error: input.error,
    requestHeaders: input.reqHeaders,
    requestBody: input.reqBody,
    responseHeaders: input.resHeaders,
    responseBody: input.resBody,
    ...(input.captureOverflow && { captureOverflow: true }),
    streamCloseMs: input.usage.streamCloseMs,
    prefillMs: input.usage.prefillMs ?? null,
    decodeMs: input.usage.decodeMs ?? null,
    freshPromptTokens: input.usage.freshPromptTokens ?? null,
    reusedPromptTokens: input.usage.reusedPromptTokens ?? null,
    draftTokens: input.usage.draftTokens ?? null,
    acceptedDraftTokens: input.usage.acceptedDraftTokens ?? null,
    firstOutputMs: input.usage.firstOutputMs ?? null,
    outputSpanMs: input.usage.outputSpanMs ?? null,
    keyId: input.keyId,
    clientHost: deriveClientHost(input.reqHeaders),
    clientName: input.attribution.clientName,
    endUserId: input.attribution.endUserId,
    sessionId: input.attribution.sessionId,
    routingRuleId: input.routing.ruleId,
    routingRuleName: input.routing.ruleName,
    routingActionType: input.routing.actionType,
    routingAuthMode: input.routing.authMode,
    routingPreserveAuthorization: input.routing.preserveAuthorization,
    routingTargetType: input.routing.targetType,
    routingTargetBaseUrl: input.routing.targetBaseUrl,
    routingTargetCredentialId: input.routing.targetCredentialId,
    routingRequestedModel: input.routing.requestedModel,
    routingRoutedModel: input.routing.routedModel,
    routingRejectReason: input.routing.rejectReason,
    credentialInjectionJson: input.credentialInjectionJson ?? null,
  })
}

// Dedicated undici dispatcher for the upstream proxy fetch only. Raises the
// default 300s headersTimeout so long non-streaming jobs (image gen, big
// batches) that send no response headers until done don't get killed and
// reported as `upstream_unreachable`. Scoped here so other outbound fetches
// (models.dev pricing, GitHub update check, auth) keep fast-failing defaults.
let proxyDispatcher: Agent | undefined
function getProxyDispatcher(): Agent {
  if (!proxyDispatcher) {
    proxyDispatcher = new Agent({
      headersTimeout: config.upstreamHeadersTimeoutMs,
      bodyTimeout: config.upstreamBodyTimeoutMs,
    })
  }
  return proxyDispatcher
}

function stripContentLength(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== 'content-length') out[key] = value
  }
  return out
}

// Response streams whose log row is not queued yet. On shutdown, streams cut
// by the server close queue their rows a few event-loop turns later.
let pendingUpstream = 0
let unloggedStreams = 0
export function hasActiveUpstreamRequests() {
  return pendingUpstream > 0 || unloggedStreams > 0
}
let onStreamsLogged: (() => void) | null = null

function streamLogged() {
  unloggedStreams--
  if (unloggedStreams > 0) return
  onStreamsLogged?.()
  onStreamsLogged = null
}

/** Resolves once every response stream has queued its log row, or after timeoutMs. */
export function waitForStreamLogs(timeoutMs: number): Promise<void> {
  if (unloggedStreams === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs)
    onStreamsLogged = () => {
      clearTimeout(timer)
      resolve()
    }
  })
}

export async function forwardUpstreamAndLog(input: {
  upstream: string
  method: string
  headers: Record<string, string>
  body: ProxyForwardBody
  hasBody: boolean
  startedAt: number
  timing?: ProxyTiming
  endpoint: string
  requestClass?: RequestLogInput['requestClass']
  reqModel: string | null
  reqHeadersJson: string
  reqBody: string | null
  keyId: string | null
  keyRow: Pick<ApiKey, 'id' | 'rateLimitTpm'> | null
  attribution: RequestAttribution
  routing: RoutingOutcome
  credentialInjectionJson?: string | null
}): Promise<Response | { upstreamError: string }> {
  let upstreamResponse: Awaited<ReturnType<typeof undiciFetch>>
  const sentAt = Date.now()
  if (input.timing) input.timing.sent = sentAt - input.startedAt
  if (input.timing && input.routing.targetType !== 'direct' && modelIsResident(input.reqModel))
    input.timing.resident = true
  const finishLoad =
    input.timing && input.routing.targetType !== 'direct'
      ? observeModelLoad(input.reqModel, input.startedAt, sentAt)
      : undefined
  pendingUpstream++
  try {
    const init: UndiciRequestInit = {
      method: input.method,
      headers: stripContentLength(input.headers),
      body: input.body as UndiciRequestInit['body'],
      duplex: input.hasBody ? 'half' : undefined,
      dispatcher: getProxyDispatcher(),
      redirect: 'manual',
    }
    upstreamResponse = await undiciFetch(input.upstream, init)
  } catch (err) {
    finishLoad?.()
    return { upstreamError: formatUpstreamError(err) }
  } finally {
    pendingUpstream--
  }

  if (input.timing) input.timing.headers = Date.now() - input.startedAt
  const resHeadersObj = filterResponseHeaders(upstreamResponse.headers)
  const resHeadersJson = JSON.stringify(redactSensitiveHeaders(headersToRecord(upstreamResponse.headers)))
  const contentType = upstreamResponse.headers.get('content-type') ?? ''
  const isHeaderlessCodex = !contentType && isChatGptCodexResponsesUrl(input.upstream)
  // ChatGPT's Codex endpoint omits Content-Type. Its stream mode still uses
  // SSE, which needs the event scanner for usage and assembled-text logging.
  const isSse = contentType.includes('text/event-stream') || (isHeaderlessCodex && isStreamingRequest(input.body))
  const isJson = contentType.includes('application/json') || (isHeaderlessCodex && !isSse)
  const isBinaryResponse = !isSse && !isJson
  const privacy = getPrivacySettings()
  const captureResponseBodies =
    privacy.captureResponseBodies &&
    privacy.maxStoredBodyBytes !== 0 &&
    !isUiPassthroughRead(input.method, input.endpoint)
  const log = (usage: UsageWithClose, streamed: boolean, error: string | null, capture: TextCapture | null) =>
    writeProxyLog({
      startedAt: input.startedAt,
      timing: input.timing ? { ...input.timing, load: finishLoad?.() } : undefined,
      status: upstreamResponse.status,
      requestClass: input.requestClass,
      method: input.method,
      endpoint: input.endpoint,
      usage,
      streamed,
      error: error ?? pausedUpstreamError(upstreamResponse.status),
      reqHeaders: input.reqHeadersJson,
      reqBody: input.reqBody,
      resHeaders: resHeadersJson,
      resBody: capture?.text() ?? null,
      captureOverflow: capture?.overflow,
      keyId: input.keyId,
      reqModel: input.reqModel,
      attribution: input.attribution,
      routing: input.routing,
      credentialInjectionJson: input.credentialInjectionJson,
    })

  if (!upstreamResponse.body) {
    log(nullUsage(input.reqModel), false, null, null)
    return new Response(null, { status: upstreamResponse.status, headers: resHeadersObj })
  }

  const reader = upstreamResponse.body.getReader()
  const decoder = isBinaryResponse ? null : new TextDecoder()
  const sseScanner = isSse ? new SseUsageScanner(input.startedAt) : null
  const captureLimit =
    captureResponseBodies && privacy.maxStoredBodyBytes == null
      ? null
      : Math.max(MAX_USAGE_SCAN_BYTES, captureResponseBodies ? (privacy.maxStoredBodyBytes ?? 0) : 0)
  const responseCapture = decoder && (isJson || captureResponseBodies) ? new TextCapture(captureLimit) : null
  // A client may hang up while a read is pending (SSE clients often close the
  // socket as soon as they see `data: [DONE]`). cancel() then logs the request;
  // the pending pull must not touch the controller or log a second row --
  // closing a cancelled stream throws "Invalid state: Controller is already
  // closed".
  let logged = false
  unloggedStreams++
  const finish = (usage: UsageWithClose, error: string | null) => {
    if (logged) return
    logged = true
    streamLogged()
    if (input.keyRow?.rateLimitTpm != null && usage.totalTokens != null) {
      recordTokenUsage(input.keyRow.id, input.keyRow.rateLimitTpm, usage.totalTokens)
    }
    log(usage, isSse, error, captureResponseBodies ? responseCapture : null)
  }
  const partialUsage = () => (sseScanner ? sseScanner.done(Date.now()) : nullUsage(input.reqModel))

  const responseBody = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await reader.read()
        if (logged) return
        if (done) {
          controller.close()
          if (decoder) {
            const tail = decoder.decode()
            if (tail) {
              responseCapture?.append(tail)
              if (sseScanner) sseScanner.feed(tail, Date.now())
            }
          }
          const usageBody = isJson ? responseCapture?.usageText() : null
          const usage: UsageWithClose = sseScanner
            ? sseScanner.done(Date.now())
            : usageBody
              ? { ...usageFromJsonBody(usageBody), streamCloseMs: null }
              : nullUsage(input.reqModel)
          if (
            input.endpoint === '/v1/messages/count_tokens' &&
            usage.totalTokens == null &&
            usage.promptTokens != null
          ) {
            usage.totalTokens = usage.promptTokens
          }

          finish(usage, null)
          return
        }
        controller.enqueue(value)
        if (decoder) {
          const text = decoder.decode(value, { stream: true })
          responseCapture?.append(text)
          if (sseScanner) sseScanner.feed(text, Date.now())
        }
      } catch (err) {
        if (logged) return
        controller.error(err)
        finish(partialUsage(), errorMessage(err))
      }
    },
    cancel() {
      reader.cancel().catch(() => {})
      if (logged) return
      // A client that read the stream to [DONE] got the whole reply.
      finish(partialUsage(), sseScanner?.sawDone ? null : 'Client disconnected')
    },
  })

  return new Response(responseBody, {
    status: upstreamResponse.status,
    headers: resHeadersObj,
  })
}
