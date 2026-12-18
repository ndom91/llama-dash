import type { GpuInfo } from './schemas/gpu.ts'
import { percentOf } from './schemas/system-thresholds.ts'

// Missing sensors must not look like zero draw or spare capacity.
function sum(values: Array<number | null>): number | null {
  if (values.some((value) => value == null)) return null
  return values.reduce<number>((total, value) => total + (value ?? 0), 0)
}

function maximum(values: Array<number | null>): number | null {
  const known = values.filter((value) => value != null)
  return known.length ? Math.max(...known) : null
}

export function peakMemoryPercent(gpus: GpuInfo[]) {
  return maximum(gpus.map((gpu) => percentOf(gpu.memoryUsedMiB, gpu.memoryTotalMiB)))
}

export function summarizeGpus(gpus: GpuInfo[]): GpuInfo | null {
  if (gpus.length <= 1) return gpus[0] ?? null
  const memoryUsedMiB = sum(gpus.map((gpu) => gpu.memoryUsedMiB))
  const memoryTotalMiB = sum(gpus.map((gpu) => gpu.memoryTotalMiB))
  const utilization = gpus.map((gpu) => gpu.utilizationPercent).filter((value) => value != null)
  return {
    name: `${gpus.length} GPUs`,
    index: 0,
    cores: null,
    memoryUsedMiB,
    memoryTotalMiB,
    memoryPercent: percentOf(memoryUsedMiB, memoryTotalMiB),
    utilizationPercent: utilization.length
      ? Math.round(utilization.reduce((a, b) => a + b, 0) / utilization.length)
      : null,
    temperatureC: maximum(gpus.map((gpu) => gpu.temperatureC)),
    powerW: sum(gpus.map((gpu) => gpu.powerW)),
    powerMaxW: sum(gpus.map((gpu) => gpu.powerMaxW)),
  }
}

export function formatGpuPower(gpu: GpuInfo): string {
  const draw = gpu.powerW == null ? '—' : Math.round(gpu.powerW)
  return gpu.powerMaxW == null ? `${draw} W` : `${draw} / ${Math.round(gpu.powerMaxW)} W`
}
