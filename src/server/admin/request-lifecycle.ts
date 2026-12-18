import type { ProxyTiming, RequestPhase } from '../../lib/schemas/request-context.ts'
import type { requestContextSnapshot } from './request-context-queries.ts'

type Row = NonNullable<ReturnType<typeof requestContextSnapshot>>['row']
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export function tokenCount(n: number) {
  return compact.format(n).toLowerCase()
}

export function requestLifecycle(row: Row, timing: ProxyTiming, contextError: boolean) {
  const phases: RequestPhase[] = []
  const total = row.durationMs
  function add(name: RequestPhase['name'], offsetMs: number, durationMs: number | null | undefined, detail?: string) {
    if (durationMs == null || durationMs < 0) return
    phases.push({ name, offsetMs: Math.max(0, offsetMs), durationMs, detail })
  }
  add('received', 0, 0)
  add('auth + policy', 0, timing.authMs)
  add('route', timing.authMs ?? 0, timing.routeMs, timing.alias ? 'alias rewrite' : undefined)
  const load = timing.load
  if (load) {
    const unload = load.unload
    if (unload && unload.end > unload.start) add('wait: unload', unload.start, unload.end - unload.start, unload.model)
    add('wait: load', load.start, load.ready - load.start, load.model)
  }
  if (row.statusCode >= 400 && row.prefillMs == null && row.decodeMs == null) {
    if (contextError && timing.sent != null && timing.headers != null) {
      const start = load?.ready ?? timing.sent
      add('upstream: tokenize', start, timing.headers - start)
    }
    add('error returned', timing.headers ?? total, total - (timing.headers ?? total))
    return phases
  }
  // Upstream timings are durations. Anchor the pair at the end of output,
  // leaving unmeasured time blank instead of counting it as queueing.
  const close = total - (row.streamCloseMs ?? 0)
  const outputEnd = row.firstOutputMs != null && row.outputSpanMs != null ? row.firstOutputMs + row.outputSpanMs : close
  const decode = outputEnd - (row.decodeMs ?? 0)
  const prefillEnd = row.decodeMs == null ? (row.firstOutputMs ?? decode) : decode
  add(
    'prefill',
    prefillEnd - (row.prefillMs ?? 0),
    row.prefillMs,
    row.freshPromptTokens != null
      ? `${tokenCount(row.freshPromptTokens)} fresh`
      : row.cacheReadTokens
        ? `${tokenCount(row.cacheReadTokens)} cached`
        : row.promptTokens != null
          ? `${tokenCount(row.promptTokens)} tok`
          : undefined,
  )
  add(
    'decode',
    decode,
    row.decodeMs,
    row.completionTokens != null ? `${tokenCount(row.completionTokens)} tok` : undefined,
  )
  add('close', close, row.streamCloseMs)
  return phases
}
