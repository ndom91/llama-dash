import { afterEach, expect, it, vi } from 'vitest'
import * as v from 'valibot'
import { peakMemoryPercent, summarizeGpus } from '../../lib/gpu-summary.ts'
import { createLlamaSwapBackend } from '../inference/backends/llama-swap.ts'
import { mapPerformance } from './performance.ts'
import { PerformanceResponseSchema } from './schemas.ts'
// Captured from the official Darwin arm64 releases. v284 used sysmon and
// two testdata-smi devices with scenario=mixed and backfill=false.
import legacy from './fixtures/performance-v272.json'
import current from './fixtures/performance-v284.json'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('maps legacy MiB and retains only the latest reading per GPU', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(legacy.gpu_stats[1].timestamp))
  const { samples, gpus } = mapPerformance(v.parse(PerformanceResponseSchema, legacy))
  expect(samples[1]).toMatchObject({ memTotalBytes: 49152 * 1024 ** 2, swapUsedBytes: 8874 * 1024 ** 2 })
  expect(gpus).toHaveLength(1)
  expect(gpus[0]).toMatchObject({
    driver: 'apple',
    memoryUsedMiB: 4326,
    utilizationPercent: 0,
    temperatureC: null,
    powerW: null,
  })
})

it('joins series by timestamp and device, preserving missing and zero readings', () => {
  const { samples, gpus } = mapPerformance(
    v.parse(PerformanceResponseSchema, { ...current, series: [...current.series].reverse() }),
  )
  expect(samples).toHaveLength(2)
  expect(samples[0].cpuPerCore).toEqual([])
  expect(samples[1].cpuPerCore).toHaveLength(12)
  expect(samples[1].cpuPerCore[0]).toBeCloseTo(52.738)
  expect(samples[1]).toMatchObject({
    timestamp: 1797622952468,
    memUsedBytes: 37188583424,
    loadAvg: [3.75927734375, 3.7265625, 3.84130859375],
  })
  expect(gpus[0]).toMatchObject({ powerW: 342.1, powerMaxW: 350, memoryTotalMiB: 24576, temperatureC: 41.3 })
  expect(gpus[1]).toMatchObject({ powerW: 343.6, utilizationPercent: 95.3 })
  expect(summarizeGpus(gpus)).toMatchObject({
    memoryTotalMiB: 49152,
    temperatureC: 41.7,
    powerMaxW: 700,
    utilizationPercent: 97,
  })
})

it('keeps overlapping vendor indices distinct and ignores paused or expired series', () => {
  const devices = current.devices.filter((d) => d.kind === 'gpu').map((d) => ({ ...d, index: 0 }))
  const series = current.series
    .filter((l) => l.metric.startsWith('gpu.'))
    .map((l) => ({ ...l, source: l.device === devices[0].id ? 'rocm-smi' : 'nvidia-smi' }))
  const data = { ...current, devices, series }
  const { gpus } = mapPerformance(data)
  expect(gpus.map((g) => g.driver)).toEqual(['amd', 'nvidia'])
  expect(gpus[0].id).not.toBe(gpus[1].id)
  const partial = mapPerformance({ ...data, waitingForModel: ['rocm-smi'] })
  expect(partial.gpus.map((g) => g.driver)).toEqual(['nvidia'])
  expect(mapPerformance({ ...data, waitingForModel: ['rocm-smi', 'nvidia-smi'] })).toMatchObject({
    gpuPaused: true,
    gpus: [],
  })
  expect(mapPerformance({ ...data, now: current.now + 60_000 })).toMatchObject({ gpuPaused: false, gpus: [] })
  expect(peakMemoryPercent([gpus[0], { ...gpus[1], memoryUsedMiB: 24576 }])).toBe(100)
  expect(summarizeGpus([gpus[0], { ...gpus[1], powerW: null }])?.powerW).toBeNull()
})

it('detects the cursor format, retries once on an upgrade or rollback and preserves other errors', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(legacy))
    .mockResolvedValueOnce(new Response('', { status: 400 }))
    .mockResolvedValueOnce(Response.json(current))
    .mockResolvedValueOnce(new Response('', { status: 400 }))
    .mockResolvedValueOnce(Response.json(legacy))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  const read = createLlamaSwapBackend().hostPerformance!
  await read()
  expect((await read(current.now)).gpus).toHaveLength(2)
  expect((await read(current.now)).samples).toHaveLength(2)
  await expect(read(current.now)).rejects.toThrow('503')
  const iso = new Date(current.now).toISOString()
  expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('after'))).toEqual([
    null,
    iso,
    null,
    String(current.now),
    null,
    iso,
  ])
})

it('rejects mismatched series instead of silently parsing them as legacy data', () => {
  expect(
    v.safeParse(PerformanceResponseSchema, { ...current, series: [{ ...current.series[0], v: [] }] }).success,
  ).toBe(false)
})
