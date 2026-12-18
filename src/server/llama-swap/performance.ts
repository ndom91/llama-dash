import type { GpuInfo } from '../../lib/schemas/gpu.ts'
import type { HostPerformance, HostPerformanceSample } from '../inference/backend.ts'
import type { PerformanceResponse } from './schemas.ts'

const MIB = 1024 ** 2
const MAX_GPU_AGE_MS = 30_000
type SeriesResponse = Extract<PerformanceResponse, { series: unknown }>

function driverOf(name: string, source: string): GpuInfo['driver'] {
  if (source === 'nvidia-smi' || /nvidia|geforce|quadro/i.test(name)) return 'nvidia'
  if (source === 'rocm-smi' || source === 'lactd' || /amd|radeon/i.test(name)) return 'amd'
  if (source === 'ioreg' || source === 'mactop' || /apple/i.test(name)) return 'apple'
  if (source === 'xpu-smi' || /intel/i.test(name)) return 'intel'
}

function gpuInfo(id: string, index: number, name: string, source: string, metrics: Map<string, number>): GpuInfo {
  const used = metrics.get('gpu.mem.used')
  const total = metrics.get('gpu.mem.total')
  return {
    id,
    index,
    name,
    driver: driverOf(name, source),
    memoryUsedMiB: used == null ? null : used / MIB,
    memoryTotalMiB: total == null ? null : total / MIB,
    memoryPercent: used != null && total ? Math.round((100 * used) / total) : null,
    utilizationPercent: metrics.get('gpu.util') ?? null,
    temperatureC: metrics.get('gpu.temp') ?? null,
    powerW: metrics.get('gpu.power') ?? null,
    powerMaxW: metrics.get('gpu.power.limit') ?? null,
    cores: null,
  }
}

// sysmon timestamps all readings in one collection together. CPU utilization
// starts on its second collection. Swap and load are platform-dependent.
function readHost({ devices, series }: SeriesResponse): HostPerformanceSample[] {
  const cpuDevices = devices.filter((d) => d.kind === 'cpu').sort((a, b) => a.index - b.index)
  const cores = new Map(cpuDevices.map((d, i) => [d.id, i]))
  const rows = new Map<number, { metrics: Map<string, number>; cpu: number[] }>()
  for (const line of series) {
    const core = cores.get(line.device)
    if (line.device !== 'system' && (core == null || line.metric !== 'cpu.util')) continue
    for (const [i, t] of line.t.entries()) {
      let row = rows.get(t)
      if (!row) {
        row = { metrics: new Map(), cpu: [] }
        rows.set(t, row)
      }
      if (core != null) row.cpu[core] = line.v[i]
      else row.metrics.set(line.metric, line.v[i])
    }
  }
  const samples: HostPerformanceSample[] = []
  for (const [timestamp, { metrics, cpu }] of rows) {
    const memTotalBytes = metrics.get('mem.total')
    const memUsedBytes = metrics.get('mem.used')
    if (memTotalBytes == null || memUsedBytes == null) continue
    const one = metrics.get('load.1m')
    const five = metrics.get('load.5m')
    const fifteen = metrics.get('load.15m')
    samples.push({
      timestamp,
      memTotalBytes,
      memUsedBytes,
      cpuPerCore: cpu.filter(Number.isFinite),
      swapTotalBytes: metrics.get('swap.total') ?? null,
      swapUsedBytes: metrics.get('swap.used') ?? null,
      loadAvg: one != null && five != null && fifteen != null ? [one, five, fifteen] : null,
    })
  }
  return samples.sort((a, b) => a.timestamp - b.timestamp)
}

function readGpus({ devices, series, now, waitingForModel }: SeriesResponse): GpuInfo[] {
  const gpus: GpuInfo[] = []
  for (const device of devices) {
    if (device.kind !== 'gpu') continue
    const metrics = new Map<string, number>()
    let source = ''
    for (const line of series) {
      if (line.device !== device.id || waitingForModel.includes(line.source)) continue
      const t = line.t.at(-1)
      if (t == null || t < now - MAX_GPU_AGE_MS) continue
      metrics.set(line.metric, line.v[line.v.length - 1])
      if (!source || driverOf(device.name, line.source)) source = line.source
    }
    if (metrics.size) gpus.push(gpuInfo(device.id, device.index, device.name, source, metrics))
  }
  return gpus
}

export function mapPerformance(response: PerformanceResponse): HostPerformance {
  if (!response.enabled) return { now: Date.now(), samples: [], gpus: [], gpuPaused: false }
  if ('series' in response) {
    const gpus = readGpus(response)
    return {
      now: response.now,
      samples: readHost(response),
      gpus,
      gpuPaused: !gpus.length && response.waitingForModel.some((name) => name !== 'sysmon'),
    }
  }

  const now = Date.now()
  const samples = (response.sys_stats ?? [])
    .map(
      (stat): HostPerformanceSample => ({
        timestamp: Date.parse(stat.timestamp),
        cpuPerCore: stat.cpu_util_per_core,
        memTotalBytes: stat.mem_total_mb * MIB,
        memUsedBytes: stat.mem_used_mb * MIB,
        swapTotalBytes: stat.swap_total_mb * MIB,
        swapUsedBytes: stat.swap_used_mb * MIB,
        loadAvg: [stat.load_avg_1, stat.load_avg_5, stat.load_avg_15],
      }),
    )
    .filter((sample) => Number.isFinite(sample.timestamp))
  const latest = new Map<number, GpuInfo>()
  for (const stat of response.gpu_stats ?? []) {
    const timestamp = Date.parse(stat.timestamp)
    if (!Number.isFinite(timestamp) || timestamp < now - MAX_GPU_AGE_MS) continue
    const metrics = new Map([['gpu.util', stat.gpu_util_pct]])
    if (stat.mem_total_mb > 0) {
      metrics.set('gpu.mem.used', stat.mem_used_mb * MIB)
      metrics.set('gpu.mem.total', stat.mem_total_mb * MIB)
    }
    // Older monitors use zero for absent power and temperature sensors.
    if (stat.power_draw_w > 0) metrics.set('gpu.power', stat.power_draw_w)
    if (stat.temp_c > 0) metrics.set('gpu.temp', stat.temp_c)
    latest.set(stat.id, gpuInfo(String(stat.id), stat.id, stat.name, '', metrics))
  }
  return { now, samples, gpus: [...latest.values()], gpuPaused: false }
}
