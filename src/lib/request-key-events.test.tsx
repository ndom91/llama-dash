// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import { qk } from './query-keys'
import { useAdminEvents } from './use-admin-events'

it('invalidates request and key caches when another client changes key names', () => {
  class FakeEventSource extends EventTarget {
    static CLOSED = 2
    readyState = 1
    close() {}
  }
  let source: FakeEventSource | undefined
  vi.stubGlobal(
    'EventSource',
    class extends FakeEventSource {
      constructor() {
        super()
        source = this
      }
    },
  )
  const client = new QueryClient()
  const keys = [
    qk.keys,
    qk.networkList,
    qk.networkSummary,
    qk.networkConnection('net_done'),
    qk.requestsList,
    [...qk.requestsFilteredList, '', 'all'],
    qk.requestsRecent(10),
    qk.requestFilterOptions,
    qk.requestCount,
    qk.requestHistogram,
  ]
  for (const key of keys) client.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  const { unmount } = renderHook(() => useAdminEvents(), { wrapper })
  try {
    act(() => source?.dispatchEvent(new Event('key.names.changed')))
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
  } finally {
    unmount()
    client.clear()
    vi.unstubAllGlobals()
  }
})

it('drops pruned captures and matching transcripts while retaining unrelated history', () => {
  let source: EventTarget | undefined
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
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  const { unmount } = renderHook(useAdminEvents, { wrapper })
  try {
    const session = qk.session('anchor', 'desc')
    const other = qk.session('other', 'asc')
    const result = qk.sessionToolResult('anchor', 'call', 'tool')
    client.setQueryData(result, { sourceId: 'gone', text: 'expired' })
    client.setQueryData(session, { pages: [{ requests: [], olderContext: { id: 'gone' } }] })
    client.setQueryData(other, { pages: [{ requests: [{ id: 'safe' }] }] })
    client.setQueryData(qk.sessionContext('anchor', 'cursor'), { id: 'gone' })
    client.setQueryData(qk.sessionTitle('anchor'), 'old title')
    client.setQueryData(qk.requestPayloads('gone'), { responseBody: 'expired' })
    client.setQueryData(qk.requestPayloads('safe'), { responseBody: 'retained' })
    client.setQueryData(qk.requestsList, {})
    const emit = (metadata: boolean, ids: string[] | null) =>
      source?.dispatchEvent(new MessageEvent('requests.pruned', { data: JSON.stringify({ metadata, ids }) }))
    act(() => emit(false, ['gone']))
    expect(client.getQueryData(result)).toBeUndefined()
    expect(client.getQueryData(session)).toBeUndefined()
    expect(client.getQueryData(qk.sessionContext('anchor', 'cursor'))).toBeUndefined()
    expect(client.getQueryData(qk.sessionTitle('anchor'))).toBeUndefined()
    expect(client.getQueryData(qk.requestPayloads('gone'))).toBeUndefined()
    expect(client.getQueryData(qk.requestPayloads('safe'))).toBeDefined()
    expect(client.getQueryData(other)).toBeDefined()
    expect(client.getQueryState(qk.requestsList)?.isInvalidated).toBe(false)
    act(() => emit(true, null))
    expect(client.getQueryData(other)).toBeUndefined()
    expect(client.getQueryState(qk.requestsList)?.isInvalidated).toBe(true)
  } finally {
    unmount()
    client.clear()
    vi.unstubAllGlobals()
  }
})
