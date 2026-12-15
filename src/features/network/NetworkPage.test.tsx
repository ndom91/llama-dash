// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '../../components/Tooltip'
import { NetworkPage } from './NetworkPage'
import type { NetworkSearch } from './networkSearch'

const mocks = vi.hoisted(() => ({
  summary: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  scrollToIndex: vi.fn(),
  navigate: vi.fn(),
  search: { timeframe: '1h' } as NetworkSearch,
}))
vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({ useSearch: () => mocks.search }),
  useNavigate: () => mocks.navigate,
  Link: () => null,
}))
vi.mock('../../lib/queries', () => ({
  useNetworkProxySettings: () => ({ data: { enabled: true, retentionDays: 14 } }),
  useNetworkSummary: mocks.summary,
  useNetworkConnections: mocks.list,
  useNetworkConnection: mocks.detail,
}))
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, start: index * estimateSize(), size: estimateSize() })),
    getTotalSize: () => count * estimateSize(),
    scrollToIndex: mocks.scrollToIndex,
  }),
}))
vi.mock('../../lib/use-media-query', () => ({ useMediaQuery: () => false }))
vi.mock('../requests/RequestsTimeframePicker', () => ({ RequestsTimeframePicker: () => null }))

const summaryData = {
  bucketMs: 60_000,
  buckets: [{ timestamp: 60_000, ok: 1, warn: 1, err: 1 }],
  everLogged: true,
  totals: { connections: 1, denied: 0, bytesDown: 0, bytesUp: 0 },
  openTunnels: 0,
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  mocks.search = { timeframe: '1h' }
})

it('offers independent retries for failed summary, list and temporary detail failures', () => {
  mocks.search.net = 'net_01JF8Q4ZK3M9X2T7AAAAAAAAAA'
  const failed = () => ({ error: new Error('failed'), refetch: vi.fn() })
  const summary = failed()
  const list = failed()
  const detail = failed()
  mocks.summary.mockReturnValue(summary)
  mocks.list.mockReturnValue(list)
  mocks.detail.mockReturnValue(detail)
  const view = render(<NetworkPage />, { wrapper: TooltipProvider })
  fireEvent.click(view.getByRole('button', { name: 'Retry' }))
  expect(summary.refetch).toHaveBeenCalledOnce()
  mocks.summary.mockReturnValue({
    data: summaryData,
  })
  view.rerender(<NetworkPage />)
  expect(view.queryByText('No connections in this range')).toBeNull()
  const listAlert = view.getByRole('alert')
  const drawerAlert = view.getByRole('complementary', { name: 'Connection details' })
  fireEvent.click(within(listAlert).getByRole('button', { name: 'Retry' }))
  expect(list.refetch).toHaveBeenCalledOnce()
  fireEvent.click(within(drawerAlert).getByRole('button', { name: 'Retry' }))
  expect(detail.refetch).toHaveBeenCalledOnce()
})

it('keeps the scroll position on a live insert and follows the next keyboard selection', () => {
  mocks.search.net = undefined
  mocks.summary.mockReturnValue({ data: summaryData })
  mocks.detail.mockReturnValue({})
  const page = (...ids: string[]) => ({
    data: {
      pages: [
        {
          items: ids.map((id) => ({
            id,
            startedAt: '2026-12-15T11:22:52.012Z',
            durationMs: 140,
            targetHost: 'example.com',
            targetPort: 443,
            bytesDown: 0,
            bytesUp: 0,
            statusCode: 200,
            outcome: 'ok',
            connectMs: 4,
          })),
        },
      ],
    },
  })
  mocks.list.mockReturnValue(page('b', 'a'))
  const view = render(<NetworkPage />, { wrapper: TooltipProvider })
  expect(view.getAllByText('140 ms')).toHaveLength(2)
  expect(view.container.querySelector('.t-row-fresh')).toBeNull()
  fireEvent.keyDown(document.body, { key: 'j' })
  expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(0, { align: 'auto' })
  mocks.list.mockReturnValue(page('new', 'b', 'a'))
  view.rerender(<NetworkPage />)
  expect(view.container.querySelector('.t-row-fresh')?.getAttribute('data-network-row')).toBe('new')
  expect(mocks.scrollToIndex).toHaveBeenCalledOnce()
  fireEvent.keyDown(document.body, { key: 'j' })
  expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(2, { align: 'auto' })
})

it('opens host search with / and clears an exact host without losing the time window', async () => {
  mocks.search = { timeframe: 'custom', from: 100, to: 200, host: 'example.com', hostExact: true, port: ['443'] }
  mocks.summary.mockReturnValue({ data: summaryData })
  mocks.detail.mockReturnValue({})
  mocks.list.mockReturnValue({ data: { pages: [{ items: [] }] } })
  const view = render(<NetworkPage />, { wrapper: TooltipProvider })
  fireEvent.keyDown(document.body, { key: '/' })
  const input = view.getByLabelText(/Exact host filter/)
  await waitFor(() => expect(document.activeElement).toBe(input))
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(document.activeElement).not.toBe(input)
  expect(view.getByText('No connections match filters')).toBeTruthy()
  fireEvent.click(view.getByLabelText('Clear search'))
  expect(mocks.navigate.mock.lastCall?.[0].search(mocks.search)).toEqual({
    timeframe: 'custom',
    from: 100,
    to: 200,
    port: ['443'],
  })
  fireEvent.click(view.getByText('Clear filters'))
  expect(mocks.navigate.mock.lastCall?.[0].search(mocks.search)).toEqual({ timeframe: 'custom', from: 100, to: 200 })
})

it('restores only empty selections and leaves other filters intact', () => {
  mocks.search = { timeframe: '7d', port: [], key: [], outcome: ['denied'] }
  mocks.summary.mockReturnValue({ data: summaryData })
  mocks.detail.mockReturnValue({})
  mocks.list.mockReturnValue({ data: { pages: [{ items: [] }] } })
  const view = render(<NetworkPage />, { wrapper: TooltipProvider })
  expect(view.getByText(/No keys or ports selected/)).toBeTruthy()
  fireEvent.click(view.getByText('Select all'))
  expect(mocks.navigate.mock.lastCall?.[0].search(mocks.search)).toEqual({ timeframe: '7d', outcome: ['denied'] })
})

it('keeps warning and error bars and clears just the selected range on a narrow screen', () => {
  mocks.search = { timeframe: '7d', host: 'example', ranges: [{ from: 60_000, to: 120_000 }] }
  mocks.summary.mockReturnValue({ data: summaryData })
  mocks.detail.mockReturnValue({})
  mocks.list.mockReturnValue({ data: { pages: [{ items: [] }] } })
  const view = render(<NetworkPage />, { wrapper: TooltipProvider })
  expect(view.getByText('0 loaded · 1 match')).toBeTruthy()
  const traffic = view.getByRole('button', { name: /Traffic/ })
  expect(traffic.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(traffic)
  const bar = view.getByRole('button', { name: /3 tunnels/ })
  expect(bar.getAttribute('aria-pressed')).toBe('true')
  expect(bar.querySelector('.histogram-bar-warn')).toBeTruthy()
  expect(bar.querySelector('.histogram-bar-err')).toBeTruthy()
  fireEvent.click(view.getByRole('button', { name: 'Clear time filter' }))
  expect(mocks.navigate.mock.lastCall?.[0].search(mocks.search)).toEqual({ timeframe: '7d', host: 'example' })
})
