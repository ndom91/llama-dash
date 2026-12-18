import { type Anatomy, requestAnatomy } from './analyzeRequestAnatomy'

/**
 * Phase timings scraped from the upstream response.
 *
 * There is deliberately no `queueMs` or `ttftMs` here: real time-to-first-token
 * needs queue and network time, which we don't capture for proxied requests
 * (the Playground measures it from its own request clock; see
 * use-playground-chat.ts).
 */
export type RequestTiming = {
  prefillMs: number | null
  decodeMs: number | null
  streamCloseMs: number | null
}

export type RequestPayloadSummary = {
  anatomy: Anatomy | null
  model: string | null
  messagesCount: number
  toolsCount: number
  /** Total client events for WebSocket sessions (/v1/realtime), which log `{ events: { type: count } }`. */
  eventsCount: number | null
}

export function parseRequestPayload(body: string | null, endpoint = ''): RequestPayloadSummary {
  const empty: RequestPayloadSummary = {
    anatomy: null,
    model: null,
    messagesCount: 0,
    toolsCount: 0,
    eventsCount: null,
  }
  if (!body) return empty
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>
    return {
      anatomy: requestAnatomy(body, parsed, endpoint),
      model: typeof parsed.model === 'string' ? parsed.model : null,
      messagesCount: Array.isArray(parsed.messages) ? parsed.messages.length : 0,
      toolsCount: Array.isArray(parsed.tools) ? parsed.tools.length : 0,
      eventsCount: countEvents(parsed.events),
    }
  } catch {
    return empty
  }
}

function countEvents(events: unknown): number | null {
  if (events == null || typeof events !== 'object' || Array.isArray(events)) return null
  let total = 0
  for (const count of Object.values(events)) {
    if (typeof count === 'number') total += count
  }
  return total
}

export type SseEvent = {
  event: string | null
  data: string
  parsedData: Record<string, unknown> | null
  isDone: boolean
}

export type ParsedSseStream = {
  events: Array<SseEvent>
  latestTimingData: Record<string, unknown> | null
  truncationNotice?: string | null
}

export function parseSseStream(body: string): ParsedSseStream {
  const events: Array<SseEvent> = []
  let latestTimingData: Record<string, unknown> | null = null
  const marker = body.match(/\r?\n(\.\.\.\[truncated \d+ bytes\])$/)
  const captured = marker ? body.slice(0, marker.index) : body
  for (const block of captured.split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue
    let event: string | null = null
    const dataLines: Array<string> = []
    for (const rawLine of block.split('\n')) {
      const line = rawLine.replace(/\r$/, '')
      if (line.startsWith('event:')) {
        event = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(line.startsWith('data: ') ? 6 : 5))
      }
    }
    const data = dataLines.join('\n').trim()
    if (event == null && data === '') continue
    const isDone = data === '[DONE]'
    let parsedData: Record<string, unknown> | null = null
    if (!isDone && data !== '') {
      try {
        parsedData = JSON.parse(data) as Record<string, unknown>
        if ('timings' in parsedData && parsedData.timings && typeof parsedData.timings === 'object') {
          latestTimingData = parsedData
        }
      } catch {}
    }
    events.push({ event, data, parsedData, isDone })
  }
  return { events, latestTimingData, truncationNotice: marker?.[1] ?? null }
}

export function assembleSseText(stream: ParsedSseStream | null): string {
  return stream ? reduceSseText(stream, '', (text, chunk) => text + chunk) : ''
}

export function sseTextLength(stream: ParsedSseStream): number {
  return reduceSseText(stream, 0, (length, chunk) => length + chunk.length)
}

// The collapsed panel only needs a count. Share delta selection and the
// completed-output fallback so that its count always matches the copied text.
function reduceSseText<T>(stream: ParsedSseStream, empty: T, append: (value: T, chunk: string) => T): T {
  let out = empty
  let completedText = empty
  for (const e of stream.events) {
    const data = e.parsedData
    if (!data) continue
    // OpenAI: choices[0].delta.content
    const choices = (data as { choices?: unknown }).choices
    if (Array.isArray(choices)) {
      for (const choice of choices) {
        const content = (choice as { delta?: { content?: unknown } })?.delta?.content
        if (typeof content === 'string') out = append(out, content)
      }
      continue
    }
    // OpenAI Responses: response.output_text.delta → delta. When only the
    // terminal event was captured, fall back to its completed output below.
    if ((data as { type?: unknown }).type === 'response.output_text.delta') {
      const delta = (data as { delta?: unknown }).delta
      if (typeof delta === 'string') out = append(out, delta)
      continue
    }
    if (!out && data.type === 'response.output_text.done') {
      const text = (data as { text?: unknown }).text
      if (typeof text === 'string') completedText = append(completedText, text)
      continue
    }
    if (!out && data.type === 'response.completed') {
      const output = (data as { response?: { output?: unknown } }).response?.output
      if (Array.isArray(output)) {
        let text = empty
        let found = false
        for (const item of output) {
          const content = (item as { content?: unknown }).content
          if (!Array.isArray(content)) continue
          for (const part of content) {
            const outputText = part as { type?: unknown; text?: unknown }
            if (outputText.type === 'output_text' && typeof outputText.text === 'string') {
              text = append(text, outputText.text)
              found = true
            }
          }
        }
        if (found) completedText = text
      }
      continue
    }
    // Anthropic: content_block_delta → delta.text
    if ((data as { type?: unknown }).type === 'content_block_delta') {
      const delta = (data as { delta?: { type?: unknown; text?: unknown } }).delta
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') out = append(out, delta.text)
    }
  }
  return out || completedText
}

export type ResponseAnalysis = {
  displayBody: string
  isJson: boolean
  isSse: boolean
}

/** True when the body starts like an SSE stream (`event:` / `data:` fields near the top). */
export function looksLikeSse(body: string): boolean {
  return /^(?:event|data):/m.test(body.slice(0, 128))
}

export function analyzeResponse(responseBody: string | null, streamed: boolean): ResponseAnalysis {
  if (!responseBody) return { displayBody: '', isJson: false, isSse: false }
  // Streamed is not always SSE: WebSocket sessions (/v1/realtime) log a JSON summary of event counts.
  if (!streamed || !looksLikeSse(responseBody)) {
    const trimmed = responseBody.trimStart()
    return {
      displayBody: responseBody,
      isJson: trimmed.startsWith('{') || trimmed.startsWith('['),
      isSse: false,
    }
  }
  // Streamed bodies render as a sequence of event/data blocks — the
  // RequestSseEvents component handles parsing + per-event JSON highlight.
  return { displayBody: responseBody, isJson: false, isSse: true }
}

export function analyzeTiming(sse: ParsedSseStream | null, streamCloseMs: number | null): RequestTiming {
  const result: RequestTiming = {
    prefillMs: null,
    decodeMs: null,
    streamCloseMs,
  }
  const lastChunk = sse?.latestTimingData
  if (
    !lastChunk ||
    typeof lastChunk !== 'object' ||
    !('timings' in lastChunk) ||
    !lastChunk.timings ||
    typeof lastChunk.timings !== 'object'
  ) {
    return result
  }
  const timings = lastChunk.timings as Record<string, unknown>
  result.prefillMs = validDuration(timings.prompt_ms)
  result.decodeMs = validDuration(timings.predicted_ms)
  return result
}

function validDuration(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

export function analyzeJsonTiming(responseBody: string | null, streamCloseMs: number | null): RequestTiming {
  if (!responseBody) return analyzeTiming(null, streamCloseMs)
  try {
    const body: unknown = JSON.parse(responseBody)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return analyzeTiming(null, streamCloseMs)
    return analyzeTiming({ events: [], latestTimingData: body as Record<string, unknown> }, streamCloseMs)
  } catch {
    return analyzeTiming(null, streamCloseMs)
  }
}

/**
 * Headers that actually matter when debugging a proxied request, in the order an
 * operator wants to read them.
 */
const HEADER_PRIORITY = [
  'authorization',
  'content-type',
  'content-length',
  'content-encoding',
  'transfer-encoding',
  'accept',
  'user-agent',
]

/**
 * Browser-emitted headers that are almost never why a request behaved the way it
 * did. Rendered flat and in serialization order, eight of these were enough to
 * push `content-type` below the fold of a pane capped at 50% height.
 */
const HEADER_BOILERPLATE_EXACT = new Set([
  'accept-encoding',
  'accept-language',
  'cache-control',
  'connection',
  'cookie',
  'dnt',
  'origin',
  'pragma',
  'priority',
  'referer',
  'te',
  'upgrade-insecure-requests',
])

const HEADER_BOILERPLATE_PREFIXES = ['sec-ch-ua', 'sec-fetch-', 'sec-gpc']

function isBoilerplateHeader(key: string): boolean {
  const k = key.toLowerCase()
  if (HEADER_BOILERPLATE_EXACT.has(k)) return true
  return HEADER_BOILERPLATE_PREFIXES.some((prefix) => k.startsWith(prefix))
}

export type GroupedHeaders = {
  /** Priority headers first in curated order, then everything else A-Z. */
  primary: Array<[string, string]>
  /** Browser noise, A-Z. Collapsed in the UI by default. */
  boilerplate: Array<[string, string]>
}

export function groupHeaders(entries: Array<[string, string]>): GroupedHeaders {
  const priority: Array<[string, string]> = []
  const neutral: Array<[string, string]> = []
  const boilerplate: Array<[string, string]> = []

  for (const entry of entries) {
    if (isBoilerplateHeader(entry[0])) boilerplate.push(entry)
    else if (HEADER_PRIORITY.includes(entry[0].toLowerCase())) priority.push(entry)
    else neutral.push(entry)
  }

  priority.sort((a, b) => HEADER_PRIORITY.indexOf(a[0].toLowerCase()) - HEADER_PRIORITY.indexOf(b[0].toLowerCase()))
  const byKey = (a: [string, string], b: [string, string]) => a[0].localeCompare(b[0])
  neutral.sort(byKey)
  boilerplate.sort(byKey)

  return { primary: [...priority, ...neutral], boilerplate }
}

export function deriveClientLabel(headers: Record<string, string> | null) {
  if (!headers) return null
  const origin = headers.origin
  if (origin) {
    try {
      return new URL(origin).hostname
    } catch {
      return origin
    }
  }
  return headers['x-forwarded-for'] ?? null
}

export function parseHeaderMap(headers: string | null): Record<string, string> | null {
  if (!headers) return null
  try {
    return JSON.parse(headers) as Record<string, string>
  } catch {
    return null
  }
}

export function calculateTokPerSec(completionTokens: number | null, durationMs: number): number | null {
  if (completionTokens == null || durationMs <= 0) return null
  return Math.round((completionTokens / durationMs) * 1000)
}

export function deriveRewriteLabel(
  requestedModel: string | null,
  servedModel: string | null,
  responseHeaders: Record<string, string> | null,
) {
  const alias = responseHeaders?.['x-alias-from']
  if (alias) return 'alias'
  if (requestedModel && servedModel && requestedModel !== servedModel) return 'rewrite'
  return null
}

export function buildCurlCommand(
  endpoint: string,
  requestBody: string | null,
  requestHeaders: Record<string, string> | null,
) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://llama-dash.example'
  const auth = requestHeaders?.authorization
    ? maskSensitive('authorization', requestHeaders.authorization)
    : 'Bearer sk-…'
  const contentType = requestHeaders?.['content-type'] ?? 'application/json'
  const body = requestBody ?? '{}'
  return `curl ${origin}${endpoint} \\
  -H "Authorization: ${auth}" \\
  -H "Content-Type: ${contentType}" \\
  -d '${body.replace(/'/g, "'\\''")}'`
}

export function tryPrettyJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return null
  }
}

// Re-indent JSON-like text tokenwise so we can still pretty-print truncated
// payloads (the tail ends with "...[truncated N bytes]" and won't parse).
// Not a validator — whatever trailing garbage the input carries is preserved
// verbatim at the current indent level so the highlighter still styles it.
export function prettyPrintJsonLenient(text: string): string | null {
  const first = text.search(/\S/)
  if (first === -1) return null
  const head = text[first]
  if (head !== '{' && head !== '[') return null

  let out = ''
  let depth = 0
  let inString = false
  let escaped = false
  const indent = () => `\n${'  '.repeat(depth)}`

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      out += ch
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === '"') inString = false
      continue
    }
    switch (ch) {
      case '"':
        inString = true
        out += ch
        break
      case '{':
      case '[': {
        const next = peekNonWs(text, i + 1)
        out += ch
        if (next === '}' || next === ']') break
        depth++
        out += indent()
        break
      }
      case '}':
      case ']': {
        const last = out.charCodeAt(out.length - 1)
        // compact empty container: previous char is the matching opener
        if (last === 0x7b /* { */ || last === 0x5b /* [ */) {
          out += ch
          break
        }
        depth = Math.max(0, depth - 1)
        out += indent() + ch
        break
      }
      case ',':
        out += ch + indent()
        break
      case ':':
        out += `${ch} `
        break
      case ' ':
      case '\t':
      case '\n':
      case '\r':
        break
      default:
        out += ch
    }
  }
  return out
}

function peekNonWs(text: string, from: number): string | null {
  for (let i = from; i < text.length; i++) {
    const ch = text[i]
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') return ch
  }
  return null
}

export function formatCostUsd(usd: number): string {
  if (usd >= 1) return `$${usd.toFixed(2)}`
  if (usd >= 0.01) return `$${usd.toFixed(4)}`
  if (usd > 0) return `<$0.01`
  return '—'
}

export function byteSize(str: string): string {
  const bytes = new Blob([str]).size
  if (bytes < 1024) return `${bytes}B`
  return `${(bytes / 1024).toFixed(1)}KB`
}

export function maskSensitive(key: string, value: string): string {
  const k = key.toLowerCase()
  if (k === 'authorization' && value.startsWith('Bearer ') && value.length > 14) {
    const token = value.slice(7)
    return `Bearer ${token.slice(0, 8)}…`
  }
  return value
}
