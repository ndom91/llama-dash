import * as v from 'valibot'

// Peers and custom metadata can contain unrelated reasoning fields. Ignore
// incompatible shapes without losing the rest of the model catalog.
const EffortsSchema = v.pipe(
  v.array(v.pipe(v.string(), v.trim(), v.nonEmpty())),
  v.nonEmpty(),
  v.transform((values) => [...new Set(values)]),
)

export const OpenAiModelSchema = v.object({
  id: v.string(),
  object: v.literal('model'),
  created: v.number(),
  owned_by: v.string(),
  name: v.optional(v.string()),
  description: v.optional(v.string()),
  architecture: v.optional(
    v.object({
      input_modalities: v.optional(v.array(v.string())),
      output_modalities: v.optional(v.array(v.string())),
      modality: v.optional(v.string()),
    }),
  ),
  capabilities: v.optional(v.record(v.string(), v.unknown())),
  supported_parameters: v.optional(v.array(v.string())),
  reasoning: v.fallback(v.optional(v.object({ supported_efforts: EffortsSchema })), undefined),
  context_length: v.optional(v.number()),
  contextLength: v.optional(v.number()),
  n_ctx: v.optional(v.number()),
  status: v.optional(
    v.object({
      value: v.string(),
    }),
  ),
  meta: v.optional(
    v.object({
      context_length: v.optional(v.number()),
      contextLength: v.optional(v.number()),
      n_ctx: v.optional(v.number()),
      llamaswap: v.optional(
        v.object({
          type: v.optional(v.string()),
          peerID: v.optional(v.string()),
          reasoning: v.fallback(
            v.optional(v.object({ supported: v.literal(true), efforts: EffortsSchema })),
            undefined,
          ),
          strategy: v.optional(v.string()),
          targets: v.optional(v.array(v.string())),
          spillover: v.optional(v.number()),
          context_length: v.optional(v.number()),
          contextLength: v.optional(v.number()),
          n_ctx: v.optional(v.number()),
        }),
      ),
    }),
  ),
})

export type OpenAiModel = v.InferOutput<typeof OpenAiModelSchema>

export const RunningModelSchema = v.object({
  model: v.string(),
  name: v.string(),
  description: v.string(),
  state: v.string(),
  proxy: v.string(),
  ttl: v.number(),
  cmd: v.string(),
})

export type RunningModel = v.InferOutput<typeof RunningModelSchema>

export const ModelsListResponseSchema = v.object({
  data: v.array(OpenAiModelSchema),
  object: v.literal('list'),
})

export const RunningResponseSchema = v.object({
  running: v.array(RunningModelSchema),
})

export const VersionResponseSchema = v.object({
  version: v.string(),
  commit: v.string(),
  build_date: v.string(),
})

const PerformanceSysStatSchema = v.object({
  timestamp: v.string(),
  cpu_util_per_core: v.array(v.number()),
  mem_total_mb: v.number(),
  mem_used_mb: v.number(),
  mem_free_mb: v.number(),
  swap_total_mb: v.number(),
  swap_used_mb: v.number(),
  load_avg_1: v.number(),
  load_avg_5: v.number(),
  load_avg_15: v.number(),
})

const LegacyGpuSchema = v.object({
  timestamp: v.string(),
  id: v.number(),
  name: v.string(),
  temp_c: v.number(),
  gpu_util_pct: v.number(),
  mem_used_mb: v.number(),
  mem_total_mb: v.number(),
  power_draw_w: v.number(),
})

const SeriesSchema = v.pipe(
  v.object({
    device: v.string(),
    metric: v.string(),
    source: v.string(),
    unit: v.string(),
    t: v.array(v.number()),
    v: v.array(v.number()),
  }),
  v.check((line) => line.t.length === line.v.length),
)

export const PerformanceResponseSchema = v.union([
  v.object({
    enabled: v.boolean(),
    now: v.number(),
    devices: v.array(v.object({ id: v.string(), kind: v.string(), index: v.number(), name: v.string() })),
    series: v.array(SeriesSchema),
    waitingForModel: v.optional(v.array(v.string()), []),
  }),
  v.object({
    enabled: v.boolean(),
    sys_stats: v.nullable(v.array(PerformanceSysStatSchema)),
    gpu_stats: v.optional(v.nullable(v.array(LegacyGpuSchema))),
  }),
])
export type PerformanceResponse = v.InferOutput<typeof PerformanceResponseSchema>

// Subset of llama-server's /props. reasoning_effort_levels arrived in b12017.
/** llama-server's own `/v1/models`. `meta` describes the loaded GGUF; peers and older builds may omit it. */
export const LlamaServerModelsSchema = v.object({
  data: v.array(
    v.object({
      meta: v.optional(
        v.nullable(
          v.object({
            size: v.optional(v.number()),
            n_params: v.optional(v.number()),
            ftype: v.optional(v.string()),
          }),
        ),
      ),
    }),
  ),
})

export const LlamaServerPropsSchema = v.object({
  chat_template_caps: v.optional(
    v.object({
      reasoning_effort_levels: v.optional(v.array(v.string())),
    }),
  ),
})
