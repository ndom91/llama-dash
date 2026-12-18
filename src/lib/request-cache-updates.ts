import type { InfiniteData, Query, QueryClient } from '@tanstack/react-query'
import type { InferOutput } from 'valibot'
import type { RequestContext } from './schemas/request-context'
import { qk } from './query-keys'
import { applyRequestFilters, isMcpRelayRequest } from './request-filters'
import type { RequestListQuery } from './request-query-data'
import { REQUESTS_PAGE_SIZE, type RequestsList } from './request-query-data'
import { compareRequests, requestCursor } from './request-sort'
import { requestMatchesIntervals, requestMatchesTimeframe } from './request-timeframe'
import type {
  ApiRequest,
  RequestFilterOptionsSchema,
  RequestPayloadsSchema,
  RequestSessionSchema,
} from './schemas/request'

type SessionPage = InferOutput<typeof RequestSessionSchema>

export function refreshPrunedRequests(client: QueryClient, changes?: { metadata: boolean; ids: string[] | null }) {
  const ids = changes?.ids ? new Set(changes.ids) : null
  // Reset drops expired data immediately and restarts active transcripts at
  // page one. Invalidating an infinite query would reload every stored page.
  void client.resetQueries({
    queryKey: qk.requestPayloadsRoot,
    predicate: (query) => {
      if (!ids || query.state.fetchStatus === 'fetching') return true
      const [, kind, anchor] = query.queryKey
      if (anchor === undefined) return ids.has(String(kind))
      if (ids.has(String(anchor))) return true
      const data = query.state.data
      if (kind === 'tool-result') {
        return ids.has(String(query.queryKey[3])) || (!!data && ids.has((data as { sourceId: string }).sourceId))
      }
      if (kind === 'rail')
        return !data || Boolean((data as RequestContext).related?.rows.some((row) => ids.has(row.id)))
      if (kind === 'title') return true
      if (kind === 'context') return !data || ids.has((data as { id: string }).id)
      if (kind !== 'session') return false
      return (
        !data ||
        (data as InfiniteData<SessionPage>).pages.some(
          (page) =>
            (page.olderContext && ids.has(page.olderContext.id)) || page.requests.some((row) => ids.has(row.id)),
        )
      )
    },
  })
  if (changes?.metadata !== false) {
    void client.invalidateQueries({ queryKey: qk.requests })
    void client.invalidateQueries({ queryKey: qk.keys })
    void client.invalidateQueries({ queryKey: qk.models })
  }
  void client.invalidateQueries({ queryKey: qk.systemStatus })
}

export function trimInactiveRequestPayloads(client: QueryClient) {
  const queries = client
    .getQueryCache()
    .findAll({ queryKey: qk.requestPayloadsRoot })
    .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt)
  const size = (data: unknown) =>
    Object.values((data ?? {}) as Partial<InferOutput<typeof RequestPayloadsSchema>>).reduce(
      (bytes, value) => bytes + (value?.length ?? 0) * 2,
      0,
    )
  const queryBytes = (query: Query) => {
    const data = query.state.data
    if (!data) return 0
    if (query.queryKey.length === 2) return size(data)
    switch (query.queryKey[1]) {
      case 'session':
        return (data as InfiniteData<SessionPage>).pages.reduce(
          (total, page) =>
            total + size(page.olderContext?.payloads) + page.requests.reduce((sum, row) => sum + size(row.payloads), 0),
          0,
        )
      case 'context':
        return size((data as SessionPage['requests'][number]).payloads)
      case 'tool-result':
        return (data as { text: string }).text.length * 2
      case 'title':
        return (data as string).length * 2
      default:
        return size(data)
    }
  }
  let bytes = queries.reduce((total, query) => total + queryBytes(query), 0)
  let count = queries.length
  for (const query of queries) {
    if (bytes <= 16 * 1024 * 1024 && count <= 8) break
    if (query.getObserversCount() > 0) continue
    bytes -= queryBytes(query)
    count--
    client.removeQueries({ queryKey: query.queryKey, exact: true })
  }
}

function matchingRequests(batch: ApiRequest[], key: readonly unknown[], now: number) {
  const [, , minutes, status, filters] = key as [string, string, string?, string?, RequestListQuery?]
  const selected = minutes ? new Set(minutes.split(',').map(Number)) : null
  const matching = batch.filter((row) => {
    if (status === 'err' && row.statusCode < 400) return false
    if (status === 'ok' && (row.statusCode < 200 || row.statusCode >= 400)) return false
    if (selected && !selected.has(Math.floor(Date.parse(row.startedAt) / 60_000) * 60_000)) return false
    return (
      !filters ||
      ((filters.includeMcp || !isMcpRelayRequest(row)) &&
        requestMatchesTimeframe(row.startedAt, filters, now) &&
        requestMatchesIntervals(Date.parse(row.startedAt), filters.ranges))
    )
  })
  return filters ? applyRequestFilters(matching, { ...filters, statusFilter: 'all' }) : matching
}

function mergePages(old: RequestsList, incoming: ApiRequest[], sort: RequestListQuery | undefined, now: number) {
  const retained = old.pages
    .flatMap((page) => page.requests)
    .filter((row) => !sort || requestMatchesTimeframe(row.startedAt, sort, now))
  const rows = new Map(retained.map((row) => [row.id, row]))
  for (const row of incoming) if (!rows.has(row.id)) rows.set(row.id, row)
  const ordered = [...rows.values()].sort((a, b) => compareRequests(a, b, sort))
  const pages = old.pages.slice(0, Math.ceil(ordered.length / REQUESTS_PAGE_SIZE)).map((page, index) => {
    const offset = index * REQUESTS_PAGE_SIZE
    const requests = ordered.slice(offset, offset + REQUESTS_PAGE_SIZE)
    const hasMore = ordered.length > offset + REQUESTS_PAGE_SIZE || old.pages.at(-1)?.nextCursor
    return { ...page, requests, nextCursor: hasMore ? requestCursor(requests[requests.length - 1], sort) : null }
  })
  return {
    pages,
    pageParams: pages.map((_, index) => (index ? (pages[index - 1].nextCursor ?? undefined) : undefined)),
  }
}

type FilterOptions = InferOutput<typeof RequestFilterOptionsSchema>

function mergeOptions(old: FilterOptions, batch: ApiRequest[]) {
  const add = (values: string[], field: 'model' | 'keyName' | 'clientHost') => {
    const next = new Set(values)
    for (const row of batch) if (row[field]) next.add(row[field])
    return next.size === values.length ? values : [...next].sort()
  }
  const models = add(old.models, 'model')
  const keys = add(old.keys, 'keyName')
  const hosts = add(old.hosts, 'clientHost')
  if (models !== old.models || keys !== old.keys || hosts !== old.hosts) return { ...old, models, keys, hosts }
}

function mergeRecent(old: ApiRequest[], batch: ApiRequest[], limit: number, includeMcp: boolean) {
  const seen = new Set(old.map((row) => row.id))
  const added = []
  for (const row of batch) {
    if ((!includeMcp && isMcpRelayRequest(row)) || seen.has(row.id)) continue
    seen.add(row.id)
    added.push(row)
  }
  if (added.length) return [...added.reverse(), ...old].slice(0, limit)
}

const liveKinds = new Set<unknown>([
  qk.requestsList[1],
  qk.requestsFilteredList[1],
  qk.requestsRecentRoot[1],
  qk.requestFilterOptions[1],
])

export function updateRequestsListCache(client: QueryClient, batch: ApiRequest[]) {
  for (const query of client.getQueryCache().findAll({ queryKey: qk.requests })) {
    const key = query.queryKey
    const kind = key[1]
    if (!liveKinds.has(kind)) continue
    const apply = () => {
      if (!query.isActive() || query.state.status === 'error') return query.invalidate()
      if (kind === qk.requestFilterOptions[1]) {
        client.setQueryData<FilterOptions>(key, (old) => old && mergeOptions(old, batch))
      } else if (kind === qk.requestsRecentRoot[1]) {
        client.setQueryData<ApiRequest[]>(
          key,
          (old) => old && mergeRecent(old, batch, key[2] as number, key[3] === true),
        )
      } else {
        const now = Date.now()
        const incoming = matchingRequests(batch, key, now)
        if (!incoming.length) return
        client.setQueryData<RequestsList>(key, (old) => {
          if (old?.pages.length) return mergePages(old, incoming, key[4] as RequestListQuery | undefined, now)
        })
      }
    }
    // An in-flight page fetch would overwrite a synchronous cache edit.
    if (query.state.fetchStatus === 'fetching' && query.promise) void query.promise.then(apply, apply)
    else apply()
  }
}

export function invalidateRequestLists(client: QueryClient) {
  void client.invalidateQueries({ queryKey: qk.requestCount })
  void client.invalidateQueries({ queryKey: qk.requestHistogram })
  void client.invalidateQueries({ queryKey: qk.requestsList })
  void client.invalidateQueries({ queryKey: qk.requestsFilteredList })
  void client.invalidateQueries({ queryKey: qk.requestsRecentRoot })
}

export function invalidateRequestKeyNames(client: QueryClient) {
  invalidateRequestLists(client)
  void client.invalidateQueries({ queryKey: qk.requestFilterOptions })
  void client.invalidateQueries({ queryKey: qk.keys })
  void client.invalidateQueries({ queryKey: qk.network })
}

export function resyncLiveQueries(client: QueryClient) {
  invalidateRequestLists(client)
  for (const queryKey of [
    qk.network,
    qk.networkProxySettings,
    qk.models,
    qk.keys,
    qk.requestFilterOptions,
    qk.modelTimeline,
    qk.modelActivity,
    qk.systemStatus,
    qk.health,
    qk.gpu,
    qk.requestStats,
  ]) {
    void client.invalidateQueries({ queryKey })
  }
}
