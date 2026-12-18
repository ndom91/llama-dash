import type { ProxyTiming } from '../../lib/schemas/request-context.ts'

type State = { id: string; state: string }
type Waiting = { model: string; startedAt: number; sentAt: number; load?: ProxyTiming['load'] }
type Transition = { model: string; start: number; end: number }

// Only track calls forwarded while a model is known to be nonresident. A
// disconnect invalidates in-flight observations, including partial unloads.
let states = new Map<string, string>()
const waiting = new Set<Waiting>()
const stopping = new Map<string, number>()
const starting = new Map<string, { at: number; unload?: Transition; initiatorAt?: number }>()
let unloaded: Transition[] = []

export function modelIsResident(model: string | null) {
  return model != null && states.get(model) === 'ready'
}

export function observeModelLoad(model: string | null, startedAt: number, sentAt: number) {
  if (!model || !['stopped', 'starting'].includes(states.get(model) ?? '')) return
  const call: Waiting = { model, startedAt, sentAt }
  waiting.add(call)
  return () => {
    waiting.delete(call)
    return call.load
  }
}

export function updateModelStates(models: State[] | null, now: number, ttl: (model: string) => number | undefined) {
  if (!models) {
    states.clear()
    waiting.clear()
    stopping.clear()
    starting.clear()
    unloaded = []
    return
  }
  const next = new Map(models.map(({ id, state }) => [id, state]))
  for (const [id, state] of next) {
    const previous = states.get(id)
    if (previous === 'ready' && state === 'stopping') stopping.set(id, now)
    const start = stopping.get(id)
    if (start != null && state !== 'stopping') {
      stopping.delete(id)
      if (state === 'stopped') unloaded.push({ model: id, start, end: now })
    }
  }
  for (const [id, state] of next) {
    if (state === 'starting' && states.get(id) === 'stopped') {
      const first = Array.from(waiting).find((call) => call.model === id)
      // No causal ID is supplied by the backend. Only associate a single
      // observed eviction during the initiating call, never a prior idle expiry.
      const candidates = first ? unloaded.filter((u) => u.model !== id && u.start >= first.sentAt) : []
      starting.set(id, {
        at: now,
        initiatorAt: first?.startedAt,
        unload: candidates.length === 1 ? candidates[0] : undefined,
      })
    }
    const load = starting.get(id)
    if (!load || state === 'starting') continue
    starting.delete(id)
    if (state !== 'ready') continue
    const modelTtl = waiting.size ? ttl(id) : undefined
    for (const call of waiting) {
      if (call.model !== id) continue
      waiting.delete(call)
      const relative = (at: number) => Math.max(call.sentAt, at) - call.startedAt
      const u = load.unload
      call.load = {
        model: id,
        start: relative(load.at),
        ready: relative(now),
        initiatorAt: load.initiatorAt,
        ttl: modelTtl,
        unload: u ? { model: u.model, start: relative(u.start), end: relative(u.end) } : undefined,
      }
    }
  }
  if (!waiting.size) unloaded = []
  else unloaded = unloaded.slice(-16)
  states = next
}
