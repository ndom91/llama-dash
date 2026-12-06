import * as v from 'valibot'

export const MessageMetricsSchema = v.object({
  ttftMs: v.optional(v.number()),
  totalMs: v.optional(v.number()),
  tokIn: v.optional(v.number()),
  tokOut: v.optional(v.number()),
  tokPerSec: v.optional(v.number()),
})

export type MessageMetrics = v.InferOutput<typeof MessageMetricsSchema>

export const ChatMessageSchema = v.object({
  id: v.string(),
  role: v.picklist(['system', 'user', 'assistant']),
  content: v.string(),
  reasoningContent: v.optional(v.string()),
  reasoningTimeMs: v.optional(v.number()),
  metrics: v.optional(MessageMetricsSchema),
})

export type ChatMessage = v.InferOutput<typeof ChatMessageSchema>

const SamplingControlsSchema = v.object({
  temperature: v.number(),
  topP: v.number(),
  topK: v.number(),
  minP: v.optional(v.number()),
  maxTokens: v.nullable(v.number()),
  frequencyPenalty: v.number(),
  presencePenalty: v.number(),
})

export const SamplingDefaultsSchema = v.partial(SamplingControlsSchema)
export type SamplingDefaults = v.InferOutput<typeof SamplingDefaultsSchema>

export const SamplingParamsSchema = v.object({
  ...SamplingControlsSchema.entries,
  stopSequences: v.array(v.string()),
  seed: v.nullable(v.number()),
  n: v.number(),
  stream: v.boolean(),
  responseFormat: v.picklist(['text', 'json']),
  logprobs: v.boolean(),
  reasoningMode: v.picklist(['default', 'on', 'off']),
  /** Sent as reasoning_effort when set. Null leaves the template default. */
  reasoningEffort: v.nullable(v.string()),
})

export type SamplingParams = v.InferOutput<typeof SamplingParamsSchema>
