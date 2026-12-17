import { InfiniteQueryObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { qk, REQUESTS_PAGE_SIZE } from './queries'
import { resyncLiveQueries, trimInactiveRequestPayloads, updateRequestsListCache } from './request-cache-updates'
import type { RequestsList, RequestsPage } from './request-query-data'
import type { ApiRequest } from './schemas/request'
import { ALL_SET_FILTER } from './request-filters'

const row = (n: number) => ({ id: `req_${String(n).padStart(6, '0')}`, requestClass: 'inference' }) as ApiRequest

function observeList(client: QueryClient, queryKey: readonly unknown[], initialData: RequestsList) {
  const observer = new QueryObserver(client, { queryKey, initialData, staleTime: Infinity })
  observer.subscribe(() => {})
}

it('deduplicates recent requests, respects MCP visibility and adds filter choices once per batch', () => {
  const client = new QueryClient()
  const recent = qk.requestsRecent(2)
  const options = qk.requestFilterOptions
  const stopRecent = new QueryObserver(client, {
    queryKey: recent,
    initialData: [row(1)],
    staleTime: Infinity,
  }).subscribe(() => {})
  const stopOptions = new QueryObserver(client, {
    queryKey: options,
    initialData: { models: ['z'], keys: [], hosts: [], systemKeys: [] },
    staleTime: Infinity,
  }).subscribe(() => {})
  const second = { ...row(2), model: 'a', keyName: 'local', clientHost: 'host' }
  updateRequestsListCache(client, [second, row(3), second, { ...row(4), requestClass: 'mcp_relay' }])
  expect(client.getQueryData(recent)).toEqual([row(3), second])
  expect(client.getQueryData(options)).toEqual({ models: ['a', 'z'], keys: ['local'], hosts: ['host'], systemKeys: [] })
  stopRecent()
  stopOptions()
  client.clear()
})

it('invalidates inactive lists and refetches them when reopened', async () => {
  const client = new QueryClient()
  const old = { pages: [{ requests: [row(1)], nextCursor: null }], pageParams: [undefined] }
  client.setQueryData(qk.requestsList, old)
  updateRequestsListCache(client, [row(2)])
  expect(client.getQueryState(qk.requestsList)?.isInvalidated).toBe(true)
  expect(client.getQueryData(qk.requestsList)).toBe(old)
  const fresh = { pages: [{ requests: [row(2), row(1)], nextCursor: null }], pageParams: [undefined] }
  const observer = new QueryObserver(client, {
    queryKey: qk.requestsList,
    queryFn: async () => fresh,
    staleTime: Infinity,
  })
  const unsubscribe = observer.subscribe(() => {})
  await client.getQueryCache().find({ queryKey: qk.requestsList })?.promise
  expect(observer.getCurrentResult().data).toEqual(fresh)
  unsubscribe()
  client.clear()
})

it('merges completions after an in-flight next page without losing either update', async () => {
  const client = new QueryClient()
  const first = Array.from({ length: REQUESTS_PAGE_SIZE }, (_, i) => row(51 - i))
  client.setQueryData(qk.requestsList, {
    pages: [{ requests: first, nextCursor: row(2).id }],
    pageParams: [undefined],
  })
  let resolve!: (page: RequestsPage) => void
  const next = new Promise<RequestsPage>((done) => {
    resolve = done
  })
  const observer = new InfiniteQueryObserver(client, {
    queryKey: qk.requestsList,
    queryFn: () => next,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: Infinity,
  })
  const unsubscribe = observer.subscribe(() => {})
  const pending = observer.fetchNextPage()
  updateRequestsListCache(client, [row(52)])
  resolve({ requests: [row(1)], nextCursor: null })
  await pending
  const { pages, pageParams } = observer.getCurrentResult().data!
  expect(pages.flatMap((page) => page.requests)).toEqual([row(52), ...first, row(1)])
  expect(pageParams).toEqual([undefined, row(3).id])
  unsubscribe()
  client.clear()
})

it('bounds live insertions, rebalances pages, and preserves pagination continuity', () => {
  const client = new QueryClient()
  const first = Array.from({ length: REQUESTS_PAGE_SIZE }, (_, i) => row(100 - i))
  const second = Array.from({ length: REQUESTS_PAGE_SIZE }, (_, i) => row(50 - i))
  observeList(client, qk.requestsList, {
    pages: [
      { requests: first, nextCursor: first.at(-1)!.id },
      { requests: second, nextCursor: second.at(-1)!.id },
    ],
    pageParams: [undefined, first.at(-1)!.id],
  })
  updateRequestsListCache(
    client,
    Array.from({ length: 900 }, (_, i) => row(101 + i)),
  )
  const data = client.getQueryData<{ pages: { requests: ApiRequest[]; nextCursor: string }[]; pageParams: unknown[] }>(
    qk.requestsList,
  )!
  expect(data.pages.map((page) => page.requests.length)).toEqual([50, 50])
  expect(data.pages[0].requests[0].id).toBe(row(1000).id)
  expect(data.pages[1].requests.at(-1)!.id).toBe(row(901).id)
  expect(data.pageParams[1]).toBe(data.pages[0].nextCursor)
  expect(data.pages[1].nextCursor).toBe(row(901).id)
  updateRequestsListCache(client, [row(1000)])
  expect(client.getQueryData(qk.requestsList)).toBe(data)
  client.clear()
})

it('retains an exhausted cursor until an insertion actually drops a row', () => {
  const client = new QueryClient()
  observeList(client, qk.requestsList, { pages: [{ requests: [row(1)], nextCursor: null }], pageParams: [undefined] })
  for (let n = 2; n <= 50; n++) updateRequestsListCache(client, [row(n)])
  const read = () => client.getQueryData<{ pages: { nextCursor: string | null }[] }>(qk.requestsList)!
  expect(read().pages[0].nextCursor).toBeNull()
  updateRequestsListCache(client, [row(51)])
  expect(read().pages[0].nextCursor).toBe(row(2).id)
  client.clear()
})

it('updates only filtered lists matching the completed request minute', () => {
  const client = new QueryClient()
  const matching = ['requests', 'filtered-list', '1800000']
  const other = ['requests', 'filtered-list', '1860000']
  for (const key of [matching, other])
    observeList(client, key, { pages: [{ requests: [], nextCursor: null }], pageParams: [undefined] })
  updateRequestsListCache(client, [{ ...row(1), startedAt: new Date(1_859_999).toISOString() }])
  expect(client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(matching)?.pages[0].requests).toHaveLength(1)
  expect(client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(other)?.pages[0].requests).toHaveLength(0)
  client.clear()
})

it('inserts live requests only into matching status and minute lists', () => {
  const client = new QueryClient()
  const errors = ['requests', 'filtered-list', '1800000', 'err']
  const successes = ['requests', 'filtered-list', '1800000', 'ok']
  const allErrors = ['requests', 'filtered-list', '', 'err']
  for (const key of [errors, successes, allErrors])
    observeList(client, key, { pages: [{ requests: [], nextCursor: null }], pageParams: [undefined] })
  updateRequestsListCache(client, [{ ...row(1), startedAt: new Date(1_800_001).toISOString(), statusCode: 500 }])
  updateRequestsListCache(client, [{ ...row(2), startedAt: new Date(1_800_002).toISOString(), statusCode: 200 }])
  updateRequestsListCache(client, [{ ...row(3), startedAt: new Date(1_860_000).toISOString(), statusCode: 404 }])
  const ids = (key: string[]) =>
    client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(key)!.pages[0].requests.map((r) => r.id)
  expect(ids(errors)).toEqual([row(1).id])
  expect(ids(successes)).toEqual([row(2).id])
  expect(ids(allErrors)).toEqual([row(3).id, row(1).id])
  client.clear()
})

it('only adds live rows that match the full server filter and MCP visibility', () => {
  const client = new QueryClient()
  const filters = {
    search: '',
    modelFilter: { mode: 'include' as const, values: ['target'] },
    keyFilter: ALL_SET_FILTER,
    routingFilter: ALL_SET_FILTER,
    clientFilter: 'claude',
    hostFilter: ALL_SET_FILTER,
    endUserFilter: '',
    sessionFilter: '',
    includeMcp: false,
  }
  const key = ['requests', 'filtered-list', '', 'err', filters]
  observeList(client, key, { pages: [{ requests: [], nextCursor: null }], pageParams: [undefined] })
  const base = {
    ...row(1),
    startedAt: new Date().toISOString(),
    statusCode: 500,
    model: 'target',
    clientName: 'Claude Code',
  }
  updateRequestsListCache(client, [{ ...base, model: 'other' }])
  updateRequestsListCache(client, [{ ...base, requestClass: 'mcp_relay' }])
  updateRequestsListCache(client, [{ ...base, statusCode: 200 }])
  expect(client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(key)?.pages[0].requests).toHaveLength(0)
  updateRequestsListCache(client, [base])
  expect(client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(key)?.pages[0].requests.map((r) => r.id)).toEqual(
    [base.id],
  )
  client.clear()
})

it('resyncs live data without invalidating completed metadata or captured payloads', () => {
  const client = new QueryClient()
  for (const key of [
    qk.requestsList,
    qk.requestStats,
    qk.networkList,
    qk.networkSummary,
    qk.request('req_done'),
    qk.requestPayloads('req_done'),
    qk.models,
  ]) {
    client.setQueryData(key, {})
  }
  resyncLiveQueries(client)
  expect(client.getQueryState(qk.requestsList)?.isInvalidated).toBe(true)
  expect(client.getQueryState(qk.requestStats)?.isInvalidated).toBe(true)
  expect(client.getQueryState(qk.models)?.isInvalidated).toBe(true)
  expect(client.getQueryState(qk.networkList)?.isInvalidated).toBe(true)
  expect(client.getQueryState(qk.networkSummary)?.isInvalidated).toBe(true)
  expect(client.getQueryState(qk.request('req_done'))?.isInvalidated).toBe(false)
  expect(client.getQueryState(qk.requestPayloads('req_done'))?.isInvalidated).toBe(false)
  client.clear()
})

it('bounds retained payload count/bytes without evicting the active request', () => {
  const client = new QueryClient()
  for (let i = 0; i < 10; i++) client.setQueryData(qk.requestPayloads(`req_${i}`), { responseBody: 'x' })
  trimInactiveRequestPayloads(client)
  expect(client.getQueryCache().findAll({ queryKey: qk.requestPayloadsRoot })).toHaveLength(8)
  const key = qk.requestPayloads('req_active')
  client.setQueryData(key, { responseBody: 'x'.repeat(9 * 1024 * 1024) })
  const observer = new QueryObserver(client, { queryKey: key, enabled: false })
  const unsubscribe = observer.subscribe(() => {})
  trimInactiveRequestPayloads(client)
  expect(client.getQueryData(key)).toBeDefined()
  expect(client.getQueryCache().findAll({ queryKey: qk.requestPayloadsRoot })).toHaveLength(1)
  unsubscribe()
  trimInactiveRequestPayloads(client)
  expect(client.getQueryData(key)).toBeUndefined()
  client.clear()
})

it('keeps live rows and cursors in the active global sort order', () => {
  const client = new QueryClient()
  const sort = { sortKey: 'durationMs' as const, sortDir: 'asc' as const }
  const key = [
    ...qk.requestsFilteredList,
    '',
    'all',
    {
      ...sort,
      search: '',
      includeMcp: true,
      modelFilter: ALL_SET_FILTER,
      keyFilter: ALL_SET_FILTER,
      routingFilter: ALL_SET_FILTER,
      clientFilter: '',
      hostFilter: ALL_SET_FILTER,
      endUserFilter: '',
      sessionFilter: '',
    },
  ]
  const first = Array.from({ length: 50 }, (_, i) => ({ ...row(i + 1), durationMs: i + 1 }))
  observeList(client, key, { pages: [{ requests: first, nextCursor: 'existing' }], pageParams: [undefined] })
  updateRequestsListCache(client, [{ ...row(100), durationMs: 3.5, startedAt: new Date().toISOString() }])
  const data = client.getQueryData<{ pages: { requests: ApiRequest[]; nextCursor: string }[] }>(key)!
  expect(data.pages[0].requests.slice(0, 5).map((r) => r.durationMs)).toEqual([1, 2, 3, 3.5, 4])
  expect(JSON.parse(data.pages[0].nextCursor)).toEqual(['durationMs', 'asc', 49, row(49).id])
  client.clear()
})

it('honors fixed timeframes and disjoint interval boundaries for live rows', () => {
  const client = new QueryClient()
  const key = [
    ...qk.requestsFilteredList,
    '',
    'all',
    {
      search: '',
      includeMcp: true,
      modelFilter: ALL_SET_FILTER,
      keyFilter: ALL_SET_FILTER,
      routingFilter: ALL_SET_FILTER,
      clientFilter: '',
      hostFilter: ALL_SET_FILTER,
      endUserFilter: '',
      sessionFilter: '',
      timeframe: 'custom',
      from: 1000,
      to: 5000,
      ranges: [
        { from: 1000, to: 2000 },
        { from: 3000, to: 5000 },
      ],
    },
  ]
  observeList(client, key, { pages: [{ requests: [], nextCursor: null }], pageParams: [undefined] })
  for (const n of [999, 1000, 2000, 3000, 5000])
    updateRequestsListCache(client, [{ ...row(n), startedAt: new Date(n).toISOString() }])
  expect(client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(key)!.pages[0].requests.map((r) => r.id)).toEqual(
    [row(3000).id, row(1000).id],
  )
  client.clear()
})

it('expires rolling-window rows when a fresh matching request arrives', () => {
  const client = new QueryClient()
  const now = Date.now()
  const key = [
    ...qk.requestsFilteredList,
    '',
    'all',
    {
      search: '',
      includeMcp: true,
      modelFilter: ALL_SET_FILTER,
      keyFilter: ALL_SET_FILTER,
      routingFilter: ALL_SET_FILTER,
      clientFilter: '',
      hostFilter: ALL_SET_FILTER,
      endUserFilter: '',
      sessionFilter: '',
      timeframe: '1h',
    },
  ]
  observeList(client, key, {
    pages: [
      {
        requests: [
          { ...row(1), startedAt: new Date(now - 7_200_000).toISOString() },
          { ...row(2), startedAt: new Date(now - 1_800_000).toISOString() },
        ],
        nextCursor: null,
      },
    ],
    pageParams: [undefined],
  })
  updateRequestsListCache(client, [{ ...row(3), startedAt: new Date(now).toISOString() }])
  expect(client.getQueryData<{ pages: { requests: ApiRequest[] }[] }>(key)!.pages[0].requests.map((r) => r.id)).toEqual(
    [row(3).id, row(2).id],
  )
  client.clear()
})
