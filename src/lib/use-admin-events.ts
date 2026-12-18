import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { BaseIssue, BaseSchema } from 'valibot'
import * as v from 'valibot'
import { updateNetworkLists } from './network-cache-updates'
import { qk } from './query-keys'
import {
  invalidateRequestKeyNames,
  invalidateRequestLists,
  refreshPrunedRequests,
  resyncLiveQueries,
  updateRequestsListCache,
} from './request-cache-updates'
import { GpuSnapshotSchema } from './schemas/gpu'
import { type NetworkConnection, NetworkConnectionSchema } from './schemas/network'
import { type ApiRequest, ApiRequestSchema } from './schemas/request'
import { type ApiSystemStatus, SystemTelemetryEventSchema } from './schemas/system'
import { appendSystemTelemetryPoint } from './system-telemetry-cache'

const RequestsPrunedSchema = v.object({ metadata: v.boolean(), ids: v.nullable(v.array(v.string())) })
const RequestCompletedEventSchema = v.object({ request: ApiRequestSchema })
const REQUEST_STATS_INVALIDATE_MS = 1_000
const LIVE_BATCH_MS = 250
const AGGREGATES_INVALIDATE_MS = 5_000
// Ignore quick alt-tabs; only resync after the tab was hidden long enough for
// the browser to throttle or drop the event stream.
const RESYNC_AFTER_HIDDEN_MS = 10_000

type AnySchema = BaseSchema<unknown, unknown, BaseIssue<unknown>>

function parseEventData<T extends AnySchema>(schema: T, event: MessageEvent): v.InferOutput<T> | null {
  try {
    const result = v.safeParse(schema, JSON.parse(event.data))
    return result.success ? result.output : null
  } catch {
    return null
  }
}

export function useAdminEvents() {
  const queryClient = useQueryClient()

  useEffect(() => {
    let events: EventSource
    let hasOpened = false
    let hiddenAt: number | null = null
    let requestAggregatesTimer: ReturnType<typeof setTimeout> | null = null
    let requestStatsTimer: ReturnType<typeof setTimeout> | null = null
    let requestTimer: ReturnType<typeof setTimeout> | null = null
    let requestBatch: ApiRequest[] = []
    let networkTimer: ReturnType<typeof setTimeout> | null = null
    let networkAggregatesTimer: ReturnType<typeof setTimeout> | null = null
    let networkBatch: NetworkConnection[] = []

    const invalidateNetwork = () => {
      networkBatch = []
      void queryClient.invalidateQueries({ queryKey: qk.network })
    }
    const updateNetwork = (event: MessageEvent) => {
      const row = parseEventData(NetworkConnectionSchema, event)
      if (!row) return invalidateNetwork()
      networkBatch.push(row)
      if (!networkTimer)
        networkTimer = setTimeout(() => {
          networkTimer = null
          if (networkBatch.length) updateNetworkLists(queryClient, networkBatch)
          networkBatch = []
        }, LIVE_BATCH_MS)
      if (!networkAggregatesTimer)
        networkAggregatesTimer = setTimeout(() => {
          networkAggregatesTimer = null
          void queryClient.invalidateQueries({ queryKey: qk.networkSummary })
          void queryClient.invalidateQueries({ queryKey: qk.networkRelated })
        }, AGGREGATES_INVALIDATE_MS)
    }

    const scheduleRequestStatsInvalidation = () => {
      if (requestStatsTimer) return
      requestStatsTimer = setTimeout(() => {
        requestStatsTimer = null
        queryClient.invalidateQueries({ queryKey: qk.requestStats })
        queryClient.invalidateQueries({ queryKey: qk.modelActivity })
      }, REQUEST_STATS_INVALIDATE_MS)
    }

    const updateRequests = (event: MessageEvent) => {
      const data = parseEventData(RequestCompletedEventSchema, event)
      scheduleRequestStatsInvalidation()
      if (!requestAggregatesTimer)
        requestAggregatesTimer = setTimeout(() => {
          requestAggregatesTimer = null
          queryClient.invalidateQueries({ queryKey: qk.requestHistogram })
          queryClient.invalidateQueries({ queryKey: qk.requestCount })
        }, AGGREGATES_INVALIDATE_MS)
      if (!data) {
        requestBatch = []
        invalidateRequestLists(queryClient)
        return
      }

      requestBatch.push(data.request)
      if (!requestTimer)
        requestTimer = setTimeout(() => {
          requestTimer = null
          if (requestBatch.length) updateRequestsListCache(queryClient, requestBatch)
          requestBatch = []
        }, LIVE_BATCH_MS)
    }

    const invalidateModels = () => {
      queryClient.invalidateQueries({ queryKey: qk.models })
      queryClient.invalidateQueries({ queryKey: qk.modelTimeline })
      queryClient.invalidateQueries({ queryKey: qk.systemStatus })
    }

    const invalidateKeyNames = () => {
      requestBatch = []
      networkBatch = []
      invalidateRequestKeyNames(queryClient)
    }

    const updateGpu = (event: MessageEvent) => {
      const data = parseEventData(GpuSnapshotSchema, event)
      if (!data) return
      queryClient.setQueryData(qk.gpu, data)
      queryClient.setQueryData<ApiSystemStatus>(qk.systemStatus, (old) =>
        old
          ? {
              ...old,
              gpu: { ...data, gpuCount: data.gpus.length, ageMs: 0 },
            }
          : old,
      )
    }

    const updateTelemetry = (event: MessageEvent) => {
      const data = parseEventData(SystemTelemetryEventSchema, event)
      if (data) appendSystemTelemetryPoint(queryClient, data)
    }

    const invalidateSystem = () => {
      queryClient.invalidateQueries({ queryKey: qk.systemStatus })
      queryClient.invalidateQueries({ queryKey: qk.health })
    }

    // Events are not replayed, so anything published while the stream was down
    // is missing from the SSE-fed caches. Refetch whatever is currently mounted.
    const resync = () => {
      requestBatch = []
      networkBatch = []
      resyncLiveQueries(queryClient)
    }

    const connect = () => {
      events = new EventSource('/api/events')
      events.addEventListener('open', () => {
        if (hasOpened) {
          resync()
          // Prune events missed while disconnected cannot be replayed.
          void queryClient.resetQueries({ queryKey: qk.requestPayloadsRoot })
        }
        hasOpened = true
      })
      events.addEventListener('request.completed', updateRequests)
      events.addEventListener('requests.pruned', (event) => {
        const changes = parseEventData(RequestsPrunedSchema, event as MessageEvent)
        if (changes?.metadata !== false) requestBatch = []
        refreshPrunedRequests(queryClient, changes ?? undefined)
      })
      events.addEventListener('model.changed', invalidateModels)
      events.addEventListener('key.names.changed', invalidateKeyNames)
      events.addEventListener('gpu.updated', updateGpu)
      events.addEventListener('system.changed', invalidateSystem)
      events.addEventListener('system.telemetry', updateTelemetry)
      events.addEventListener('network.completed', updateNetwork)
      events.addEventListener('network.pruned', invalidateNetwork)
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const hiddenFor = hiddenAt === null ? 0 : Date.now() - hiddenAt
      hiddenAt = null
      // EventSource gives up for good after a non-2xx response (e.g. a server restart).
      if (events.readyState === EventSource.CLOSED) {
        events.close()
        connect()
      } else if (hiddenFor >= RESYNC_AFTER_HIDDEN_MS) {
        resync()
      }
    }

    connect()
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      events.close()
      if (requestStatsTimer) clearTimeout(requestStatsTimer)
      if (requestAggregatesTimer) clearTimeout(requestAggregatesTimer)
      if (requestTimer) clearTimeout(requestTimer)
      if (networkTimer) clearTimeout(networkTimer)
      if (networkAggregatesTimer) clearTimeout(networkAggregatesTimer)
    }
  }, [queryClient])
}
