import * as v from 'valibot'

export const InferenceEfficiencySchema = v.object({
  cache: v.optional(v.object({ fresh: v.number(), reused: v.number() })),
  draft: v.optional(v.object({ proposed: v.number(), accepted: v.number() })),
})

export type InferenceEfficiency = v.InferOutput<typeof InferenceEfficiencySchema>
