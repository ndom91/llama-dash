type AdminEventType =
  | 'request.completed'
  | 'requests.pruned'
  | 'model.changed'
  | 'gpu.updated'
  | 'system.changed'
  | 'system.telemetry'
  | 'key.names.changed'
  | 'network.completed'
  | 'network.pruned'

type AdminEvent = {
  id: number
  type: AdminEventType
  data: unknown
  encoded?: Uint8Array
}

type Subscriber = (event: AdminEvent) => void

let nextEventId = 1
const subscribers = new Set<Subscriber>()

export function publishAdminEvent(type: AdminEventType, data: unknown = {}) {
  const event = { id: nextEventId++, type, data }
  for (const subscriber of subscribers) subscriber(event)
}

export function subscribeAdminEvents(subscriber: Subscriber) {
  subscribers.add(subscriber)
  return () => subscribers.delete(subscriber)
}

const encoder = new TextEncoder()

// Streams enqueue the same immutable frame. Skip encoding when nobody is listening.
function encodeSseEvent(event: AdminEvent) {
  event.encoded ??= encoder.encode(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`)
  return event.encoded
}

export function adminEventStream(signal: AbortSignal) {
  let unsubscribe: (() => void) | undefined
  function stop() {
    unsubscribe?.()
    signal.removeEventListener('abort', stop)
  }
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        if (signal.aborted) return controller.close()
        controller.enqueue(encoder.encode(': connected\n\n'))
        unsubscribe = subscribeAdminEvents((event) => {
          // A slow dashboard reconnects and refreshes instead of accumulating an
          // unbounded queue of old updates.
          if ((controller.desiredSize ?? 0) <= 0) {
            stop()
            controller.close()
            return
          }
          try {
            controller.enqueue(encodeSseEvent(event))
          } catch (error) {
            stop()
            controller.error(error)
          }
        })
        signal.addEventListener('abort', stop)
      },
      cancel: stop,
    },
    new ByteLengthQueuingStrategy({ highWaterMark: 1024 * 1024 }),
  )
}
