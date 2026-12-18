import { execFile } from 'node:child_process'
import { platform } from 'node:os'
import type { GpuInfo, GpuSnapshot } from '../lib/schemas/gpu'

import { publishAdminEvent } from './admin/events.ts'
import type { HostPerformance } from './inference/backend.ts'
import { pollCpuUtilizationPercent } from './cpu-poller.ts'

const EXEC_TIMEOUT_MS = 5_000

type Driver = 'nvidia' | 'amd-top' | 'amd' | 'apple'
type SchemaDriver = 'nvidia' | 'amd' | 'apple'

let cached: GpuSnapshot = { available: false, cpuUtilizationPercent: null, driver: null, gpus: [], polledAt: 0 }
let lastPublishedFingerprint = ''
let detectedDriver: Driver | null | undefined

const schemaDriver = (d: Driver): SchemaDriver => (d === 'amd-top' ? 'amd' : d)

function run(bin: string, args: Array<string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: EXEC_TIMEOUT_MS }, (err, stdout) => {
      if (err) reject(err)
      else resolve(stdout)
    })
  })
}

function sensor(raw: string): number | null {
  return raw && Number.isFinite(Number(raw)) ? Number(raw) : null
}

function parseNvidia(csv: string): Array<GpuInfo> {
  const gpus: Array<GpuInfo> = []
  for (const raw of csv.trim().split('\n')) {
    const parts = raw.split(',').map((s) => s.trim())
    if (parts.length < 7) continue
    const [name, memUsed, memTotal, util, temp, power, powerMax] = parts
    const memoryUsedMiB = sensor(memUsed)
    const memoryTotalMiB = sensor(memTotal)
    gpus.push({
      index: gpus.length,
      name,
      memoryUsedMiB,
      memoryTotalMiB,
      memoryPercent:
        memoryUsedMiB != null && memoryTotalMiB != null && memoryTotalMiB > 0
          ? Math.round((memoryUsedMiB / memoryTotalMiB) * 100)
          : null,
      utilizationPercent: sensor(util),
      temperatureC: sensor(temp),
      powerW: sensor(power),
      powerMaxW: sensor(powerMax),
      cores: null,
    })
  }
  return gpus
}

function parseRocmSmi(output: string): Array<GpuInfo> {
  const lines = output.trim().split('\n')
  if (lines.length < 2) return []
  const headers = lines[0].split(',').map((h) => h.trim())
  const gpus: Array<GpuInfo> = []

  const colIdx = (...needles: Array<string>): number => {
    for (const needle of needles) {
      const idx = headers.findIndex((h) => h.toLowerCase().includes(needle.toLowerCase()))
      if (idx >= 0) return idx
    }
    return -1
  }

  const iName = colIdx('Card Series')
  const iGfx = colIdx('GFX Version')
  const iGttTotal = colIdx('GTT Total Memory')
  const iGttUsed = colIdx('GTT Total Used Memory')
  const iVramTotal = colIdx('VRAM Total Memory')
  const iVramUsed = colIdx('VRAM Total Used Memory')
  const iGpuUse = colIdx('GPU use (%)')
  const iTemp = colIdx('Temperature (Sensor edge)', 'Temperature (Sensor junction)')
  const isBytes = headers.some((h) => h.includes('(B)') && (h.includes('VRAM') || h.includes('Memory')))

  const hasGtt = iGttTotal >= 0 && iGttUsed >= 0

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',').map((s) => s.trim())
    const baseName = iName >= 0 ? parts[iName] : 'AMD GPU'
    const gfxVer = iGfx >= 0 ? parts[iGfx] : null
    const name = gfxVer ? `${baseName} (${gfxVer})` : baseName

    const iUsed = hasGtt ? iGttUsed : iVramUsed
    const iTotal = hasGtt ? iGttTotal : iVramTotal
    let memUsed = iUsed >= 0 ? Number(parts[iUsed]) : null
    let memTotal = iTotal >= 0 ? Number(parts[iTotal]) : null
    if (isBytes) {
      if (memUsed != null) memUsed = Math.round(memUsed / (1024 * 1024))
      if (memTotal != null) memTotal = Math.round(memTotal / (1024 * 1024))
    }

    const util = iGpuUse >= 0 ? Number(parts[iGpuUse]) : null
    const temp = iTemp >= 0 ? Number(parts[iTemp]) : null

    gpus.push({
      index: gpus.length,
      name,
      memoryUsedMiB: memUsed != null && Number.isFinite(memUsed) ? memUsed : null,
      memoryTotalMiB: memTotal != null && Number.isFinite(memTotal) ? memTotal : null,
      memoryPercent:
        memUsed != null && memTotal != null && memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null,
      utilizationPercent: util != null && Number.isFinite(util) ? Math.round(util) : null,
      temperatureC: temp != null && Number.isFinite(temp) ? Math.round(temp) : null,
      powerW: null,
      powerMaxW: null,
      cores: null,
    })
  }
  return gpus
}

type AmdTopDevice = {
  Info?: {
    DeviceName?: string
    ASIC_Name?: string
    'ASIC Name'?: string
    'Total Compute Unit'?: number
    'GPU Type'?: string
  }
  Sensors?: {
    'Edge Temperature'?: { value: number | null }
    'Average Power'?: { value: number | null }
    'Input Power'?: { value: number | null }
  }
  VRAM?: {
    'Total VRAM'?: { unit: string; value: number }
    'Total VRAM Usage'?: { unit: string; value: number }
    'Total GTT'?: { unit: string; value: number }
    'Total GTT Usage'?: { unit: string; value: number }
  }
  'Total fdinfo'?: Record<string, { unit: string; value: number }>
}

type AmdTopOutput = {
  devices?: Array<AmdTopDevice>
}

function parseAmdTop(jsonStr: string): Array<GpuInfo> {
  const data = JSON.parse(jsonStr) as AmdTopOutput
  const devices = data.devices ?? []
  const gpus: Array<GpuInfo> = []

  for (const dev of devices) {
    const info = dev.Info ?? {}
    const name = info.DeviceName ?? info.ASIC_Name ?? info['ASIC Name'] ?? 'AMD GPU'
    const isAPU = info['GPU Type'] === 'APU'

    const vram = dev.VRAM
    let memUsed: number | null = null
    let memTotal: number | null = null
    if (vram) {
      if (isAPU && vram['Total GTT'] && vram['Total GTT Usage']) {
        memTotal = vram['Total GTT'].value
        memUsed = vram['Total GTT Usage'].value
      } else if (vram['Total VRAM'] && vram['Total VRAM Usage']) {
        memTotal = vram['Total VRAM'].value
        memUsed = vram['Total VRAM Usage'].value
      }
    }

    const fdinfo = dev['Total fdinfo']
    let util: number | null = null
    if (fdinfo) {
      const gfx = fdinfo.GFX?.value ?? 0
      const compute = fdinfo.Compute?.value ?? 0
      util = Math.round(Math.min(gfx + compute, 100))
    }

    const sensors = dev.Sensors
    const temp = sensors?.['Edge Temperature']?.value ?? null
    const power = sensors?.['Average Power']?.value ?? sensors?.['Input Power']?.value ?? null
    const powerW = power != null ? Math.round(power) : null

    gpus.push({
      index: gpus.length,
      name,
      memoryUsedMiB: memUsed,
      memoryTotalMiB: memTotal,
      memoryPercent:
        memUsed != null && memTotal != null && memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null,
      utilizationPercent: util,
      temperatureC: temp != null ? Math.round(temp) : null,
      powerW,
      powerMaxW: null,
      cores: info['Total Compute Unit'] ?? null,
    })
  }
  return gpus
}

type AppleGpuEntry = {
  sppci_model?: string
  sppci_cores?: string
}

function parseApple(jsonStr: string): Array<GpuInfo> {
  const data = JSON.parse(jsonStr) as { SPDisplaysDataType?: Array<AppleGpuEntry> }
  const entries = data.SPDisplaysDataType ?? []
  const gpus: Array<GpuInfo> = []
  for (const entry of entries) {
    const name = entry.sppci_model ?? 'Apple GPU'
    const cores = entry.sppci_cores ? Number(entry.sppci_cores) : null
    gpus.push({
      index: gpus.length,
      name,
      memoryUsedMiB: null,
      memoryTotalMiB: null,
      memoryPercent: null,
      utilizationPercent: null,
      temperatureC: null,
      powerW: null,
      powerMaxW: null,
      cores,
    })
  }
  return gpus
}

async function pollNvidia(): Promise<Array<GpuInfo>> {
  const csv = await run('nvidia-smi', [
    '--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw,power.limit',
    '--format=csv,noheader,nounits',
  ])
  return parseNvidia(csv)
}

async function pollAmd(): Promise<Array<GpuInfo>> {
  const output = await run('rocm-smi', [
    '--showproductname',
    '--showmeminfo',
    'vram',
    'gtt',
    '--showuse',
    '--showtemp',
    '--csv',
  ])
  return parseRocmSmi(output)
}

async function pollAmdTop(): Promise<Array<GpuInfo>> {
  const output = await run('amdgpu_top', ['-J', '-n', '1'])
  return parseAmdTop(output)
}

async function getAppleMemory(): Promise<{ usedMiB: number; totalMiB: number; percent: number } | null> {
  try {
    const [memSizeStr, vmStatStr] = await Promise.all([run('sysctl', ['-n', 'hw.memsize']), run('vm_stat', [])])
    const totalBytes = Number(memSizeStr.trim())
    if (!Number.isFinite(totalBytes) || totalBytes === 0) return null

    const pageMatch = vmStatStr.match(/page size of (\d+) bytes/)
    const pageSize = pageMatch ? Number(pageMatch[1]) : 16384

    const val = (label: string): number => {
      const m = vmStatStr.match(new RegExp(`${label}:\\s+(\\d+)`))
      return m ? Number(m[1]) : 0
    }
    const free = val('Pages free')
    const inactive = val('Pages inactive')
    const purgeable = val('Pages purgeable')
    const speculative = val('Pages speculative')

    const availableBytes = (free + inactive + purgeable + speculative) * pageSize
    const usedBytes = totalBytes - availableBytes

    const totalMiB = Math.round(totalBytes / (1024 * 1024))
    const usedMiB = Math.round(Math.max(0, usedBytes) / (1024 * 1024))
    const percent = Math.round((usedMiB / totalMiB) * 100)
    return { usedMiB, totalMiB, percent }
  } catch {
    return null
  }
}

let appleGpuCache: Array<GpuInfo> | null = null

async function pollApple(): Promise<Array<GpuInfo>> {
  if (!appleGpuCache) {
    const jsonStr = await run('system_profiler', ['SPDisplaysDataType', '-json'])
    appleGpuCache = parseApple(jsonStr)
  }

  const mem = await getAppleMemory()
  return appleGpuCache.map((gpu) => ({
    ...gpu,
    memoryUsedMiB: mem?.usedMiB ?? null,
    memoryTotalMiB: mem?.totalMiB ?? null,
    memoryPercent: mem?.percent ?? null,
  }))
}

async function detectDriver(): Promise<Driver | null> {
  try {
    await run('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'])
    return 'nvidia'
  } catch {}
  try {
    await run('amdgpu_top', ['-J', '-n', '1'])
    return 'amd-top'
  } catch {}
  try {
    await run('rocm-smi', ['--showproductname', '--csv'])
    return 'amd'
  } catch {}
  if (platform() === 'darwin') {
    try {
      await run('system_profiler', ['SPDisplaysDataType', '-json'])
      return 'apple'
    } catch {}
  }
  return null
}

async function pollLocal(cpuUtilizationPercent: number | null): Promise<GpuSnapshot> {
  if (detectedDriver === undefined) detectedDriver = await detectDriver()
  if (!detectedDriver) {
    return { available: false, cpuUtilizationPercent, driver: null, gpus: [], source: 'local', polledAt: Date.now() }
  }

  let gpus: Array<GpuInfo> = []
  try {
    switch (detectedDriver) {
      case 'nvidia':
        gpus = await pollNvidia()
        break
      case 'amd-top':
        gpus = await pollAmdTop()
        break
      case 'amd':
        gpus = await pollAmd()
        break
      case 'apple':
        gpus = await pollApple()
        break
    }
  } catch {
    // Retry on the next telemetry tick.
  }
  return {
    source: 'local',
    available: gpus.length > 0,
    cpuUtilizationPercent,
    driver: schemaDriver(detectedDriver),
    gpus,
    polledAt: Date.now(),
  }
}

// The System tick owns polling. Respect an intentional upstream pause, since
// even detecting local drivers can wake a sleeping GPU.
export async function refreshGpuSnapshot(performance: HostPerformance | null, cpu: number | null) {
  const cpuUtilizationPercent = cpu == null ? await pollCpuUtilizationPercent() : Math.round(cpu)
  if (performance && (performance.gpus.length || performance.gpuPaused)) {
    const { gpus, gpuPaused } = performance
    const driver = gpus[0]?.driver
    cached = {
      source: 'backend',
      paused: gpuPaused,
      available: gpus.length > 0,
      cpuUtilizationPercent,
      driver: driver && gpus.every((gpu) => gpu.driver === driver) ? driver : null,
      gpus,
      polledAt: Date.now(),
    }
  } else {
    cached = await pollLocal(cpuUtilizationPercent)
  }
  publishGpuUpdateIfChanged(cached)
  return cached
}

function publishGpuUpdateIfChanged(snapshot: GpuSnapshot) {
  const fingerprint = JSON.stringify({
    source: snapshot.source,
    paused: snapshot.paused,
    available: snapshot.available,
    cpuUtilizationPercent: snapshot.cpuUtilizationPercent,
    driver: snapshot.driver,
    gpus: snapshot.gpus,
  })
  if (fingerprint === lastPublishedFingerprint) return
  lastPublishedFingerprint = fingerprint
  publishAdminEvent('gpu.updated', snapshot)
}

export function getGpuSnapshot(): GpuSnapshot {
  return cached
}
