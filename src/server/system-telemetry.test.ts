import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ host: vi.fn(), gpu: vi.fn(), publish: vi.fn() }))
vi.mock('./inference/backend.ts', () => ({ inferenceBackend: { hostPerformance: mocks.host } }))
vi.mock('./gpu-poller.ts', () => ({ refreshGpuSnapshot: mocks.gpu }))
vi.mock('./admin/events.ts', () => ({ publishAdminEvent: mocks.publish }))
vi.mock('./proxy/log.ts', () => ({ getRequestLogQueueStats: () => ({ dropped: 0 }) }))
vi.mock('./system-events.ts', () => ({
  evaluateQueueDrops: vi.fn(),
  evaluateThresholdEvents: vi.fn(),
  recordSystemEvent: vi.fn(),
}))
vi.mock('node:fs/promises', () => ({ readFile: vi.fn().mockResolvedValue('') }))

afterEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('skips overlapping ticks and resumes after a failure', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const empty = { now: Date.now(), samples: [], gpus: [], gpuPaused: false }
  let finish!: (value: typeof empty) => void
  mocks.host
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    .mockResolvedValue(empty)
  mocks.gpu.mockReturnValue({ available: false, cpuUtilizationPercent: 0, gpus: [] })
  const { startSystemTelemetry } = await import('./system-telemetry')
  startSystemTelemetry('test')
  await vi.advanceTimersByTimeAsync(30_000)
  expect(mocks.host).toHaveBeenCalledTimes(1)
  expect(mocks.publish).not.toHaveBeenCalled()
  finish(empty)
  await vi.advanceTimersByTimeAsync(0)
  expect(mocks.publish).toHaveBeenCalledTimes(1)
  mocks.gpu.mockImplementationOnce(() => {
    throw new Error('sample failed')
  })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(warn).toHaveBeenCalledWith('Failed to collect system telemetry', expect.any(Error))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(mocks.publish).toHaveBeenCalledTimes(2)
})

it('uses one fetch per tick, backfills once and clears remote counters on fallback', async () => {
  vi.useFakeTimers()
  const now = Date.now()
  const sample = {
    timestamp: now - 1000,
    cpuPerCore: [10, 30],
    loadAvg: [1, 2, 3],
    memTotalBytes: 2048,
    memUsedBytes: 1024,
    swapTotalBytes: null,
    swapUsedBytes: null,
  }
  const data = { now, samples: [{ ...sample, timestamp: now - 50_000 }, sample], gpus: [], gpuPaused: true }
  mocks.host.mockResolvedValueOnce(data).mockRejectedValueOnce(new Error('offline'))
  mocks.gpu.mockReturnValue({ gpus: [], cpuUtilizationPercent: 42 })
  const { startSystemTelemetry, getLatestTelemetry, getTelemetryRing } = await import('./system-telemetry')
  startSystemTelemetry('test')
  await vi.advanceTimersByTimeAsync(0)
  expect(mocks.host).toHaveBeenCalledTimes(1)
  expect(mocks.gpu).toHaveBeenCalledWith(data, 20)
  expect(getLatestTelemetry()).toMatchObject({ source: 'backend', cpuPerCore: [10, 30], memUsedBytes: 1024 })
  expect(getTelemetryRing().read(0, 100).cpu.at(-1)).toBe(20)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(mocks.host).toHaveBeenLastCalledWith(now - 20_000)
  expect(getLatestTelemetry()).toMatchObject({ source: 'local', cpuPerCore: [], loadAvg: null })
  expect(getTelemetryRing().read(0, 100).cpu.at(-1)).toBe(42)
})

it('does not measure model growth across idle gaps or changes of GPU source', async () => {
  vi.useFakeTimers()
  const now = Date.now()
  mocks.host.mockResolvedValue({ now, samples: [], gpus: [], gpuPaused: false })
  const card = { id: 'pci:1', memoryUsedMiB: 50, memoryTotalMiB: 100 }
  mocks.gpu
    .mockReturnValueOnce({ source: 'backend', gpus: [card] })
    .mockReturnValueOnce({ source: 'backend', gpus: [], paused: true })
    .mockReturnValueOnce({ source: 'backend', gpus: [card] })
    .mockReturnValueOnce({ source: 'local', gpus: [card] })
  const { startSystemTelemetry, gpuMemoryAt } = await import('./system-telemetry')
  startSystemTelemetry('test')
  await vi.advanceTimersByTimeAsync(0)
  expect(gpuMemoryAt(now)).toBe(50)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(gpuMemoryAt(Date.now())).toBeNull()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(gpuMemoryAt(now)).toBeNull()
  expect(gpuMemoryAt(Date.now())).toBe(50)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(gpuMemoryAt(now + 20_000)).toBeNull()
})
