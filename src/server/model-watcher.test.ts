import { afterEach, expect, it, vi } from 'vitest'

const { listRunning } = vi.hoisted(() => ({ listRunning: vi.fn() }))
vi.mock('./inference/backend.ts', () => ({ inferenceBackend: { listRunning } }))
vi.mock('./db/model-events.ts', () => ({ residentModelLoads: vi.fn(() => []) }))
vi.mock('./db/index.ts', () => ({
  db: {
    insert: () => ({ values: () => ({ run: () => {} }) }),
  },
  schema: { modelEvents: { modelId: {}, event: {}, timestamp: {} } },
}))
vi.mock('./admin/events.ts', () => ({ publishAdminEvent: vi.fn() }))
vi.mock('./model-footprints.ts', () => ({ scheduleFootprintMeasurement: vi.fn() }))
vi.mock('./model-specs.ts', () => ({ captureModelSpecs: vi.fn() }))

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

it('does not overlap model polls and resumes after a poll completes', async () => {
  vi.useFakeTimers()
  let finish!: (value: never[]) => void
  listRunning.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  listRunning.mockResolvedValue([])
  const { startModelWatcher } = await import('./model-watcher')
  startModelWatcher()
  await vi.advanceTimersByTimeAsync(45_000)
  expect(listRunning).toHaveBeenCalledTimes(1)
  finish([])
  await vi.advanceTimersByTimeAsync(15_000)
  expect(listRunning).toHaveBeenCalledTimes(2)
})

it('skips the footprint of a lone load while another model is still starting', async () => {
  vi.useFakeTimers()
  vi.resetModules()
  const running = (model: string, state: string) => ({ model, state })
  listRunning
    .mockReset()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([running('big', 'starting')])
    .mockResolvedValue([running('big', 'starting'), running('small', 'ready')])
  const { startModelWatcher } = await import('./model-watcher')
  const { scheduleFootprintMeasurement } = await import('./model-footprints.ts')
  startModelWatcher()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(vi.mocked(scheduleFootprintMeasurement).mock.calls.map(([modelId]) => modelId)).toEqual(['big'])
})
