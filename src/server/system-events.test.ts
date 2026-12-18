import { expect, it, vi } from 'vitest'
import { evaluateThresholdEvents, getSystemEvents } from './system-events'

vi.mock('./admin/settings.ts', () => ({ getSystemThresholds: () => ({ gpuTempC: 90 }) }))

it('waits for a real temperature reading before reporting recovery after an idle pause', () => {
  evaluateThresholdEvents({ gpuTempC: 91 })
  evaluateThresholdEvents({ gpuTempC: null })
  evaluateThresholdEvents({ gpuTempC: 92 })
  expect(getSystemEvents(0).map((event) => event.tone)).toEqual(['warn'])
  evaluateThresholdEvents({ gpuTempC: 76 })
  expect(getSystemEvents(0).map((event) => event.tone)).toEqual(['warn', 'ok'])
})
