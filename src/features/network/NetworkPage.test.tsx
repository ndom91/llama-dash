// @vitest-environment jsdom
import { fireEvent, render, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NetworkPage } from './NetworkPage'

const mocks = vi.hoisted(() => ({
  summary: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  scrollToIndex: vi.fn(),
  search: { timeframe: '1h', net: undefined as string | undefined },
}))
vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({ useSearch: () => mocks.search }),
  useNavigate: () => vi.fn(),
  Link: () => null,
}))
vi.mock('../../lib/queries', () => ({
  useNetworkProxySettings: () => ({ data: { enabled: true, retentionDays: 14 } }),
  useNetworkSummary: mocks.summary,
  useNetworkConnections: mocks.list,
  useNetworkConnection: mocks.detail,
}))
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: () => ({ getVirtualItems: () => [], getTotalSize: () => 0, scrollToIndex: mocks.scrollToIndex }),
}))
vi.mock('../../lib/use-media-query', () => ({ useMediaQuery: () => false }))
vi.mock('../requests/RequestsTimeframePicker', () => ({ RequestsTimeframePicker: () => null }))
vi.mock('./NetworkTrafficChart', () => ({ NetworkTrafficChart: () => null }))
vi.mock('./NetworkFilterBar', () => ({ NetworkFilterBar: () => null }))

it('offers independent retries for failed summary, list and temporary detail failures', () => {
  mocks.search.net = 'net_01JF8Q4ZK3M9X2T7AAAAAAAAAA'
  const failed = () => ({ error: new Error('failed'), refetch: vi.fn() })
  const summary = failed()
  const list = failed()
  const detail = failed()
  mocks.summary.mockReturnValue(summary)
  mocks.list.mockReturnValue(list)
  mocks.detail.mockReturnValue(detail)
  const view = render(<NetworkPage />)
  fireEvent.click(view.getByRole('button', { name: 'Retry' }))
  expect(summary.refetch).toHaveBeenCalledOnce()
  mocks.summary.mockReturnValue({
    data: { everLogged: true, totals: { connections: 1, denied: 0, bytesDown: 0, bytesUp: 0 }, openTunnels: 0 },
  })
  view.rerender(<NetworkPage />)
  expect(view.queryByText('No connections in this range')).toBeNull()
  const listAlert = view.getByRole('alert')
  const drawerAlert = view.getByRole('complementary', { name: 'Connection details' })
  fireEvent.click(within(listAlert).getByRole('button', { name: 'Retry' }))
  expect(list.refetch).toHaveBeenCalledOnce()
  fireEvent.click(within(drawerAlert).getByRole('button', { name: 'Retry' }))
  expect(detail.refetch).toHaveBeenCalledOnce()
  view.unmount()
})

it('keeps the scroll position on a live insert and follows the next keyboard selection', () => {
  mocks.search.net = undefined
  mocks.summary.mockReturnValue({ data: { everLogged: true, openTunnels: 0 } })
  mocks.detail.mockReturnValue({})
  const page = (...ids: string[]) => ({ data: { pages: [{ items: ids.map((id) => ({ id })) }] } })
  mocks.list.mockReturnValue(page('a', 'b'))
  const view = render(<NetworkPage />)
  fireEvent.keyDown(document.body, { key: 'j' })
  expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(0, { align: 'auto' })
  mocks.list.mockReturnValue(page('new', 'a', 'b'))
  view.rerender(<NetworkPage />)
  expect(mocks.scrollToIndex).toHaveBeenCalledOnce()
  fireEvent.keyDown(document.body, { key: 'j' })
  expect(mocks.scrollToIndex).toHaveBeenLastCalledWith(2, { align: 'auto' })
  view.unmount()
})
