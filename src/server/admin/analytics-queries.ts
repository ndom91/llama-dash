import { requestContextSnapshot } from './request-context-queries.ts'
import { requestCursor } from '../../lib/request-sort.ts'
import { sqliteDb } from '../db/index.ts'
import { getApiKeyNameMap } from './api-keys.ts'
import { modelAnalytics } from './model-queries.ts'
import { getModelTimeline, modelBuckets } from './model-events.ts'
import { readRequestMetrics } from './metrics-queries.ts'
import { getNetworkSummary, listNetworkConnections } from './network-connections.ts'
import {
  countRecentMcpRequests,
  countMatchingRequests,
  getFilteredRequestHistogram,
  getRequestHistogram,
  listRecentRequests,
  requestFilterCounts,
  sessionEntries,
  requestFilterOptions,
  type RequestSearchOptions,
} from './requests.ts'
import { getUsageReport, getUsageSummary } from './usage.ts'

function requestPage(filters: RequestSearchOptions, limit: number, skipMcpCount: boolean) {
  const rows = listRecentRequests({ ...filters, limit: limit + 1 })
  const mcpHiddenCount = skipMcpCount ? undefined : filters.includeMcp ? 0 : countRecentMcpRequests(filters)
  return {
    requests: rows.slice(0, limit),
    nextCursor: rows.length > limit ? requestCursor(rows[limit - 1], filters) : null,
    ...(mcpHiddenCount === undefined ? {} : { mcpHiddenCount }),
  }
}

// Only these reads cross the worker boundary. Route parsing and auth stay in the server.
export const queries = {
  requestContextSnapshot,
  requestPage,
  modelAnalytics,
  countMatchingRequests,
  getFilteredRequestHistogram,
  getRequestHistogram,
  requestFilterCounts,
  sessionEntries,
  requestFilterOptions,
  readRequestMetrics,
  getModelTimeline,
  modelBuckets,
  listNetworkConnections,
  getNetworkSummary,
  usage: (options: Omit<Parameters<typeof getUsageReport>[1], 'keyNames'>) =>
    getUsageReport(sqliteDb, { ...options, keyNames: getApiKeyNameMap() }),
  usageSummary: (retentionDays: number) => getUsageSummary(sqliteDb, { retentionDays }),
}

export type QueryName = keyof typeof queries
export type AnalyticsJob = { [K in QueryName]: { name: K; args: Parameters<(typeof queries)[K]> } }[QueryName]

export function executeQuery({ name, args }: AnalyticsJob) {
  return Reflect.apply(queries[name], undefined, args)
}
