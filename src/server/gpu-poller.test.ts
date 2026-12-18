import { expect, it, vi } from 'vitest'
import { refreshGpuSnapshot } from './gpu-poller.ts'
import { mapPerformance } from './llama-swap/performance.ts'
import current from './llama-swap/fixtures/performance-v284.json'

const { execFile, publish } = vi.hoisted(() => ({ execFile: vi.fn(), publish: vi.fn() }))
vi.mock('node:child_process', () => ({ execFile }))
vi.mock('./admin/events.ts', () => ({ publishAdminEvent: publish }))

it('respects intentional idle pauses, falls back locally on failure and returns to the backend', async () => {
  const data = mapPerformance(current)
  expect(await refreshGpuSnapshot(data, 12)).toMatchObject({
    available: true,
    source: 'backend',
    cpuUtilizationPercent: 12,
  })
  const paused = { ...data, gpus: [], gpuPaused: true }
  expect(await refreshGpuSnapshot(paused, 12)).toMatchObject({
    available: false,
    source: 'backend',
    paused: true,
    gpus: [],
  })
  await refreshGpuSnapshot(paused, 12)
  expect(publish).toHaveBeenCalledTimes(2)
  expect(execFile).not.toHaveBeenCalled()

  execFile.mockImplementation((_bin, _args, _options, done) => done(null, 'RTX Test, 512, 2048, 41, N/A, 70, 180'))
  expect(await refreshGpuSnapshot(null, 12)).toMatchObject({
    source: 'local',
    driver: 'nvidia',
    gpus: [{ powerMaxW: 180, temperatureC: null }],
  })
  expect(await refreshGpuSnapshot(data, 12)).toMatchObject({ source: 'backend', paused: false })
  expect(execFile).toHaveBeenCalledTimes(2)
})
