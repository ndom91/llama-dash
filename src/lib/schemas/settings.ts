import * as v from 'valibot'

export type { AttributionSettings, UpdateAttributionSettingsBody } from './attribution'
export { AttributionSettingsSchema, UpdateAttributionSettingsBodySchema } from './attribution'

export const RequestLimitsSchema = v.object({
  maxMessages: v.nullable(v.number()),
  maxEstimatedTokens: v.nullable(v.number()),
})

export type RequestLimits = v.InferOutput<typeof RequestLimitsSchema>

export const PrivacySettingsSchema = v.object({
  captureRequestBodies: v.boolean(),
  captureResponseBodies: v.boolean(),
  maxStoredBodyBytes: v.nullable(v.number()),
  mcpRelayPersistSuccessBodies: v.boolean(),
  requestLogRetentionDays: v.number(),
  mcpRelaySuccessRetentionDays: v.number(),
  mcpRelayErrorRetentionDays: v.number(),
  fullBodyRetentionDays: v.number(),
  previewKiB: v.number(),
  bodyRetentionDays: v.number(),
  payloadBudgetGiB: v.number(),
})

export type PrivacySettings = v.InferOutput<typeof PrivacySettingsSchema>

export const UpdateRequestLimitsBodySchema = v.object({
  maxMessages: v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)))),
  maxEstimatedTokens: v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)))),
})

export type UpdateRequestLimitsBody = v.InferOutput<typeof UpdateRequestLimitsBodySchema>

export const UpdatePrivacySettingsBodySchema = v.object({
  captureRequestBodies: v.optional(v.boolean()),
  captureResponseBodies: v.optional(v.boolean()),
  maxStoredBodyBytes: v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1024 * 1024)))),
  mcpRelayPersistSuccessBodies: v.optional(v.boolean()),
  requestLogRetentionDays: v.optional(v.pipe(v.number(), v.integer(), v.minValue(2), v.maxValue(3650))),
  mcpRelaySuccessRetentionDays: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650))),
  mcpRelayErrorRetentionDays: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650))),
  payloadBudgetGiB: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650))),
  fullBodyRetentionDays: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650))),
  previewKiB: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1024))),
  bodyRetentionDays: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650))),
})

export type UpdatePrivacySettingsBody = v.InferOutput<typeof UpdatePrivacySettingsBodySchema>
