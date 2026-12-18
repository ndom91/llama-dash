import { RequestContextSchema } from './schemas/request-context'
import * as v from 'valibot'
import { requestApiTimeFilter } from './request-timeframe'
import { isSetFilterActive, type SetFilter } from './request-filters'
import { clearShellContext } from './shell-context-cache'
import { JsonValidatorCache } from './json-validator-cache'
import type { BaseIssue, BaseSchema, InferOutput } from 'valibot'
import { ArticleExtractResponseSchema } from './schemas/article'
import {
  ApiKeyCreatedSchema,
  ApiKeyListResponseSchema,
  type CreateApiKeyBodySchema,
  KeyDetailResponseSchema,
} from './schemas/api-key'
import type { ModelAccessMode } from './schemas/api-key'
import { type CreateMcpRelayBody, McpRelayListResponseSchema, McpRelaySchema } from './schemas/mcp-relay'
import {
  type CreateRoutingRuleBody,
  RoutingRuleListResponseSchema,
  RoutingRuleSchema,
  type UpdateRoutingRuleBody,
} from './schemas/routing-rule'
import {
  type CreateUpstreamCredentialBody,
  UpstreamCredentialListResponseSchema,
  UpstreamCredentialSchema,
} from './schemas/upstream-credential'
import {
  AttributionSettingsSchema,
  PrivacySettingsSchema,
  type UpdateAttributionSettingsBody,
  type UpdatePrivacySettingsBody,
} from './schemas/settings'
import {
  ApiSystemStatusSchema,
  ApiSystemTelemetrySchema,
  LoginMetaSchema,
  type SystemTelemetryRange,
} from './schemas/system'
import {
  NetworkConnectionSchema,
  NetworkConnectionsPageSchema,
  NetworkProxySettingsResponseSchema,
  NetworkSummarySchema,
  type UpdateNetworkProxySettingsBody,
} from './schemas/network'
import type { NetworkQuery } from './network-query'
import { SystemThresholdsSchema, type UpdateSystemThresholdsBody } from './schemas/system-thresholds'
import { ApiConfigReadSchema, ApiConfigSaveResultSchema, ApiConfigValidationSchema } from './schemas/config'
import { GpuSnapshotSchema } from './schemas/gpu'
import { ApiHealthSchema, InferencePauseResponseSchema } from './schemas/health'
import {
  ModelActivityResponseSchema,
  ModelDetailResponseSchema,
  ModelReasoningEffortSchema,
  ModelsResponseSchema,
  ModelTimelineResponseSchema,
} from './schemas/model'
import {
  HistogramResponseSchema,
  ApiRequestStatsSchema,
  RequestMetadataResponseSchema,
  RequestFilterCountsSchema,
  RequestFilterOptionsSchema,
  RequestPayloadsSchema,
  RequestsListResponseSchema,
  RequestCountResponseSchema,
  RequestSessionSchema,
} from './schemas/request'
import {
  ApiUsageReportSchema,
  ApiUsageSummarySchema,
  type UpdateUsagePanelSettingsBody,
  type UsagePeriodDays,
  UsagePanelSettingsSchema,
} from './schemas/usage'

export type {
  ApiModel,
  ApiModelActivity,
  ApiModelActivityEntry,
  ApiModelActivityTick,
  ApiModelDetail,
  ApiModelEvent,
  ApiModelKeyBreakdown,
  ApiModelStats,
} from './schemas/model'
export type {
  ApiRequest,
  ApiRequestDetail,
  ApiRequestStats,
  ApiHistogramBucket,
} from './schemas/request'
export type {
  ApiGpuInfo,
  ApiGpuSnapshot,
} from './schemas/gpu'
export type { ApiHealth } from './schemas/health'
export type {
  ApiConfigRead,
  ApiConfigValidation,
  ApiConfigSaveResult,
} from './schemas/config'
export type {
  ApiKeyItem,
  ApiKeyCreated,
  ApiKeyDetail,
  ApiKeyStats,
  ApiKeyModelBreakdown,
  ModelAccessMode,
} from './schemas/api-key'
export type { McpRelay } from './schemas/mcp-relay'
export type { RoutingRule, RoutingMatch, RoutingAction } from './schemas/routing-rule'
export type { UpstreamCredential } from './schemas/upstream-credential'
export type { AttributionSettings, PrivacySettings } from './schemas/settings'
export type { ApiSystemStatus, LoginMeta } from './schemas/system'
export type { InferenceHardware } from './schemas/inference-hardware'
export type { ArticleExtractResponse } from './schemas/article'
export type {
  ApiUsageBreakdownRow,
  ApiUsageDay,
  ApiUsagePanel,
  ApiUsageReport,
  ApiUsageSummary,
  ApiUsageTotals,
  ApiUsageWindow,
  UpdateUsagePanelSettingsBody,
  UsageDimension,
  UsagePanelSettings,
  UsagePanels,
  UsagePeriodDays,
} from './schemas/usage'

type AnySchema = BaseSchema<unknown, unknown, BaseIssue<unknown>>
export type ApiFetchOptions = Pick<RequestInit, 'signal' | 'priority'>

const jsonCache = new JsonValidatorCache()

async function readJsonResponse<T extends AnySchema>(res: Response, schema: T) {
  if (!res.ok) {
    if (res.status === 401) {
      clearShellContext()
      jsonCache.clear()
    }
    const body = await res.text().catch(() => '')
    throw Object.assign(new Error(`${res.status} ${res.statusText}: ${body.slice(0, 200)}`), { status: res.status })
  }
  const text = await res.text()
  return { data: v.parse(schema, JSON.parse(text)), bytes: text.length * 2 }
}

const OkSchema = v.object({ ok: v.literal(true) })

async function getJson<T extends AnySchema>(
  url: string,
  schema: T,
  options: ApiFetchOptions = {},
): Promise<InferOutput<T>> {
  const cached = jsonCache.get(url, schema)
  const res = await fetch(url, { ...options, headers: cached?.etag ? { 'if-none-match': cached.etag } : undefined })
  if (res.status === 304 && cached) return cached.data
  if (!res.ok) jsonCache.delete(url)
  const { data, bytes } = await readJsonResponse(res, schema)
  const etag = res.headers.get('etag')
  if (etag && !res.headers.get('cache-control')?.includes('no-store')) jsonCache.set(url, schema, data, etag, bytes)
  else jsonCache.delete(url)
  return data
}

async function sendJson<T extends AnySchema>(
  url: string,
  schema: T,
  options: { method: string; body?: unknown },
): Promise<InferOutput<T>> {
  const response = await fetch(url, {
    method: options.method,
    headers: { 'content-type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const { data } = await readJsonResponse(response, schema)
  jsonCache.clear()
  return data
}

async function sendEmpty<T extends AnySchema>(url: string, schema: T, method: string): Promise<InferOutput<T>> {
  const { data } = await readJsonResponse(await fetch(url, { method }), schema)
  jsonCache.clear()
  return data
}

/**
 * Inclusions go in `name`, exclusions in `name_not`. A lone empty `name` means nothing is selected;
 * no param at all means the filter is off.
 */
function appendSetFilterParams(q: URLSearchParams, name: string, filter: SetFilter) {
  if (!isSetFilterActive(filter)) return
  const param = filter.mode === 'include' ? name : `${name}_not`
  if (filter.values.length === 0) q.append(param, '')
  for (const value of filter.values) q.append(param, value)
}

function requestFilterParams(f?: import('./request-query-data').RequestListQuery) {
  const q = new URLSearchParams()
  if (f) {
    for (const [key, filter] of [
      ['model', f.modelFilter],
      ['key', f.keyFilter],
      ['host', f.hostFilter],
      ['routing', f.routingFilter],
    ] as const)
      appendSetFilterParams(q, key, filter)
    for (const [key, value] of [
      ['q', f.search],
      ['client', f.clientFilter],
      ['endUser', f.endUserFilter],
      ['session', f.sessionFilter],
    ] as const)
      if (value) q.set(key, value)
    if (f.includeMcp) q.set('includeMcp', 'true')
    if (f.ranges?.length) q.set('ranges', JSON.stringify(f.ranges))
    const time = requestApiTimeFilter(f)
    if (time.timeframe) q.set('timeframe', time.timeframe)
    if (time.from !== undefined) q.set('from', String(time.from))
    if (time.to !== undefined) q.set('to', String(time.to))
    if (f.sortKey) q.set('sortKey', f.sortKey)
    if (f.sortDir) q.set('sortDir', f.sortDir)
    q.set('skipMcpCount', 'true')
  }
  return q
}

function networkFilterParams(f: NetworkQuery) {
  const q = new URLSearchParams()
  appendSetFilterParams(q, 'key', f.keyFilter)
  appendSetFilterParams(q, 'outcome', f.outcomeFilter)
  appendSetFilterParams(q, 'port', f.portFilter)
  appendSetFilterParams(q, 'targetHost', f.hostFilter)
  if (f.host) q.set('host', f.host)
  if (f.host && f.hostExact) q.set('hostExact', 'true')
  if (f.client) q.set('client', f.client)
  if (f.ranges?.length) q.set('ranges', JSON.stringify(f.ranges))
  const time = requestApiTimeFilter(f)
  if (time.timeframe) q.set('timeframe', time.timeframe)
  if (time.from !== undefined) q.set('from', String(time.from))
  if (time.to !== undefined) q.set('to', String(time.to))
  return q
}

export const api = {
  listModels: () => getJson('/api/models', ModelsResponseSchema),
  getModelDetail: (id: string, options: ApiFetchOptions = {}) =>
    getJson(`/api/models/${encodeURIComponent(id)}`, ModelDetailResponseSchema, options),
  getModelReasoningEffort: (id: string) =>
    getJson(`/api/models/${encodeURIComponent(id)}/reasoning-effort`, ModelReasoningEffortSchema),
  listRequests: (
    params: {
      limit?: number
      cursor?: string
      includeMcp?: boolean
      minutes?: number[]
      status?: 'ok' | 'err'
      filters?: import('./request-query-data').RequestListQuery
    } = {},
    options: ApiFetchOptions = {},
  ) => {
    const q = requestFilterParams(params.filters)
    if (params.limit != null) q.set('limit', String(params.limit))
    if (params.cursor != null) q.set('cursor', params.cursor)
    if (params.includeMcp) q.set('includeMcp', 'true')
    if (params.minutes?.length) q.set('minutes', params.minutes.join(','))
    if (params.status) q.set('status', params.status)
    const suffix = q.toString() ? `?${q.toString()}` : ''
    return getJson(`/api/requests${suffix}`, RequestsListResponseSchema, { priority: 'high', ...options })
  },
  requestCount: (
    filters: import('./request-query-data').RequestListQuery,
    status: 'all' | 'ok' | 'err',
    options: ApiFetchOptions = {},
  ) => {
    const q = requestFilterParams(filters)
    if (status !== 'all') q.set('status', status)
    return getJson(`/api/requests/count?${q}`, RequestCountResponseSchema, { priority: 'low', ...options })
  },
  requestFilterOptions: (options: ApiFetchOptions = {}) =>
    getJson('/api/requests/filter-options', RequestFilterOptionsSchema, options),
  requestFilterCounts: (
    filters: import('./request-timeframe').RequestTimeFilter & { includeMcp: boolean },
    options: ApiFetchOptions = {},
  ) => {
    const q = new URLSearchParams()
    const time = requestApiTimeFilter(filters)
    if (time.timeframe) q.set('timeframe', time.timeframe)
    if (time.from !== undefined) q.set('from', String(time.from))
    if (time.to !== undefined) q.set('to', String(time.to))
    if (filters.includeMcp) q.set('includeMcp', 'true')
    return getJson(`/api/requests/filter-counts?${q}`, RequestFilterCountsSchema, { priority: 'low', ...options })
  },
  getRequestSession: (
    id: string,
    cursor?: string,
    options: ApiFetchOptions = {},
    order: 'asc' | 'desc' = 'asc',
    limit?: number,
  ) => {
    const params = new URLSearchParams()
    if (cursor) params.set('cursor', cursor)
    if (order === 'desc') params.set('order', order)
    if (limit != null) params.set('limit', String(limit))
    const query = params.toString()
    return getJson(`/api/requests/${encodeURIComponent(id)}/session${query ? `?${query}` : ''}`, RequestSessionSchema, {
      priority: 'high',
      ...options,
    })
  },
  getRequestMetadata: (id: string, options: ApiFetchOptions = {}) =>
    getJson(`/api/requests/${id}/metadata`, RequestMetadataResponseSchema, { priority: 'high', ...options }),
  getRequestContext: (id: string, options: ApiFetchOptions = {}) =>
    getJson(`/api/requests/${id}/context`, RequestContextSchema, options),
  getRequestPayloads: (id: string, options: ApiFetchOptions = {}) =>
    getJson(`/api/requests/${id}/payloads`, RequestPayloadsSchema, { priority: 'high', ...options }),
  loadModel: (id: string) => sendEmpty(`/api/models/${encodeURIComponent(id)}/load`, OkSchema, 'POST'),
  unloadModel: (id: string) => sendEmpty(`/api/models/${encodeURIComponent(id)}/unload`, OkSchema, 'POST'),
  unloadAll: () => sendEmpty('/api/models/unload', OkSchema, 'POST'),
  setInferencePaused: (paused: boolean) =>
    sendEmpty(`/api/models/${paused ? 'pause' : 'resume'}`, InferencePauseResponseSchema, 'POST'),
  getConfig: () => getJson('/api/config', ApiConfigReadSchema),
  saveConfig: (content: string, modifiedAt: number) =>
    sendJson('/api/config', ApiConfigSaveResultSchema, { method: 'PUT', body: { content, modifiedAt } }),
  validateConfig: (content: string) =>
    sendJson('/api/config/validate', ApiConfigValidationSchema, { method: 'POST', body: { content } }),
  health: (options: ApiFetchOptions = {}) => getJson('/api/health', ApiHealthSchema, { priority: 'low', ...options }),
  loginMeta: () => getJson('/api/login-meta', LoginMetaSchema),
  systemStatus: (options: ApiFetchOptions = {}) =>
    getJson('/api/system', ApiSystemStatusSchema, { priority: 'low', ...options }),
  systemTelemetry: (range: SystemTelemetryRange, options: ApiFetchOptions = {}) =>
    getJson(`/api/system/telemetry?range=${range}`, ApiSystemTelemetrySchema, { priority: 'low', ...options }),
  requestStats: (options: ApiFetchOptions = {}) =>
    getJson('/api/requests/stats', ApiRequestStatsSchema, { priority: 'low', ...options }),
  modelTimeline: (windowMs?: number, options: ApiFetchOptions = {}) => {
    const q = windowMs != null ? `?window=${windowMs}` : ''
    return getJson(`/api/model-timeline${q}`, ModelTimelineResponseSchema, { priority: 'low', ...options })
  },
  modelActivity: (windowMs: number, options: ApiFetchOptions = {}) =>
    getJson(`/api/model-activity?window=${windowMs}`, ModelActivityResponseSchema, { priority: 'low', ...options }),
  gpu: (options: ApiFetchOptions = {}) => getJson('/api/gpu', GpuSnapshotSchema, { priority: 'low', ...options }),
  usage: (days: UsagePeriodDays, options: ApiFetchOptions = {}) =>
    getJson(`/api/usage?days=${days}`, ApiUsageReportSchema, options),
  usageSummary: (options: ApiFetchOptions = {}) => getJson('/api/usage/summary', ApiUsageSummarySchema, options),
  networkConnections: (
    f: NetworkQuery,
    page: { cursor?: string; limit?: number; includeTotal?: boolean } = {},
    options: ApiFetchOptions = {},
  ) => {
    const q = networkFilterParams(f)
    if (page.includeTotal === false) q.set('includeTotal', 'false')
    if (page.cursor) q.set('cursor', page.cursor)
    if (page.limit) q.set('limit', String(page.limit))
    return getJson(`/api/network-connections?${q}`, NetworkConnectionsPageSchema, { priority: 'high', ...options })
  },
  networkConnection: (id: string, options: ApiFetchOptions = {}) =>
    getJson(`/api/network-connections/${encodeURIComponent(id)}`, NetworkConnectionSchema, options),
  networkSummary: (f: NetworkQuery, options: ApiFetchOptions = {}) =>
    getJson(`/api/network-connections/summary?${networkFilterParams(f)}`, NetworkSummarySchema, options),
  getNetworkProxySettings: () => getJson('/api/settings/network-proxy', NetworkProxySettingsResponseSchema),
  updateNetworkProxySettings: (body: UpdateNetworkProxySettingsBody) =>
    sendJson('/api/settings/network-proxy', NetworkProxySettingsResponseSchema, { method: 'PATCH', body }),
  getSystemThresholds: () => getJson('/api/settings/system-thresholds', SystemThresholdsSchema),
  updateSystemThresholds: (body: UpdateSystemThresholdsBody) =>
    sendJson('/api/settings/system-thresholds', SystemThresholdsSchema, { method: 'PATCH', body }),
  getUsagePanelSettings: () => getJson('/api/settings/usage', UsagePanelSettingsSchema),
  updateUsagePanelSettings: (body: UpdateUsagePanelSettingsBody) =>
    sendJson('/api/settings/usage', UsagePanelSettingsSchema, { method: 'PATCH', body }),
  requestHistogram: (
    params: {
      window?: number
      bucket?: number
      filters?: import('./request-query-data').RequestListQuery
      status?: 'ok' | 'err'
    } = {},
    options: ApiFetchOptions = {},
  ) => {
    const q = requestFilterParams(params.filters)
    if (params.status) q.set('status', params.status)
    if (params.window != null) q.set('window', String(params.window))
    if (params.bucket != null) q.set('bucket', String(params.bucket))
    const suffix = q.toString() ? `?${q.toString()}` : ''
    return getJson(`/api/requests/histogram${suffix}`, HistogramResponseSchema, { priority: 'low', ...options })
  },
  getKeyDetail: (id: string) => getJson(`/api/keys/${id}`, KeyDetailResponseSchema),
  listKeys: () => getJson('/api/keys', ApiKeyListResponseSchema),
  createKey: (body: v.InferInput<typeof CreateApiKeyBodySchema>) =>
    sendJson('/api/keys', ApiKeyCreatedSchema, { method: 'POST', body }),
  renameKey: (id: string, name: string) => sendJson(`/api/keys/${id}`, OkSchema, { method: 'PATCH', body: { name } }),
  updateKeyModels: (id: string, modelAccessMode: ModelAccessMode, allowedModels: Array<string>) =>
    sendJson(`/api/keys/${id}`, OkSchema, { method: 'PATCH', body: { modelAccessMode, allowedModels } }),
  updateKeyMcpRelays: (id: string, allowedMcpRelays: Array<string>) =>
    sendJson(`/api/keys/${id}`, OkSchema, { method: 'PATCH', body: { allowedMcpRelays } }),
  updateKeySystemPrompt: (id: string, systemPrompt: string | null) =>
    sendJson(`/api/keys/${id}`, OkSchema, { method: 'PATCH', body: { systemPrompt } }),
  rotateKey: (id: string) => sendEmpty(`/api/keys/${id}/rotate`, ApiKeyCreatedSchema, 'POST'),
  revokeKey: (id: string) => sendEmpty(`/api/keys/${id}/revoke`, OkSchema, 'POST'),
  deleteKey: (id: string) => sendEmpty(`/api/keys/${id}`, OkSchema, 'DELETE'),
  listRoutingRules: () => getJson('/api/routing-rules', RoutingRuleListResponseSchema),
  listUpstreamCredentials: () => getJson('/api/upstream-credentials', UpstreamCredentialListResponseSchema),
  listMcpRelays: () => getJson('/api/mcp-relays', McpRelayListResponseSchema),
  createMcpRelay: (body: CreateMcpRelayBody) => sendJson('/api/mcp-relays', McpRelaySchema, { method: 'POST', body }),
  deleteMcpRelay: (id: string) => sendEmpty(`/api/mcp-relays/${id}`, OkSchema, 'DELETE'),
  createUpstreamCredential: (body: CreateUpstreamCredentialBody) =>
    sendJson('/api/upstream-credentials', UpstreamCredentialSchema, { method: 'POST', body }),
  deleteUpstreamCredential: (id: string) => sendEmpty(`/api/upstream-credentials/${id}`, OkSchema, 'DELETE'),
  createRoutingRule: (body: CreateRoutingRuleBody) =>
    sendJson('/api/routing-rules', RoutingRuleSchema, { method: 'POST', body }),
  updateRoutingRule: (id: string, body: UpdateRoutingRuleBody) =>
    sendJson(`/api/routing-rules/${id}`, RoutingRuleSchema, { method: 'PATCH', body }),
  deleteRoutingRule: (id: string) => sendEmpty(`/api/routing-rules/${id}`, OkSchema, 'DELETE'),
  reorderRoutingRules: (ids: string[]) =>
    sendJson('/api/routing-rules/reorder', RoutingRuleListResponseSchema, { method: 'POST', body: { ids } }),
  getAttributionSettings: () => getJson('/api/settings/attribution', AttributionSettingsSchema),
  updateAttributionSettings: (body: UpdateAttributionSettingsBody) =>
    sendJson('/api/settings/attribution', AttributionSettingsSchema, { method: 'PATCH', body }),
  getPrivacySettings: () => getJson('/api/settings/privacy', PrivacySettingsSchema),
  updatePrivacySettings: (body: UpdatePrivacySettingsBody) =>
    sendJson('/api/settings/privacy', PrivacySettingsSchema, { method: 'PATCH', body }),
  pruneRequestLogs: () => sendJson('/api/system/request-logs/prune', v.any(), { method: 'POST', body: {} }),
  checkpointDatabase: () => sendJson('/api/system/database/checkpoint', OkSchema, { method: 'POST', body: {} }),
  compactDatabase: () => sendJson('/api/system/database/compact', OkSchema, { method: 'POST', body: {} }),
  extractArticle: (url: string) =>
    sendJson('/api/playground/article-extract', ArticleExtractResponseSchema, { method: 'POST', body: { url } }),
}
