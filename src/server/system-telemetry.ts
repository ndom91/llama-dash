import { readFile } from 'node:fs/promises'
import { availableParallelism, freemem, totalmem } from 'node:os'
import type { SystemTelemetryLatest } from '../lib/schemas/system.ts'
import { CPU_THRESHOLD_WINDOW_MS, percentOf } from '../lib/schemas/system-thresholds.ts'
import { publishAdminEvent } from './admin/events.ts'
import { peakMemoryPercent, summarizeGpus } from '../lib/gpu-summary.ts'
import { refreshGpuSnapshot } from './gpu-poller.ts'
import { type HostPerformance, type HostPerformanceSample, inferenceBackend } from './inference/backend.ts'
import { config } from './config.ts'
import { getRequestLogQueueStats } from './proxy/log.ts'
import { evaluateQueueDrops, evaluateThresholdEvents, recordSystemEvent } from './system-events.ts'
import { TelemetryRing, type TelemetryValues } from './telemetry-ring.ts'

export const TELEMETRY_INTERVAL_MS = 10_000
// 24 h of 10 s slots: ~8.6k slots × 10 Float32 columns, well under 1 MB.
const RING_CAPACITY = (24 * 60 * 60 * 1000) / TELEMETRY_INTERVAL_MS
const MIB = 1024 * 1024

const ring = new TelemetryRing(RING_CAPACITY)
let latest: SystemTelemetryLatest | null = null
let afterMs: number | undefined
let memoryDevices = ''
let memoryDevicesSince = 0
let lastProcessCpu = process.cpuUsage()
let lastProcessCpuAt = performance.now()
let started = false
let ticking = false

export function getTelemetryRing() {
  return ring
}

/** Avoid comparing memory across idle gaps, device changes or fallback hosts. */
export function gpuMemoryAt(atMs: number) {
  if (!memoryDevices || atMs < memoryDevicesSince) return null
  return ring.valueAtOrBefore('gpuMemUsedMiB', atMs)
}

export function getLatestTelemetry() {
  return latest
}

export function startSystemTelemetry(commit: string) {
  if (started) return
  started = true
  recordSystemEvent({ kind: 'startup', tone: 'ok', message: `llama-dash started · ${commit.slice(0, 7)}` })
  void tickSafely()
  setInterval(() => void tickSafely(), TELEMETRY_INTERVAL_MS)
}

async function tickSafely() {
  if (ticking) return
  ticking = true
  try {
    await tick()
  } catch (err) {
    console.warn('Failed to collect system telemetry', err)
  } finally {
    ticking = false
  }
}

/** Seed CPU/RAM history from llama-swap's own 1 h buffer so charts are not empty after a restart. */
function backfill(samples: HostPerformanceSample[]) {
  if (!samples.length) return
  let bucketStart = Math.floor(samples[0].timestamp / TELEMETRY_INTERVAL_MS) * TELEMETRY_INTERVAL_MS
  let bucket: Array<HostPerformanceSample> = []
  for (const sample of samples) {
    if (sample.timestamp >= bucketStart + TELEMETRY_INTERVAL_MS) {
      if (bucket.length > 0) ring.push(bucketStart + TELEMETRY_INTERVAL_MS, hostValues(bucket))
      bucket = []
      bucketStart = Math.floor(sample.timestamp / TELEMETRY_INTERVAL_MS) * TELEMETRY_INTERVAL_MS
    }
    bucket.push(sample)
  }
  if (bucket.length > 0) ring.push(bucketStart + TELEMETRY_INTERVAL_MS, hostValues(bucket))
}

async function fetchPerformance(): Promise<HostPerformance | null> {
  if (!inferenceBackend.hostPerformance) return null
  try {
    const result = await inferenceBackend.hostPerformance(afterMs)
    // Keep an overlap for monitors that sample at different times. Never
    // advance a GPU cursor using a CPU collection timestamp, or vice versa.
    afterMs = result.now - 2 * TELEMETRY_INTERVAL_MS
    return result
  } catch {
    return null
  }
}

function mean(values: Array<number>): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length
}

function hostValues(samples: Array<HostPerformanceSample>): TelemetryValues {
  return {
    cpu: mean(samples.map((sample) => mean(sample.cpuPerCore)).filter((value) => value != null)),
    memUsedMiB: mean(samples.map((sample) => sample.memUsedBytes / MIB)),
    memTotalMiB: samples.at(-1)!.memTotalBytes / MIB,
    swapUsedMiB: mean(samples.flatMap((sample) => (sample.swapUsedBytes == null ? [] : [sample.swapUsedBytes / MIB]))),
    load1: samples.at(-1)!.loadAvg?.[0],
  }
}

async function tick() {
  const first = latest == null
  const performance = await fetchPerformance()
  const now = Date.now()
  const backendNow = performance?.now ?? now
  const samples = performance?.samples ?? []
  if (first) {
    const cutoff = Math.floor(now / TELEMETRY_INTERVAL_MS) * TELEMETRY_INTERVAL_MS
    const clockOffset = now - backendNow
    backfill(samples.map((s) => ({ ...s, timestamp: s.timestamp + clockOffset })).filter((s) => s.timestamp < cutoff))
  }
  const recent = samples.filter((sample) => sample.timestamp > backendNow - 2 * TELEMETRY_INTERVAL_MS)
  const host = recent.at(-1)
  const current = recent.filter((sample) => sample.timestamp > backendNow - TELEMETRY_INTERVAL_MS)
  const hostStats = host ? hostValues(current.length ? current : [host]) : null
  const gpu = await refreshGpuSnapshot(performance, hostStats?.cpu ?? null)
  const card = summarizeGpus(gpu.gpus)
  const devices = card?.memoryUsedMiB == null ? '' : JSON.stringify([gpu.source, gpu.gpus.map((g) => g.id ?? g.name)])
  if (devices !== memoryDevices) {
    memoryDevices = devices
    memoryDevicesSince = now
  }

  const values: TelemetryValues = {
    gpuUtil: card?.utilizationPercent,
    gpuTemp: card?.temperatureC,
    gpuPower: card?.powerW,
    gpuMemUsedMiB: card?.memoryUsedMiB,
    gpuMemTotalMiB: card?.memoryTotalMiB,
    ...(hostStats ?? localHostValues(gpu.cpuUtilizationPercent)),
  }
  ring.push(now, values)

  latest = {
    timestamp: now,
    source: host ? 'backend' : 'local',
    cpuPerCore: host?.cpuPerCore.map((value) => Math.round(value * 10) / 10) ?? [],
    loadAvg: host?.loadAvg ?? null,
    memTotalBytes: host?.memTotalBytes ?? (values.memTotalMiB ?? 0) * MIB,
    memUsedBytes: host?.memUsedBytes ?? (values.memUsedMiB ?? 0) * MIB,
    swapTotalBytes: host?.swapTotalBytes ?? null,
    swapUsedBytes: host?.swapUsedBytes ?? null,
    pageCacheBytes: !host || sharesHost ? await readPageCacheBytes() : null,
    process: sampleProcess(),
  }
  evaluateEvents(now, values, peakMemoryPercent(gpu.gpus))
  publishAdminEvent('system.telemetry', { latest, point: { t: now, ...values } })
}

function evaluateEvents(now: number, values: TelemetryValues, gpuMemPercent: number | null) {
  evaluateThresholdEvents({
    gpuTempC: values.gpuTemp,
    gpuMemPercent,
    ramPercent: percentOf(values.memUsedMiB, values.memTotalMiB),
    cpuPercent: ring.read(now - CPU_THRESHOLD_WINDOW_MS, 1).cpu[0] ?? null,
  })
  evaluateQueueDrops(getRequestLogQueueStats().dropped)
}

/** Fallback when the backend has no performance API: this machine's own counters. */
function localHostValues(cpuUtilizationPercent: number | null): TelemetryValues {
  return {
    cpu: cpuUtilizationPercent,
    memUsedMiB: (totalmem() - freemem()) / MIB,
    memTotalMiB: totalmem() / MIB,
  }
}

// Page cache is only visible from procfs on this machine, so it is accurate only when
// llama-dash shares a host with the inference backend (the bundled compose setup).
const sharesHost = ['localhost', '127.0.0.1', '[::1]', 'llama-swap'].includes(new URL(config.inferenceBaseUrl).hostname)
async function readPageCacheBytes(): Promise<number | null> {
  try {
    const meminfo = await readFile('/proc/meminfo', 'utf8')
    const kib = (label: string) => Number(meminfo.match(new RegExp(`^${label}:\\s+(\\d+) kB`, 'm'))?.[1] ?? 0)
    return (kib('Cached') + kib('Buffers')) * 1024
  } catch {
    return null
  }
}

function sampleProcess(): SystemTelemetryLatest['process'] {
  const cpu = process.cpuUsage()
  const nowMs = performance.now()
  const elapsedMicros = (nowMs - lastProcessCpuAt) * 1000
  const usedMicros = cpu.user - lastProcessCpu.user + (cpu.system - lastProcessCpu.system)
  lastProcessCpu = cpu
  lastProcessCpuAt = nowMs
  const cpuPercent = elapsedMicros > 0 ? (usedMicros / elapsedMicros / availableParallelism()) * 100 : 0
  return { cpuPercent: Math.round(cpuPercent * 10) / 10, rssBytes: process.memoryUsage.rss() }
}
