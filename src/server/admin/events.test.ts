import { expect, it, vi } from 'vitest'
import { adminEventStream, publishAdminEvent } from './events'

it('encodes each SSE frame once and shares it between dashboard streams', async () => {
  const controller = new AbortController()
  const a = adminEventStream(controller.signal).getReader()
  const b = adminEventStream(controller.signal).getReader()
  await Promise.all([a.read(), b.read()])
  const toJSON = vi.fn(() => ({ value: 'hello' }))
  publishAdminEvent('model.changed', { toJSON })
  const frame = (await a.read()).value
  expect((await b.read()).value).toBe(frame)
  expect(new TextDecoder().decode(frame)).toMatch(/^id: \d+\nevent: model.changed\ndata: {"value":"hello"}\n\n$/)
  expect(toJSON).toHaveBeenCalledTimes(1)
  await a.cancel()
  controller.abort()
  publishAdminEvent('model.changed', { toJSON })
  expect(toJSON).toHaveBeenCalledTimes(1)
})

it('closes a backed-up stream so the dashboard can reconnect and resync', async () => {
  const reader = adminEventStream(new AbortController().signal).getReader()
  await reader.read()
  publishAdminEvent('system.telemetry', 'x'.repeat(1024 * 1024))
  publishAdminEvent('model.changed')
  expect((await reader.read()).done).toBe(false)
  expect((await reader.read()).done).toBe(true)
})
