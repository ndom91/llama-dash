import * as v from 'valibot'
import type { ProxyTiming, RequestDiagnosis } from './schemas/request-context.ts'

type Input = {
  statusCode: number
  durationMs: number
  load?: ProxyTiming['load']
  responseBody?: string | null
  requestBody?: string | null
}

const positive = v.pipe(v.number(), v.safeInteger(), v.minValue(1))
const ContextError = v.object({
  type: v.literal('exceed_context_size_error'),
  n_ctx: positive,
  n_prompt_tokens: positive,
})

export function upstreamError(body: string | null | undefined) {
  if (!body) return
  try {
    const data = JSON.parse(body)
    const error = data?.error ?? data
    if (typeof error?.type === 'string') return error as { type: string }
  } catch {
    /* Missing or truncated capture. */
  }
}

// Measure the captured array itself. Re-serializing it changes whitespace
// and escapes, especially for clients that escape all non-ASCII text.
function toolArraySource(body: string) {
  let depth = 0
  let start = -1
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === '"') {
      const keyStart = i++
      while (i < body.length && body[i] !== '"') {
        if (body[i] === '\\') i++
        i++
      }
      if (depth === 1 && body.slice(keyStart, i + 1) === '"tools"') {
        const match = /^\s*:\s*\[/.exec(body.slice(i + 1))
        if (match) start = i + match[0].length
      }
    } else if (c === '[' || c === '{') depth++
    else if (c === ']' || c === '}') {
      depth--
      if (start >= 0 && depth === 1) return body.slice(start, i + 1)
    }
  }
}

function toolShare(body: string | null | undefined) {
  if (!body) return
  try {
    const tools = JSON.parse(body)?.tools
    if (!Array.isArray(tools) || !tools.length) return
    const source = toolArraySource(body)
    if (!source) return
    const encoder = new TextEncoder()
    const share = encoder.encode(source).length / encoder.encode(body).length
    if (share > 0.5) return { count: tools.length, percent: Math.round(share * 100) }
  } catch {
    /* Only complete JSON bodies support byte accounting. */
  }
}

function loadWait(load: NonNullable<ProxyTiming['load']>) {
  return load.ready - load.start + (load.unload ? load.unload.end - load.unload.start : 0)
}

const diagnoses = {
  exceed_context_size_error(input: Input) {
    const parsed = v.safeParse(ContextError, upstreamError(input.responseBody))
    if (!parsed.success || parsed.output.n_prompt_tokens <= parsed.output.n_ctx) return
    return {
      kind: 'exceed_context_size_error',
      prompt: parsed.output.n_prompt_tokens,
      context: parsed.output.n_ctx,
      tools: toolShare(input.requestBody),
    }
  },
  cold_start({ load, durationMs }: Input) {
    if (!load || loadWait(load) <= durationMs / 2) return
    return { kind: 'cold_start', waitMs: loadWait(load), model: load.model, unloaded: load.unload?.model }
  },
  model_load_failure: undefined,
  upstream_timeout: undefined,
  policy_block: undefined,
  rate_limit: undefined,
  oom: undefined,
} satisfies Record<string, ((input: Input) => RequestDiagnosis | undefined) | undefined>

export function diagnoseRequest(input: Input): RequestDiagnosis | undefined {
  const key = diagnosisKey(input)
  if (key) return diagnoses[key]?.(input)
}

function diagnosisKey(input: Input): keyof typeof diagnoses | undefined {
  if (input.statusCode >= 200 && input.statusCode < 300) return 'cold_start'
  if (input.statusCode < 400) return
  const type = upstreamError(input.responseBody)?.type
  if (type === 'exceed_context_size_error' || type === 'model_load_failure' || type === 'oom') return type
  switch (input.statusCode) {
    case 504:
      return 'upstream_timeout'
    case 403:
      return 'policy_block'
    case 429:
      return 'rate_limit'
  }
}
