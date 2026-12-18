import type { InferenceEfficiency } from './schemas/inference-efficiency.ts'

export type InferenceCounters = {
  freshPromptTokens?: number | null
  reusedPromptTokens?: number | null
  draftTokens?: number | null
  acceptedDraftTokens?: number | null
}

export type InferenceTimings = InferenceCounters & {
  predictedTokens?: number
  prefillMs?: number
  decodeMs?: number
}

// Each timings block is a cumulative snapshot. Merge only reported fields,
// including explicit zeros, so a sparse terminal event keeps earlier readings.
export function readInferenceTimings(body: Record<string, unknown>, out: InferenceTimings) {
  const t = body.timings as Record<string, unknown> | undefined
  const prompt = t?.prompt_n ?? body['timings/prompt_n']
  const cached = t?.cache_n ?? body['timings/cache_n']
  const predicted = t?.predicted_n ?? body['timings/predicted_n']
  const drafted = t?.draft_n ?? body['timings/draft_n']
  const accepted = t?.draft_n_accepted ?? body['timings/draft_n_accepted']
  const prefill = t?.prompt_ms ?? body['timings/prompt_ms']
  const decode = t?.predicted_ms ?? body['timings/predicted_ms']
  if (count(prompt)) out.freshPromptTokens = prompt
  if (count(cached)) out.reusedPromptTokens = cached
  if (count(predicted)) out.predictedTokens = predicted
  if (count(drafted)) out.draftTokens = drafted
  if (count(accepted)) out.acceptedDraftTokens = accepted
  if (typeof prefill === 'number' && Number.isFinite(prefill) && prefill >= 0) out.prefillMs = prefill
  if (typeof decode === 'number' && Number.isFinite(decode) && decode >= 0) out.decodeMs = decode
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function timedPromptTokens(t: InferenceCounters) {
  return t.freshPromptTokens == null ? undefined : t.freshPromptTokens + (t.reusedPromptTokens ?? 0)
}

// Never pair a numerator from one request with a denominator from another.
export function inferenceEfficiency(rows: readonly InferenceCounters[]): InferenceEfficiency | undefined {
  let fresh = 0
  let reused = 0
  let proposed = 0
  let accepted = 0
  for (const row of rows) {
    if (count(row.freshPromptTokens) && count(row.reusedPromptTokens)) {
      fresh += row.freshPromptTokens
      reused += row.reusedPromptTokens
    }
    if (count(row.draftTokens) && count(row.acceptedDraftTokens) && row.acceptedDraftTokens <= row.draftTokens) {
      proposed += row.draftTokens
      accepted += row.acceptedDraftTokens
    }
  }
  if (!fresh && !reused && !proposed) return
  return {
    cache: fresh + reused > 0 ? { fresh, reused } : undefined,
    draft: proposed > 0 ? { proposed, accepted } : undefined,
  }
}
