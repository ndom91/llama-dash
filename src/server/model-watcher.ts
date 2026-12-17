import { ulid } from 'ulidx'
import { publishAdminEvent } from './admin/events.ts'
import { db, schema } from './db/index.ts'
import { residentModelLoads } from './db/model-events.ts'
import { inferenceBackend } from './inference/backend.ts'
import { scheduleFootprintMeasurement } from './model-footprints.ts'
import { captureModelSpecs } from './model-specs.ts'

const POLL_INTERVAL_MS = 15_000

let knownRunning = new Set<string>()
let started = false
let lastPollAt: number | null = null
let polling = false

async function diffRunning() {
  if (!inferenceBackend.listRunning || polling) return
  polling = true

  try {
    const running = await inferenceBackend.listRunning()
    const current = new Set(running.map((r) => r.model))

    const now = new Date()
    const inserts: Array<typeof schema.modelEvents.$inferInsert> = []

    for (const id of current) {
      if (!knownRunning.has(id)) {
        inserts.push({ id: `mev_${ulid()}`, modelId: id, event: 'load', timestamp: now })
      }
    }
    for (const id of knownRunning) {
      if (!current.has(id)) {
        inserts.push({ id: `mev_${ulid()}`, modelId: id, event: 'unload', timestamp: now })
      }
    }

    if (inserts.length > 0) {
      for (const row of inserts) {
        db.insert(schema.modelEvents).values(row).run()
      }
      publishAdminEvent('model.changed', { events: inserts.map((row) => ({ modelId: row.modelId, event: row.event })) })
      // A lone load is the only case where memory growth is attributable to one model. Another model
      // still starting is also allocating, so its growth would be charged to this one.
      const [only] = inserts
      if (
        inserts.length === 1 &&
        only.event === 'load' &&
        lastPollAt != null &&
        running.every((model) => model.model === only.modelId || model.state === 'ready')
      ) {
        scheduleFootprintMeasurement(only.modelId, lastPollAt)
      }
    }

    captureModelSpecs(running)
    knownRunning = current
    lastPollAt = now.getTime()
  } catch {
    // upstream unreachable — keep last known state
  } finally {
    polling = false
  }
}

export function startModelWatcher() {
  if (started) return
  started = true

  knownRunning = new Set(residentModelLoads().map((row) => row.modelId))
  diffRunning()
  setInterval(diffRunning, POLL_INTERVAL_MS)
}
