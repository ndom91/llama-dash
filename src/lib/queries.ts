import {
  keepPreviousData,
  queryOptions,
  type UseInfiniteQueryResult,
  type UseMutationResult,
  type UseQueryResult,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { toast } from 'sonner'
import type { InferOutput } from 'valibot'
import { qk } from './query-keys'
import type { RequestTimeFilter } from './request-timeframe'
import { invalidateRequestKeyNames, refreshPrunedRequests } from './request-cache-updates'
import { REQUESTS_PAGE_SIZE, type RequestListQuery, type RequestsList, type RequestsPage } from './request-query-data'

export { qk } from './query-keys'
export { REQUESTS_PAGE_SIZE } from './request-query-data'

import {
  type ApiGpuSnapshot,
  type ApiHealth,
  type ApiKeyCreated,
  type ApiKeyDetail,
  type ApiKeyItem,
  type ApiModel,
  type ApiModelActivity,
  type ApiModelDetail,
  type ApiModelEvent,
  type ApiRequest,
  type ApiRequestStats,
  type ApiSystemStatus,
  type ApiUsageReport,
  type ApiUsageSummary,
  type AttributionSettings,
  api,
  type McpRelay,
  type ModelAccessMode,
  type PrivacySettings,
  type RoutingRule,
  type UpdateUsagePanelSettingsBody,
  type UpstreamCredential,
  type UsagePanelSettings,
  type UsagePeriodDays,
} from './api'
import type { CreateApiKeyBody } from './schemas/api-key'
import type { CreateMcpRelayBody } from './schemas/mcp-relay'
import type { RequestMetadataResponseSchema } from './schemas/request'
import type { CreateRoutingRuleBody, UpdateRoutingRuleBody } from './schemas/routing-rule'
import type { UpdateAttributionSettingsBody, UpdatePrivacySettingsBody } from './schemas/settings'
import { type ApiSystemTelemetry, isLiveAppendRange, type SystemTelemetryRange } from './schemas/system'
import type { SystemThresholds, UpdateSystemThresholdsBody } from './schemas/system-thresholds'
import { NETWORK_PAGE_SIZE, type NetworkQuery } from './network-query'
import type {
  NetworkConnection,
  NetworkConnectionsPage,
  NetworkProxySettingsResponse,
  NetworkSummary,
  UpdateNetworkProxySettingsBody,
} from './schemas/network'
import type { CreateUpstreamCredentialBody, UpstreamCredentialListResponse } from './schemas/upstream-credential'

export const POLL_MS = 5_000
export const FALLBACK_POLL_MS = 60_000

function invalidateKeys(qc: ReturnType<typeof useQueryClient>, keys: ReadonlyArray<readonly unknown[]>) {
  for (const queryKey of keys) qc.invalidateQueries({ queryKey })
}

function toastMutationError(title: string, error: Error) {
  toast.error(title, { description: error.message })
}

export function useHealth(): UseQueryResult<ApiHealth> {
  return useQuery({
    queryKey: qk.health,
    queryFn: ({ signal }) => api.health({ signal }),
  })
}

export function useSystemStatus(options: { refetchIntervalMs?: number } = {}): UseQueryResult<ApiSystemStatus> {
  return useQuery({
    queryKey: qk.systemStatus,
    queryFn: ({ signal }) => api.systemStatus({ signal }),
    refetchInterval: options.refetchIntervalMs ?? false,
  })
}

// Short ranges get live points appended from /api/events; downsampled long ranges refetch instead.
const SYSTEM_TELEMETRY_LONG_RANGE_REFETCH_MS = 60_000

export function useSystemTelemetry(range: SystemTelemetryRange): UseQueryResult<ApiSystemTelemetry> {
  return useQuery({
    queryKey: qk.systemTelemetry(range),
    queryFn: ({ signal }) => api.systemTelemetry(range, { signal }),
    refetchInterval: isLiveAppendRange(range) ? false : SYSTEM_TELEMETRY_LONG_RANGE_REFETCH_MS,
    placeholderData: (previous) => previous,
  })
}

export function useLoginMeta() {
  return useQuery({
    queryKey: ['login-meta'] as const,
    queryFn: () => api.loginMeta(),
  })
}

export function useModels<T = Array<ApiModel>>(select?: (data: Array<ApiModel>) => T): UseQueryResult<T> {
  return useQuery({
    queryKey: qk.models,
    queryFn: () => api.listModels().then((r) => mergeModelTransitions(r.models)),
    select,
  })
}

export function useRunningModels() {
  return useModels((models) => models.filter((m) => m.running))
}

export function useModelCounts() {
  return useModels((models) => ({
    running: models.filter((m) => m.running && m.kind === 'local').length,
    peers: models.filter((m) => m.kind === 'peer').length,
  }))
}

export function useRequestStats(): UseQueryResult<ApiRequestStats> {
  return useQuery({
    queryKey: qk.requestStats,
    queryFn: ({ signal }) => api.requestStats({ signal }),
    refetchInterval: FALLBACK_POLL_MS,
  })
}

/** Usage aggregates move slowly; poll rather than refetch on every request event. */
const USAGE_POLL_MS = 30_000

export function useUsageReport(days: UsagePeriodDays): UseQueryResult<ApiUsageReport> {
  return useQuery({
    queryKey: qk.usageReport(days),
    queryFn: ({ signal }) => api.usage(days, { signal }),
    refetchInterval: USAGE_POLL_MS,
    placeholderData: keepPreviousData,
  })
}

export function useUsageSummary(): UseQueryResult<ApiUsageSummary> {
  return useQuery({
    queryKey: qk.usageSummary,
    queryFn: ({ signal }) => api.usageSummary({ signal }),
    refetchInterval: USAGE_POLL_MS,
  })
}

export function useRequestHistogram(filters?: RequestListQuery, status: 'all' | 'ok' | 'err' = 'all') {
  return useQuery({
    queryKey: [...qk.requestHistogram, filters, status],
    queryFn: ({ signal }) =>
      api.requestHistogram({ filters, status: status === 'all' ? undefined : status }, { signal }),
    refetchInterval: FALLBACK_POLL_MS,
  })
}

export function useGpu(): UseQueryResult<ApiGpuSnapshot> {
  return useQuery({
    queryKey: qk.gpu,
    queryFn: ({ signal }) => api.gpu({ signal }),
  })
}

export function useModelTimeline(windowMs: number): UseQueryResult<Array<ApiModelEvent>> {
  return useQuery({
    queryKey: qk.modelTimelineWindow(windowMs),
    queryFn: ({ signal }) => api.modelTimeline(windowMs, { signal }).then((r) => r.events),
    refetchInterval: FALLBACK_POLL_MS,
    placeholderData: (previous) => previous,
  })
}

export function useModelActivity(windowMs: number): UseQueryResult<ApiModelActivity> {
  return useQuery({
    queryKey: qk.modelActivityWindow(windowMs),
    queryFn: ({ signal }) => api.modelActivity(windowMs, { signal }),
    refetchInterval: FALLBACK_POLL_MS,
  })
}

export function useModelDetail(id: string): UseQueryResult<ApiModelDetail> {
  return useQuery({
    queryKey: qk.modelDetail(id),
    queryFn: ({ signal }) => api.getModelDetail(id, { signal }),
    refetchInterval: POLL_MS,
  })
}

// Use the latest catalog directly, even with a cached template from a previous load.
export function useModelReasoningEffort(model: ApiModel | undefined) {
  const id = model?.id ?? ''
  const levels = model?.capabilities.reasoningEffortLevels
  const probe = model?.kind === 'local' && model.state === 'ready' && !levels?.length
  const fallback = useQuery({
    queryKey: qk.modelReasoningEffort(id),
    queryFn: async () => (await api.getModelReasoningEffort(id)).levels,
    enabled: probe,
    staleTime: FALLBACK_POLL_MS,
  })
  return probe ? fallback.data : levels
}

export function useRecentRequests(limit = 10, includeMcp = false): UseQueryResult<Array<ApiRequest>> {
  return useQuery({
    queryKey: qk.requestsRecent(limit, includeMcp),
    queryFn: ({ signal }) =>
      api.listRequests({ limit, includeMcp }, { signal, priority: 'low' }).then((r) => r.requests),
    refetchInterval: FALLBACK_POLL_MS,
  })
}

export function useRequestsList(
  minutes: number[] = [],
  status: 'all' | 'ok' | 'err' = 'all',
  filters?: RequestListQuery,
): UseInfiniteQueryResult<RequestsList> {
  return useInfiniteQuery({
    queryKey:
      filters || minutes.length || status !== 'all'
        ? [...qk.requestsFilteredList, minutes.join(','), status, filters]
        : qk.requestsList,
    queryFn: ({ pageParam, signal }) =>
      api.listRequests(
        {
          limit: REQUESTS_PAGE_SIZE,
          cursor: pageParam,
          includeMcp: filters?.includeMcp ?? true,
          minutes,
          status: status === 'all' ? undefined : status,
          filters,
        },
        { signal },
      ),
    refetchInterval:
      filters?.timeframe && filters.timeframe !== 'all' && filters.timeframe !== 'custom' ? FALLBACK_POLL_MS : false,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: RequestsPage) => last.nextCursor ?? undefined,
  })
}

export function useRequestCount(filters: RequestListQuery, status: 'all' | 'ok' | 'err') {
  // Sort order and page boundaries cannot affect a match count.
  const { sortKey: _sortKey, sortDir: _sortDir, ...matching } = filters
  return useQuery({
    queryKey: [...qk.requestCount, matching, status],
    queryFn: ({ signal }) => api.requestCount(matching, status, { signal }),
    refetchInterval: FALLBACK_POLL_MS,
  })
}

export function useRequestFilterOptions() {
  return useQuery({
    queryKey: qk.requestFilterOptions,
    queryFn: ({ signal }) => api.requestFilterOptions({ signal }),
    refetchInterval: FALLBACK_POLL_MS,
  })
}

export function useRequestFilterCounts(filters: RequestTimeFilter & { includeMcp: boolean }) {
  const { timeframe, from, to, includeMcp } = filters
  return useQuery({
    queryKey: [...qk.requestFilterCounts, { timeframe, from, to, includeMcp }],
    queryFn: ({ signal }) => api.requestFilterCounts({ timeframe, from, to, includeMcp }, { signal }),
    refetchInterval: FALLBACK_POLL_MS,
    placeholderData: (prev) => prev,
  })
}

type RequestDetailResult = InferOutput<typeof RequestMetadataResponseSchema>

export function requestQueryOptions(id: string, priority: 'high' | 'low' = 'high') {
  return queryOptions({
    queryKey: qk.request(id),
    queryFn: ({ signal }) => api.getRequestMetadata(id, { signal, priority }),
    staleTime: 30_000,
    gcTime: 60_000,
  })
}

export function requestPayloadsQueryOptions(id: string) {
  return queryOptions({
    queryKey: qk.requestPayloads(id),
    queryFn: ({ signal }) => api.getRequestPayloads(id, { signal }),
    staleTime: 30_000,
    gcTime: 60_000,
  })
}

export function useRequestContext(id: string) {
  return useQuery({
    queryKey: qk.requestContext(id),
    queryFn: ({ signal }) => api.getRequestContext(id, { signal }),
    staleTime: 0,
    gcTime: 60_000,
  })
}

export function useRequestPayloads(id: string) {
  return useQuery(requestPayloadsQueryOptions(id))
}

export function useRequest(id: string): UseQueryResult<RequestDetailResult> {
  const qc = useQueryClient()
  return useQuery({
    ...requestQueryOptions(id),
    // Observer-only placeholder: never mark a summary as fully fetched detail.
    placeholderData: () => {
      const list = qc.getQueryData<RequestsList>(qk.requestsList)
      let summary = list?.pages.flatMap((page) => page.requests).find((request) => request.id === id)
      if (!summary) {
        for (const [, filtered] of qc.getQueriesData<RequestsList>({ queryKey: qk.requestsFilteredList })) {
          summary = filtered?.pages.flatMap((page) => page.requests).find((request) => request.id === id)
          if (summary) break
        }
      }
      if (!summary) {
        for (const [, recent] of qc.getQueriesData<Array<ApiRequest>>({ queryKey: qk.requestsRecentRoot })) {
          summary = recent?.find((request) => request.id === id)
          if (summary) break
        }
      }
      if (!summary) return undefined
      return {
        request: {
          ...summary,
          streamCloseMs: null,
          prefillMs: null,
          decodeMs: null,
          firstOutputMs: null,
          outputSpanMs: null,
          routingRuleId: null,
          routingRequestedModel: null,
          routingRejectReason: null,
        },
        prevId: null,
        nextId: null,
      }
    },
  })
}

export function useUpstreamCredentials(): UseQueryResult<UpstreamCredentialListResponse> {
  return useQuery({
    queryKey: qk.upstreamCredentials,
    queryFn: () => api.listUpstreamCredentials(),
  })
}

// ---- optimistic model state ----

const pendingLoads = new Set<string>()
const pendingUnloads = new Set<string>()

function mergeModelTransitions(models: Array<ApiModel>): Array<ApiModel> {
  return models.map((m) => {
    if (pendingLoads.has(m.id)) {
      if (m.running) {
        pendingLoads.delete(m.id)
        return m
      }
      return { ...m, running: true, state: 'loading' }
    }
    if (pendingUnloads.has(m.id)) {
      if (!m.running) {
        pendingUnloads.delete(m.id)
        return m
      }
      return { ...m, state: 'stopping' }
    }
    return m
  })
}

export function useLoadModel(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.loadModel(id),
    onMutate: (id) => {
      pendingLoads.add(id)
      qc.setQueryData<Array<ApiModel>>(qk.models, (old) => old && mergeModelTransitions(old))
    },
    onSuccess: (_data, id) => {
      toast.success(`Loaded ${id}`)
      pendingLoads.delete(id)
      invalidateKeys(qc, [qk.models])
    },
    onError: (e, id) => {
      pendingLoads.delete(id)
      invalidateKeys(qc, [qk.models])
      toastMutationError('Load failed', e)
    },
  })
}

export function useUnloadModel(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.unloadModel(id),
    onMutate: (id) => {
      pendingUnloads.add(id)
      qc.setQueryData<Array<ApiModel>>(qk.models, (old) => old && mergeModelTransitions(old))
    },
    onSuccess: (_data, id) => {
      toast.success(`Unloaded ${id}`)
      pendingUnloads.delete(id)
      invalidateKeys(qc, [qk.models])
    },
    onError: (e, id) => {
      pendingUnloads.delete(id)
      invalidateKeys(qc, [qk.models])
      toastMutationError('Unload failed', e)
    },
  })
}

export function useSetInferencePaused(): UseMutationResult<{ paused: boolean }, Error, boolean> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (paused: boolean) => api.setInferencePaused(paused),
    onSuccess: ({ paused }) => {
      toast.success(paused ? 'Inference paused, all models unloaded' : 'Inference resumed')
      invalidateKeys(qc, [qk.health, qk.models])
    },
    onError: (e, paused) => {
      invalidateKeys(qc, [qk.health])
      toastMutationError(paused ? 'Pause failed' : 'Resume failed', e)
    },
  })
}

export function useUnloadAll(): UseMutationResult<{ ok: true }, Error, void> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.unloadAll(),
    onMutate: () => {
      const prev = qc.getQueryData<Array<ApiModel>>(qk.models)
      prev?.forEach((m) => {
        if (m.running) pendingUnloads.add(m.id)
      })
      qc.setQueryData<Array<ApiModel>>(qk.models, (old) => old && mergeModelTransitions(old))
    },
    onSuccess: () => {
      toast.success('Unloaded all models')
      pendingUnloads.clear()
      invalidateKeys(qc, [qk.models])
    },
    onError: (e) => {
      pendingUnloads.clear()
      invalidateKeys(qc, [qk.models])
      toastMutationError('Unload-all failed', e)
    },
  })
}

export function useKeyDetail(id: string): UseQueryResult<ApiKeyDetail> {
  return useQuery({
    queryKey: qk.keyDetail(id),
    queryFn: () => api.getKeyDetail(id),
    refetchInterval: POLL_MS,
  })
}

export function useApiKeys({ refreshUsage = false } = {}): UseQueryResult<Array<ApiKeyItem>> {
  return useQuery({
    queryKey: qk.keys,
    queryFn: () => api.listKeys().then((r) => r.keys),
    refetchInterval: refreshUsage ? FALLBACK_POLL_MS : false,
    // Relative times age even when the server returns the same timestamps.
    notifyOnChangeProps: refreshUsage ? 'all' : undefined,
  })
}

export function useCreateApiKey(): UseMutationResult<ApiKeyCreated, Error, CreateApiKeyBody> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateApiKeyBody) => api.createKey(body),
    onSuccess: () => {
      invalidateKeys(qc, [qk.keys])
    },
    onError: (e) => {
      toastMutationError('Failed to create key', e)
    },
  })
}

export function useRenameApiKey(): UseMutationResult<{ ok: true }, Error, { id: string; name: string }> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.renameKey(id, name),
    onSuccess: () => {
      invalidateRequestKeyNames(qc)
    },
    onError: (e) => {
      toastMutationError('Rename failed', e)
    },
  })
}

export function useUpdateKeyModels(): UseMutationResult<
  { ok: true },
  Error,
  { id: string; modelAccessMode: ModelAccessMode; allowedModels: Array<string> }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      modelAccessMode,
      allowedModels,
    }: {
      id: string
      modelAccessMode: ModelAccessMode
      allowedModels: Array<string>
    }) => api.updateKeyModels(id, modelAccessMode, allowedModels),
    onSuccess: (_data, { id }) => {
      invalidateKeys(qc, [qk.keys, qk.keyDetail(id)])
    },
    onError: (e) => {
      toastMutationError('Failed to update models', e)
    },
  })
}

export function useUpdateKeyMcpRelays(): UseMutationResult<
  { ok: true },
  Error,
  { id: string; allowedMcpRelays: Array<string> }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, allowedMcpRelays }: { id: string; allowedMcpRelays: Array<string> }) =>
      api.updateKeyMcpRelays(id, allowedMcpRelays),
    onSuccess: (_data, { id }) => {
      invalidateKeys(qc, [qk.keys, qk.keyDetail(id)])
    },
    onError: (e) => {
      toastMutationError('Failed to update MCP relay access', e)
    },
  })
}

export function useUpdateKeySystemPrompt(): UseMutationResult<
  { ok: true },
  Error,
  { id: string; systemPrompt: string | null }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, systemPrompt }: { id: string; systemPrompt: string | null }) =>
      api.updateKeySystemPrompt(id, systemPrompt),
    onSuccess: (_data, { id }) => {
      invalidateKeys(qc, [qk.keys, qk.keyDetail(id)])
    },
    onError: (e) => {
      toastMutationError('Failed to update system prompt', e)
    },
  })
}

export function useRevokeApiKey(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.revokeKey(id),
    onSuccess: () => {
      toast.success('API key revoked')
      invalidateKeys(qc, [qk.keys])
    },
    onError: (e) => {
      toastMutationError('Revoke failed', e)
    },
  })
}

export function useRotateApiKey(): UseMutationResult<ApiKeyCreated, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.rotateKey(id),
    onSuccess: (_data, id) => {
      toast.success('API key rotated')
      invalidateKeys(qc, [qk.keys, qk.keyDetail(id)])
    },
    onError: (e) => {
      toastMutationError('Rotate failed', e)
    },
  })
}

export function useDeleteApiKey(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.deleteKey(id),
    onSuccess: () => {
      toast.success('API key deleted')
      invalidateRequestKeyNames(qc)
    },
    onError: (e) => {
      toastMutationError('Delete failed', e)
    },
  })
}

export function useRoutingRules(): UseQueryResult<Array<RoutingRule>> {
  return useQuery({
    queryKey: qk.routingRules,
    queryFn: () => api.listRoutingRules().then((r) => r.rules),
  })
}

export function useMcpRelays(): UseQueryResult<Array<McpRelay>> {
  return useQuery({
    queryKey: qk.mcpRelays,
    queryFn: () => api.listMcpRelays().then((r) => r.relays),
  })
}

export function useCreateRoutingRule(): UseMutationResult<RoutingRule, Error, CreateRoutingRuleBody> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.createRoutingRule(body),
    onSuccess: () => {
      invalidateKeys(qc, [qk.routingRules])
    },
    onError: (e) => {
      toastMutationError('Failed to create routing rule', e)
    },
  })
}

export function useCreateUpstreamCredential(): UseMutationResult<
  UpstreamCredential,
  Error,
  CreateUpstreamCredentialBody
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.createUpstreamCredential(body),
    onSuccess: () => {
      toast.success('Upstream credential created')
      invalidateKeys(qc, [qk.upstreamCredentials])
    },
    onError: (e) => {
      toastMutationError('Failed to create upstream credential', e)
    },
  })
}

export function useCreateMcpRelay(): UseMutationResult<McpRelay, Error, CreateMcpRelayBody> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.createMcpRelay(body),
    onSuccess: () => {
      toast.success('MCP relay created')
      invalidateKeys(qc, [qk.mcpRelays])
    },
    onError: (e) => {
      toastMutationError('Failed to create MCP relay', e)
    },
  })
}

export function useDeleteMcpRelay(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id) => api.deleteMcpRelay(id),
    onSuccess: () => {
      toast.success('MCP relay deleted')
      invalidateKeys(qc, [qk.mcpRelays])
    },
    onError: (e) => {
      toastMutationError('Failed to delete MCP relay', e)
    },
  })
}

export function useDeleteUpstreamCredential(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id) => api.deleteUpstreamCredential(id),
    onSuccess: () => {
      toast.success('Upstream credential deleted')
      invalidateKeys(qc, [qk.upstreamCredentials])
    },
    onError: (e) => {
      toastMutationError('Failed to delete upstream credential', e)
    },
  })
}

export function useUpdateRoutingRule(): UseMutationResult<
  RoutingRule,
  Error,
  { id: string; body: UpdateRoutingRuleBody }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }) => api.updateRoutingRule(id, body),
    onSuccess: () => {
      invalidateKeys(qc, [qk.routingRules])
    },
    onError: (e) => {
      toastMutationError('Failed to update routing rule', e)
    },
  })
}

export function useDeleteRoutingRule(): UseMutationResult<{ ok: true }, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id) => api.deleteRoutingRule(id),
    onSuccess: () => {
      invalidateKeys(qc, [qk.routingRules])
    },
    onError: (e) => {
      toastMutationError('Failed to delete routing rule', e)
    },
  })
}

export function useReorderRoutingRules(): UseMutationResult<Array<RoutingRule>, Error, string[]> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (ids) => api.reorderRoutingRules(ids).then((r) => r.rules),
    onSuccess: (rules) => {
      qc.setQueryData<Array<RoutingRule>>(qk.routingRules, rules)
      invalidateKeys(qc, [qk.routingRules])
    },
    onError: (e) => {
      toastMutationError('Failed to reorder routing rules', e)
    },
  })
}

export function useAttributionSettings(): UseQueryResult<AttributionSettings> {
  return useQuery({
    queryKey: qk.attributionSettings,
    queryFn: () => api.getAttributionSettings(),
  })
}

export function usePrivacySettings(): UseQueryResult<PrivacySettings> {
  return useQuery({
    queryKey: qk.privacySettings,
    queryFn: () => api.getPrivacySettings(),
  })
}

export function useUpdateAttributionSettings(): UseMutationResult<
  AttributionSettings,
  Error,
  UpdateAttributionSettingsBody
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.updateAttributionSettings(body),
    onSuccess: (settings) => {
      qc.setQueryData(qk.attributionSettings, settings)
      invalidateKeys(qc, [qk.attributionSettings])
      toast.success('Attribution settings updated')
    },
    onError: (e) => {
      toastMutationError('Failed to update attribution settings', e)
    },
  })
}

export function useUpdatePrivacySettings(): UseMutationResult<PrivacySettings, Error, UpdatePrivacySettingsBody> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.updatePrivacySettings(body),
    onSuccess: (settings) => {
      qc.setQueryData(qk.privacySettings, settings)
      invalidateKeys(qc, [qk.privacySettings, qk.systemStatus])
      toast.success('Privacy settings updated')
    },
    onError: (e) => {
      toastMutationError('Failed to update privacy settings', e)
    },
  })
}

export function useSystemThresholds(): UseQueryResult<SystemThresholds> {
  return useQuery({
    queryKey: qk.systemThresholds,
    queryFn: () => api.getSystemThresholds(),
  })
}

export function useUpdateSystemThresholds(): UseMutationResult<SystemThresholds, Error, UpdateSystemThresholdsBody> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.updateSystemThresholds(body),
    onSuccess: (thresholds) => {
      qc.setQueryData(qk.systemThresholds, thresholds)
      toast.success('Thresholds updated')
    },
    onError: (e) => {
      toastMutationError('Failed to update thresholds', e)
    },
  })
}

export function useUsagePanelSettings(): UseQueryResult<UsagePanelSettings> {
  return useQuery({
    queryKey: qk.usagePanelSettings,
    queryFn: () => api.getUsagePanelSettings(),
  })
}

export function useUpdateUsagePanelSettings(): UseMutationResult<
  UsagePanelSettings,
  Error,
  UpdateUsagePanelSettingsBody
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.updateUsagePanelSettings(body),
    onSuccess: (settings) => {
      qc.setQueryData(qk.usagePanelSettings, settings)
      invalidateKeys(qc, [qk.usage])
      toast.success('Usage panels updated')
    },
    onError: (e) => {
      toastMutationError('Failed to update usage panels', e)
    },
  })
}

export function usePruneRequestLogs(): UseMutationResult<unknown, Error, void> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.pruneRequestLogs(),
    onSuccess: () => {
      // Also refresh the initiating tab if its event stream was offline.
      refreshPrunedRequests(qc)
      invalidateKeys(qc, [qk.network])
      toast.success('Request log retention applied')
    },
    onError: (e) => {
      toastMutationError('Failed to prune request logs', e)
    },
  })
}

export function useCheckpointDatabase() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.checkpointDatabase(),
    onSuccess: () => {
      invalidateKeys(qc, [qk.systemStatus])
      toast.success('Database checkpoint complete')
    },
    onError: (e) => toastMutationError('Failed to checkpoint database', e),
  })
}

export function useCompactDatabase() {
  const qc = useQueryClient()
  const mutation = useMutation({
    mutationFn: () => api.compactDatabase(),
    onSuccess: () => {
      invalidateKeys(qc, [qk.systemStatus])
      toast.success('Database compacted')
    },
    onError: (e) => {
      toastMutationError('Failed to compact database', e)
    },
  })
  return {
    isPending: mutation.isPending,
    confirmCompact: () => {
      if (
        window.confirm(
          'Compact the database and enable incremental vacuum? This rewrites the database and pauses the proxy and dashboard. Check free disk space and back up first.',
        )
      )
        mutation.mutate()
    },
  }
}

/** Rolling timeframes keep moving, so their queries poll; fixed ranges only refresh on SSE. */
function networkPollInterval(filters: NetworkQuery) {
  return filters.timeframe && filters.timeframe !== 'all' && filters.timeframe !== 'custom' ? FALLBACK_POLL_MS : false
}

export function useNetworkConnections(filters: NetworkQuery, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...qk.networkList, filters],
    queryFn: ({ pageParam, signal }) =>
      api.networkConnections(filters, { cursor: pageParam, limit: NETWORK_PAGE_SIZE, includeTotal: false }, { signal }),
    enabled,
    refetchInterval: networkPollInterval(filters),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: NetworkConnectionsPage) => last.nextCursor ?? undefined,
  })
}

export function useNetworkSummary(filters: NetworkQuery, enabled = true): UseQueryResult<NetworkSummary> {
  return useQuery({
    queryKey: [...qk.networkSummary, filters],
    queryFn: ({ signal }) => api.networkSummary(filters, { signal }),
    enabled,
    refetchInterval: networkPollInterval(filters),
    placeholderData: (previous) => previous,
  })
}

/** Up to `limit` rows for the drawer's related list; the first page also carries the full match count. */
export function useNetworkRelated(filters: NetworkQuery | null, limit = 6): UseQueryResult<NetworkConnectionsPage> {
  return useQuery({
    queryKey: [...qk.networkRelated, filters, limit],
    queryFn: ({ signal }) => api.networkConnections(filters as NetworkQuery, { limit }, { signal, priority: 'low' }),
    enabled: filters !== null,
    refetchInterval: filters ? networkPollInterval(filters) : false,
  })
}

export function useNetworkConnection(
  id: string | undefined,
  listed?: NetworkConnection,
): UseQueryResult<NetworkConnection> {
  return useQuery({
    queryKey: qk.networkConnection(id ?? ''),
    queryFn: ({ signal }) => api.networkConnection(id as string, { signal }),
    // Keep an inspected row visible while the main list reloads after a filter change.
    initialData: listed,
    enabled: !!id && !listed,
    retry: false,
  })
}

export function useNetworkProxySettings(): UseQueryResult<NetworkProxySettingsResponse> {
  return useQuery({
    queryKey: qk.networkProxySettings,
    queryFn: () => api.getNetworkProxySettings(),
  })
}

export function useUpdateNetworkProxySettings(): UseMutationResult<
  NetworkProxySettingsResponse,
  Error,
  UpdateNetworkProxySettingsBody
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => api.updateNetworkProxySettings(body),
    onSuccess: (settings) => {
      qc.setQueryData(qk.networkProxySettings, settings)
      void qc.invalidateQueries({ queryKey: qk.network })
      toast.success('Network proxy settings updated')
    },
    onError: (e) => {
      toastMutationError('Failed to update network proxy settings', e)
    },
  })
}
