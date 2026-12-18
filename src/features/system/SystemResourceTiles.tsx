import { formatGpuPower, summarizeGpus } from '../../lib/gpu-summary'
import type { ApiSystemStatus, ApiSystemTelemetry } from '../../lib/schemas/system'
import type { SystemThresholds, ThresholdMetric } from '../../lib/schemas/system-thresholds'
import { SystemResourceTile } from './SystemResourceTile'
import {
  breachTone,
  formatClock,
  formatGiB,
  formatPercent,
  lastValue,
  mibToBytes,
  peak,
  type SystemReadings,
} from './systemMetrics'

function formatMiBAsGiB(value: number): string {
  return `${formatGiB(mibToBytes(value))} GiB`
}

function gpuMemoryKind(gpu: ApiSystemStatus['gpu']): string | undefined {
  if (!gpu.available) return undefined
  if (gpu.gpuCount > 1) return 'combined'
  if (gpu.driver === 'apple') return 'unified'
  // llama-swap reports either dedicated or shared memory on AMD.
  if (gpu.driver === 'amd') return gpu.source === 'local' ? 'GTT' : undefined
  return 'VRAM'
}

export function SystemResourceTiles({
  status,
  telemetry,
  thresholds,
  breached,
  readings,
  residentModels,
  fromMs,
  toMs,
}: {
  status: ApiSystemStatus
  telemetry: ApiSystemTelemetry
  thresholds: SystemThresholds | undefined
  breached: Set<ThresholdMetric>
  readings: SystemReadings
  residentModels: number
  fromMs: number
  toMs: number
}) {
  const { series, latest } = telemetry
  const gpu = summarizeGpus(status.gpu.gpus)
  const cpu = series.cpu.at(-1) ?? null
  const gpuUtil = gpu?.utilizationPercent ?? null
  const gpuPeak = peak(series, 'gpuUtil')
  const gpuMemPercent = gpu?.memoryPercent ?? null
  const ramPercent = readings.ramPercent
  const shared = { t: series.t, fromMs, toMs }

  const gpuMeta = [
    gpu?.temperatureC != null ? `${gpu.temperatureC}°C` : null,
    gpu && (gpu.powerW != null || gpu.powerMaxW != null) ? formatGpuPower(gpu) : null,
    gpuPeak ? `peak ${Math.round(gpuPeak.value)}% @ ${formatClock(gpuPeak.t).slice(0, 5)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 px-6 py-5 md:grid-cols-2 xl:grid-cols-4 max-md:px-4">
      <SystemResourceTile
        {...shared}
        label="cpu"
        aside={latest?.cpuPerCore.length ? `${latest.cpuPerCore.length} logical` : undefined}
        value={cpu == null ? '—' : Math.round(cpu)}
        unit="%"
        meta={latest?.loadAvg ? `load ${latest.loadAvg.map((value) => value.toFixed(2)).join(' · ')}` : null}
        percent={cpu}
        thresholdPercent={thresholds?.cpuPercent}
        tone={breachTone('cpuPercent', breached)}
        values={series.cpu}
        domain={[0, 100]}
        formatValue={formatPercent}
      />
      <SystemResourceTile
        {...shared}
        label="gpu"
        aside={
          gpu
            ? [gpu.name, gpu.cores != null ? `${gpu.cores} CU` : null].filter(Boolean).join(' · ')
            : status.gpu.paused
              ? 'paused'
              : 'offline'
        }
        value={gpuUtil == null ? '—' : Math.round(gpuUtil)}
        unit="%"
        meta={gpuMeta}
        percent={gpuUtil}
        // The GPU tile's state is thermal: utilization near 100% is the point of the hardware.
        tone={gpu ? breachTone('gpuTempC', breached) : 'idle'}
        values={series.gpuUtil}
        domain={[0, 100]}
        formatValue={formatPercent}
      />
      <SystemResourceTile
        {...shared}
        label="gpu memory"
        aside={gpuMemoryKind(status.gpu)}
        value={gpu?.memoryUsedMiB == null ? '—' : formatGiB(mibToBytes(gpu.memoryUsedMiB))}
        unit={gpu?.memoryTotalMiB == null ? undefined : `/ ${formatGiB(mibToBytes(gpu.memoryTotalMiB))} GiB`}
        meta={
          gpuMemPercent == null || gpu?.memoryTotalMiB == null || gpu.memoryUsedMiB == null
            ? null
            : `${Math.round(gpuMemPercent)}% · ${residentModels} ${residentModels === 1 ? 'model' : 'models'} resident · ${formatGiB(mibToBytes(gpu.memoryTotalMiB - gpu.memoryUsedMiB))} GiB free`
        }
        percent={gpuMemPercent}
        thresholdPercent={status.gpu.gpuCount > 1 ? null : thresholds?.gpuMemPercent}
        tone={gpu ? breachTone('gpuMemPercent', breached) : 'idle'}
        values={series.gpuMemUsedMiB}
        domain={[0, gpu?.memoryTotalMiB ?? lastValue(series.gpuMemTotalMiB) ?? 1]}
        formatValue={formatMiBAsGiB}
      />
      <SystemResourceTile
        {...shared}
        label="system ram"
        aside={latest ? `${formatGiB(latest.memTotalBytes)} GiB` : undefined}
        value={latest ? formatGiB(latest.memUsedBytes) : '—'}
        unit={latest ? `/ ${formatGiB(latest.memTotalBytes)} GiB` : undefined}
        meta={
          latest
            ? [
                ramPercent == null ? null : `${Math.round(ramPercent)}%`,
                latest.pageCacheBytes == null ? null : `cache ${formatGiB(latest.pageCacheBytes)} GiB`,
                latest.swapUsedBytes == null ? null : `swap ${formatGiB(latest.swapUsedBytes)} GiB`,
              ]
                .filter(Boolean)
                .join(' · ')
            : null
        }
        percent={ramPercent}
        thresholdPercent={thresholds?.ramPercent}
        tone={latest ? breachTone('ramPercent', breached) : 'idle'}
        values={series.memUsedMiB}
        domain={[0, lastValue(series.memTotalMiB) ?? 1]}
        formatValue={formatMiBAsGiB}
      />
    </div>
  )
}
