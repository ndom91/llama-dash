import { type InferenceTimings, readInferenceTimings } from './inference-timings'
import type { SamplingParams } from './schemas/playground'

export type StreamEvent =
  | { kind: 'request-sent'; body: Record<string, unknown>; url: string; at: number }
  | { kind: 'first-byte'; at: number }
  | { kind: 'reasoning-start'; at: number }
  | { kind: 'content-start'; at: number }
  | { kind: 'timings'; timings: InferenceTimings; at: number }
  | { kind: 'chunk'; content: string; reasoningContent?: string; at: number }
  | { kind: 'usage'; promptTokens?: number; completionTokens?: number; at: number }
  | { kind: 'done'; finishReason?: string; at: number }
  | { kind: 'closed'; at: number }
  | { kind: 'error'; message: string; at: number }

export type StreamChunk = {
  content: string
  reasoningContent?: string
  done: boolean
  finishReason?: string
  promptTokens?: number
  completionTokens?: number
  timings?: InferenceTimings
}

export type StreamRequestOptions = {
  messages: Array<{ role: string; content: string }>
  model: string
  sampling: SamplingParams
  reasoningEffortLevels?: string[] | null
  includeTimings?: boolean
  signal?: AbortSignal
  apiKey?: string
  onEvent?: (ev: StreamEvent) => void
}

export function reasoningEffortForOff(levels: string[] | null | undefined) {
  if (!levels?.length || levels.includes('off')) return 'off'
  if (levels.includes('none')) return 'none'
  // Levels are ordered lowest first. Templates that ignore enable_thinking
  // can default to a much higher effort (e.g. Muse Glimmer defaults to xhigh).
  return levels[0]
}

function buildBody(opts: StreamRequestOptions): Record<string, unknown> {
  const s = opts.sampling
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: s.stream,
    temperature: s.temperature,
    top_p: s.topP,
    top_k: s.topK,
    frequency_penalty: s.frequencyPenalty,
    presence_penalty: s.presencePenalty,
    n: s.n,
  }
  if (opts.includeTimings) body.timings_per_token = true
  if (s.minP != null) body.min_p = s.minP
  if (s.maxTokens != null) body.max_tokens = s.maxTokens
  if (s.stopSequences.length > 0) body.stop = s.stopSequences
  if (s.seed != null) body.seed = s.seed
  if (s.responseFormat === 'json') body.response_format = { type: 'json_object' }
  if (s.logprobs) body.logprobs = true
  if (s.reasoningMode === 'off') {
    body.chat_template_kwargs = { enable_thinking: false }
    body.reasoning_effort = reasoningEffortForOff(opts.reasoningEffortLevels)
  } else {
    if (s.reasoningMode === 'on') body.chat_template_kwargs = { enable_thinking: true }
    if (s.reasoningEffort) body.reasoning_effort = s.reasoningEffort
  }
  return body
}

export async function* streamChatCompletion(opts: StreamRequestOptions): AsyncGenerator<StreamChunk> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`

  const body = buildBody(opts)
  const url = '/v1/chat/completions'
  opts.onEvent?.({ kind: 'request-sent', body, url, at: Date.now() })

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  })

  if (!res.ok) {
    const errBody = await res.text().catch(() => '')
    const msg = `${res.status}: ${errBody.slice(0, 300)}`
    opts.onEvent?.({ kind: 'error', message: msg, at: Date.now() })
    throw new Error(msg)
  }

  if (!res.body) {
    const msg = 'No response body'
    opts.onEvent?.({ kind: 'error', message: msg, at: Date.now() })
    throw new Error(msg)
  }

  const decoder = new TextDecoder()
  let buffer = ''
  let sawFirstByte = false
  let sawFirstContent = false
  let sawFirstReasoning = false
  let sawDone = false

  const json = res.headers.get('content-type')?.includes('application/json')
  const emitChunkEvents = (chunk: StreamChunk) => {
    if (chunk.reasoningContent && !sawFirstReasoning) {
      sawFirstReasoning = true
      opts.onEvent?.({ kind: 'reasoning-start', at: Date.now() })
    }
    if (!json && chunk.content && !sawFirstContent) {
      sawFirstContent = true
      opts.onEvent?.({ kind: 'content-start', at: Date.now() })
    }
    if (chunk.content || chunk.reasoningContent) {
      opts.onEvent?.({
        kind: 'chunk',
        content: chunk.content,
        reasoningContent: chunk.reasoningContent,
        at: Date.now(),
      })
    }
    if (chunk.promptTokens != null || chunk.completionTokens != null) {
      opts.onEvent?.({
        kind: 'usage',
        promptTokens: chunk.promptTokens,
        completionTokens: chunk.completionTokens,
        at: Date.now(),
      })
    }
    if (chunk.timings) opts.onEvent?.({ kind: 'timings', timings: chunk.timings, at: Date.now() })
    if (chunk.done && !sawDone) {
      sawDone = true
      opts.onEvent?.({ kind: 'done', finishReason: chunk.finishReason, at: Date.now() })
    }
  }

  if (json) {
    const chunk = parseChatResponse(await res.json())
    if (chunk) {
      emitChunkEvents(chunk)
      yield chunk
    }
    opts.onEvent?.({ kind: 'done', finishReason: chunk?.finishReason, at: Date.now() })
    opts.onEvent?.({ kind: 'closed', at: Date.now() })
    return
  }

  const reader = res.body.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break

      if (!sawFirstByte) {
        sawFirstByte = true
        opts.onEvent?.({ kind: 'first-byte', at: Date.now() })
      }

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        const chunk = parseSseLine(line)
        if (!chunk) continue
        emitChunkEvents(chunk)
        yield chunk
      }
    }

    const tail = decoder.decode()
    if (tail) buffer += tail
    if (buffer.trim()) {
      const chunk = parseSseLine(buffer)
      if (chunk) {
        emitChunkEvents(chunk)
        yield chunk
      }
    }
    opts.onEvent?.({ kind: 'closed', at: Date.now() })
  } finally {
    reader.releaseLock()
  }
}

function parseSseLine(line: string): StreamChunk | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return null

  const data = trimmed.slice(5).trim()
  if (data === '[DONE]') return { content: '', done: true }

  try {
    return parseChatResponse(JSON.parse(data))
  } catch {
    return null
  }
}

type ChatResponse = Record<string, unknown> & {
  choices?: Array<{ delta?: Record<string, string>; message?: Record<string, string>; finish_reason?: string }>
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

function parseChatResponse(parsed: ChatResponse): StreamChunk | null {
  const choice = parsed.choices?.[0]
  const delta = choice?.delta ?? choice?.message
  const usage = parsed.usage
  const timings: InferenceTimings = {}
  readInferenceTimings(parsed, timings)
  const hasTimings = Object.keys(timings).length > 0
  if (!delta && !usage && !choice?.finish_reason && !hasTimings) return null
  return {
    content: delta?.content ?? '',
    reasoningContent: delta?.reasoning_content,
    done: false,
    finishReason: choice?.finish_reason,
    promptTokens: usage?.prompt_tokens,
    completionTokens: usage?.completion_tokens,
    timings: hasTimings ? timings : undefined,
  }
}
