import { afterEach, expect, it } from 'vitest'
import { observeModelLoad, updateModelStates } from './load-timing'

const ttl = () => 300
function states(now: number, a: string, b: string) {
  updateModelStates(
    [
      { id: 'a', state: a },
      { id: 'b', state: b },
    ],
    now,
    ttl,
  )
}
afterEach(() => updateModelStates(null, 0, ttl))

it('times an eviction and load once, clipping a second waiter to its own start', () => {
  states(5, 'ready', 'stopped')
  expect(observeModelLoad('a', 10, 11)).toBeUndefined()
  const finish = observeModelLoad('b', 10, 11)
  states(15, 'stopping', 'stopped')
  states(115, 'stopped', 'stopped')
  states(120, 'stopped', 'starting')
  const second = observeModelLoad('b', 150, 152)
  states(170, 'stopped', 'starting')
  states(400, 'stopped', 'ready')
  expect(finish?.()).toEqual({
    model: 'b',
    start: 110,
    ready: 390,
    ttl: 300,
    initiatorAt: 10,
    unload: { model: 'a', start: 5, end: 105 },
  })
  expect(second?.()).toMatchObject({ start: 2, ready: 250, initiatorAt: 10, unload: { start: 2, end: 2 } })
})

it('does not bridge a status stream reconnect or claim a previous idle unload', () => {
  states(0, 'ready', 'stopped')
  states(10, 'stopping', 'stopped')
  states(20, 'stopped', 'stopped')
  const finish = observeModelLoad('b', 30, 31)
  states(32, 'stopped', 'starting')
  updateModelStates(null, 35, ttl)
  states(50, 'stopped', 'ready')
  expect(finish?.()).toBeUndefined()
})
