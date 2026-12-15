// @vitest-environment jsdom
import { InfiniteQueryObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import { updateNetworkLists } from './network-cache-updates'
import { EMPTY_NETWORK_QUERY, NETWORK_PAGE_SIZE } from './network-query'
import { qk } from './query-keys'
import type { NetworkConnection, NetworkConnectionsPage } from './schemas/network'
import { useAdminEvents } from './use-admin-events'

function row(i: number): NetworkConnection {
  return {
    id: `net_${String(i).padStart(26, '0')}`,
    startedAt: new Date(i).toISOString(),
    keyId: null,
    keyName: null,
    clientHost: 'client',
    userAgent: null,
    targetHost: 'example.test',
    targetPort: 443,
    bytesUp: 1,
    bytesDown: 2,
    connectMs: 5,
    durationMs: 20,
    resolvedIp: null,
    statusCode: 200,
    outcome: 'ok',
    denialReason: null,
    error: null,
  }
}

it('merges filtered out-of-order events once per burst without refetching loaded pages or details', async () => {
  vi.useFakeTimers()
  let source!: EventTarget
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      constructor() {
        super()
        source = this
      }
      close() {}
    },
  )
  const client = new QueryClient()
  const filters = {
    ...EMPTY_NETWORK_QUERY,
    timeframe: 'custom',
    from: 0,
    to: 2000,
    ranges: [{ from: 0, to: 1000 }],
    host: 'example.test',
    hostFilter: { mode: 'exclude', values: ['api.example.test'] },
    client: 'client',
    keyFilter: { mode: 'include', values: ['none'] },
    outcomeFilter: { mode: 'exclude', values: ['error'] },
    portFilter: { mode: 'include', values: ['443'] },
  } as const
  const key = [...qk.networkList, filters]
  const page = (start: number): NetworkConnectionsPage => ({
    items: Array.from({ length: NETWORK_PAGE_SIZE }, (_, i) => row(start - i * 2)),
    nextCursor: start === 400 ? row(202).id : null,
  })
  const fetchPage = vi.fn(async () => page(400))
  const observer = new InfiniteQueryObserver(client, {
    queryKey: key,
    queryFn: fetchPage,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: Infinity,
    initialData: { pages: [page(400), page(200)], pageParams: [undefined, row(202).id] },
  })
  const unsubscribe = observer.subscribe(() => {})
  const detail = qk.networkConnection(row(400).id)
  for (const k of [qk.networkSummary, qk.networkRelated, detail]) client.setQueryData(k, {})
  const { unmount } = renderHook(() => useAdminEvents(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  try {
    act(() => {
      for (const data of [
        row(201),
        row(401),
        row(401),
        row(1001),
        row(2001),
        { ...row(402), targetHost: 'api.example.test' },
        { ...row(403), keyId: 'other' },
        { ...row(404), clientHost: 'other' },
        { ...row(405), outcome: 'error' },
        { ...row(406), targetPort: 80 },
      ])
        source.dispatchEvent(new MessageEvent('network.completed', { data: JSON.stringify(data) }))
      vi.advanceTimersByTime(500)
    })
    const { pages, pageParams } = observer.getCurrentResult().data!
    expect(pages[0].items[0].id).toBe(row(401).id)
    expect(pages[0].nextCursor).toBe(row(204).id)
    expect(pageParams).toEqual([undefined, row(204).id])
    expect(pages[1].items.slice(0, 3).map((item) => item.id)).toEqual([row(202).id, row(201).id, row(200).id])
    expect(pages[1].nextCursor).toBe(row(6).id)
    expect(client.getQueryState(qk.networkSummary)?.isInvalidated).toBe(false)
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(fetchPage).not.toHaveBeenCalled()
    expect(client.getQueryState(qk.networkSummary)?.isInvalidated).toBe(true)
    expect(client.getQueryState(qk.networkRelated)?.isInvalidated).toBe(true)
    expect(client.getQueryState(detail)?.isInvalidated).toBe(false)
    act(() => {
      source.dispatchEvent(new Event('network.pruned'))
    })
    expect(client.getQueryState(detail)?.isInvalidated).toBe(true)
  } finally {
    unsubscribe()
    unmount()
    client.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('keeps completions that arrive while loading another page', async () => {
  const client = new QueryClient()
  const key = [...qk.networkList, { ...EMPTY_NETWORK_QUERY, timeframe: 'all' }]
  const first = Array.from({ length: NETWORK_PAGE_SIZE }, (_, i) => row(200 - i))
  let release!: (page: NetworkConnectionsPage) => void
  const next = new Promise<NetworkConnectionsPage>((resolve) => {
    release = resolve
  })
  const observer = new InfiniteQueryObserver(client, {
    queryKey: key,
    queryFn: () => next,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: Infinity,
    initialData: { pages: [{ items: first, nextCursor: row(101).id }], pageParams: [undefined] },
  })
  const unsubscribe = observer.subscribe(() => {})
  try {
    const fetching = observer.fetchNextPage()
    updateNetworkLists(client, [row(201)])
    release({ items: [row(100)], nextCursor: null })
    await fetching
    const { pages, pageParams } = observer.getCurrentResult().data!
    expect(pages[0].items[0].id).toBe(row(201).id)
    expect(pageParams).toEqual([undefined, row(102).id])
    expect(pages[1].items.map((r) => r.id)).toEqual([row(101).id, row(100).id])
  } finally {
    unsubscribe()
    client.clear()
  }
})
