import * as v from 'valibot'

const DriverSchema = v.picklist(['nvidia', 'amd', 'apple', 'intel'])

export const GpuInfoSchema = v.object({
  index: v.number(),
  // Indices can overlap across GPU monitors. The backend ID is unique.
  id: v.optional(v.string()),
  driver: v.optional(DriverSchema),
  name: v.string(),
  memoryUsedMiB: v.nullable(v.number()),
  memoryTotalMiB: v.nullable(v.number()),
  memoryPercent: v.nullable(v.number()),
  utilizationPercent: v.nullable(v.number()),
  temperatureC: v.nullable(v.number()),
  powerW: v.nullable(v.number()),
  powerMaxW: v.nullable(v.number()),
  cores: v.nullable(v.number()),
})

export type GpuInfo = v.InferOutput<typeof GpuInfoSchema>

export const GpuSnapshotSchema = v.object({
  available: v.boolean(),
  cpuUtilizationPercent: v.nullable(v.number()),
  driver: v.nullable(DriverSchema),
  source: v.optional(v.picklist(['backend', 'local'])),
  paused: v.optional(v.boolean()),
  gpus: v.array(GpuInfoSchema),
  polledAt: v.number(),
})

export type GpuSnapshot = v.InferOutput<typeof GpuSnapshotSchema>

export type { GpuInfo as ApiGpuInfo, GpuSnapshot as ApiGpuSnapshot }
