import * as v from 'valibot'
import { NetworkConnectionSchema } from './network.ts'

// Elapsed milliseconds relative to receipt, except for the absolute start of
// the first request observed waiting for this load.
const LoadSchema = v.object({
  model: v.string(),
  start: v.number(),
  ready: v.number(),
  initiatorAt: v.optional(v.number()),
  unload: v.optional(v.object({ model: v.string(), start: v.number(), end: v.number() })),
  ttl: v.optional(v.number()),
})
export const ProxyTimingSchema = v.object({
  authMs: v.optional(v.number()),
  routeMs: v.optional(v.number()),
  alias: v.optional(v.boolean()),
  resident: v.optional(v.boolean()),
  sent: v.optional(v.number()),
  headers: v.optional(v.number()),
  load: v.optional(LoadSchema),
})
export type ProxyTiming = v.InferOutput<typeof ProxyTimingSchema>

const DiagnosisSchema = v.variant('kind', [
  v.object({
    kind: v.literal('exceed_context_size_error'),
    prompt: v.number(),
    context: v.number(),
    tools: v.optional(v.object({ count: v.number(), percent: v.number() })),
  }),
  v.object({ kind: v.literal('cold_start'), waitMs: v.number(), model: v.string(), unloaded: v.optional(v.string()) }),
])
export type RequestDiagnosis = v.InferOutput<typeof DiagnosisSchema>

const PhaseSchema = v.object({
  name: v.picklist([
    'received',
    'auth + policy',
    'route',
    'queue',
    'wait: unload',
    'wait: load',
    'upstream: tokenize',
    'prefill',
    'decode',
    'close',
    'error returned',
  ]),
  offsetMs: v.number(),
  durationMs: v.number(),
  detail: v.optional(v.string()),
})
export type RequestPhase = v.InferOutput<typeof PhaseSchema>

const RelatedRowSchema = v.object({
  id: v.string(),
  startedAt: v.number(),
  statusCode: v.number(),
  durationMs: v.number(),
  summary: v.string(),
  slow: v.boolean(),
  turn: v.optional(v.number()),
  repeats: v.optional(v.number()),
})
export type RelatedRow = v.InferOutput<typeof RelatedRowSchema>

export const RequestContextSchema = v.object({
  diagnosis: v.optional(DiagnosisSchema),
  lifecycle: v.array(PhaseSchema),
  related: v.optional(
    v.object({
      kind: v.picklist(['session', 'key']),
      rows: v.array(RelatedRowSchema),
      sessionId: v.optional(v.string()),
      total: v.optional(v.number()),
      footer: v.optional(
        v.variant('kind', [
          v.object({
            kind: v.literal('errors'),
            count: v.number(),
            since: v.number(),
            noRetries: v.optional(v.boolean()),
          }),
          v.object({ kind: v.literal('warm'), averageMs: v.number() }),
        ]),
      ),
    }),
  ),
  swap: v.optional(
    v.object({
      resident: v.string(),
      model: v.string(),
      requestId: v.optional(v.string()),
      ttl: v.optional(v.number()),
    }),
  ),
  network: v.optional(
    v.object({
      client: v.string(),
      from: v.number(),
      to: v.number(),
      rows: v.array(
        v.pick(NetworkConnectionSchema, ['id', 'startedAt', 'durationMs', 'targetHost', 'targetPort', 'outcome']),
      ),
    }),
  ),
})
export type RequestContext = v.InferOutput<typeof RequestContextSchema>
