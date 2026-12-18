import * as v from 'valibot'
import { InferenceEfficiencySchema } from './inference-efficiency.ts'

export const ApiRequestSchema = v.object({
  id: v.string(),
  startedAt: v.string(),
  durationMs: v.number(),
  requestClass: v.picklist(['inference', 'mcp_relay']),
  method: v.string(),
  endpoint: v.string(),
  model: v.nullable(v.string()),
  statusCode: v.number(),
  promptTokens: v.nullable(v.number()),
  completionTokens: v.nullable(v.number()),
  totalTokens: v.nullable(v.number()),
  cacheCreationTokens: v.nullable(v.number()),
  cacheReadTokens: v.nullable(v.number()),
  costUsd: v.nullable(v.number()),
  streamed: v.boolean(),
  error: v.nullable(v.string()),
  keyName: v.nullable(v.string()),
  clientHost: v.nullable(v.string()),
  clientName: v.nullable(v.string()),
  endUserId: v.nullable(v.string()),
  sessionId: v.nullable(v.string()),
  routingRuleName: v.nullable(v.string()),
  routingActionType: v.nullable(v.string()),
  routingAuthMode: v.nullable(v.string()),
  routingPreserveAuthorization: v.boolean(),
  routingTargetType: v.nullable(v.string()),
  routingTargetBaseUrl: v.nullable(v.string()),
  routingTargetCredentialId: v.nullable(v.string()),
  routingRoutedModel: v.nullable(v.string()),
  credentialInjectionJson: v.nullable(v.string()),
})

export type ApiRequest = v.InferOutput<typeof ApiRequestSchema>

export const ApiRequestDetailSchema = v.object({
  ...ApiRequestSchema.entries,
  requestHeaders: v.nullable(v.string()),
  requestBody: v.nullable(v.string()),
  responseHeaders: v.nullable(v.string()),
  responseBody: v.nullable(v.string()),
  streamCloseMs: v.nullable(v.number()),
  prefillMs: v.nullable(v.number()),
  decodeMs: v.nullable(v.number()),
  efficiency: v.optional(InferenceEfficiencySchema),
  firstOutputMs: v.nullable(v.number()),
  outputSpanMs: v.nullable(v.number()),
  clientName: v.nullable(v.string()),
  endUserId: v.nullable(v.string()),
  sessionId: v.nullable(v.string()),
  routingRuleId: v.nullable(v.string()),
  routingRuleName: v.nullable(v.string()),
  routingActionType: v.nullable(v.string()),
  routingAuthMode: v.nullable(v.string()),
  routingPreserveAuthorization: v.boolean(),
  routingTargetType: v.nullable(v.string()),
  routingTargetBaseUrl: v.nullable(v.string()),
  routingTargetCredentialId: v.nullable(v.string()),
  routingRequestedModel: v.nullable(v.string()),
  routingRoutedModel: v.nullable(v.string()),
  routingRejectReason: v.nullable(v.string()),
  credentialInjectionJson: v.nullable(v.string()),
})

export type ApiRequestDetail = v.InferOutput<typeof ApiRequestDetailSchema>

export const RequestsListResponseSchema = v.object({
  requests: v.array(ApiRequestSchema),
  nextCursor: v.nullable(v.string()),
  mcpHiddenCount: v.optional(v.number()),
})

export const RequestCountResponseSchema = v.object({ count: v.pipe(v.number(), v.integer(), v.minValue(0)) })

export const RequestFilterOptionsSchema = v.object({
  models: v.array(v.string()),
  keys: v.array(v.string()),
  hosts: v.array(v.string()),
  /** Names of built-in keys (e.g. the Playground key), shown as buckets rather than real keys. */
  systemKeys: v.optional(v.array(v.string()), []),
})

const CountsSchema = v.record(v.string(), v.number())

/** Requests per filter option value in the current time range. */
export const RequestFilterCountsSchema = v.object({
  models: CountsSchema,
  keys: CountsSchema,
  hosts: CountsSchema,
  routing: CountsSchema,
})

export type RequestFilterCounts = v.InferOutput<typeof RequestFilterCountsSchema>

export const RequestPayloadsSchema = v.pick(ApiRequestDetailSchema, [
  'requestHeaders',
  'requestBody',
  'responseHeaders',
  'responseBody',
])

export const RequestMetadataResponseSchema = v.object({
  request: v.omit(ApiRequestDetailSchema, ['requestHeaders', 'requestBody', 'responseHeaders', 'responseBody']),
  prevId: v.nullable(v.string()),
  nextId: v.nullable(v.string()),
})

export type ApiRequestMetadata = v.InferOutput<typeof RequestMetadataResponseSchema>['request']
export type RequestPayloads = v.InferOutput<typeof RequestPayloadsSchema>

export const ApiRequestStatsSchema = v.object({
  reqPerSec: v.number(),
  tokPerSec: v.number(),
  p50Latency: v.number(),
  errorRate: v.number(),
  sparklines: v.object({
    reqs: v.array(v.number()),
    toks: v.array(v.number()),
    latency: v.array(v.number()),
    errors: v.array(v.number()),
  }),
})

export type ApiRequestStats = v.InferOutput<typeof ApiRequestStatsSchema>

export const ApiHistogramBucketSchema = v.object({
  timestamp: v.number(),
  total: v.number(),
  errors: v.number(),
})

export type ApiHistogramBucket = v.InferOutput<typeof ApiHistogramBucketSchema>

export const HistogramResponseSchema = v.object({
  buckets: v.array(ApiHistogramBucketSchema),
  bucketMs: v.optional(v.number()),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  earliestRetainedAt: v.optional(v.nullable(v.number())),
})

export const RequestSessionSchema = v.object({
  sessionId: v.nullable(v.string()),
  requests: v.array(
    v.object({
      ...ApiRequestSchema.entries,
      clientUserAgent: v.optional(v.nullable(v.string())),
      payloads: v.pick(RequestPayloadsSchema, ['requestBody', 'responseBody']),
    }),
  ),
  nextCursor: v.nullable(v.string()),
  olderContext: v.optional(
    v.nullable(
      v.object({
        id: v.string(),
        statusCode: v.number(),
        model: v.nullable(v.string()),
        streamed: v.boolean(),
        promptTokens: v.optional(v.nullable(v.number())),
        endpoint: v.string(),
        cacheReadTokens: v.optional(v.nullable(v.number())),
        cacheCreationTokens: v.optional(v.nullable(v.number())),
        payloads: v.pick(RequestPayloadsSchema, ['requestBody', 'responseBody']),
      }),
    ),
  ),
})
