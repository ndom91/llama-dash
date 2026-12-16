// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkDrawer } from './NetworkDrawer'

const mock = vi.hoisted(() => ({ related: vi.fn() }))
vi.mock('../../lib/queries', () => ({ useNetworkRelated: mock.related }))
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: string }) => <span>{children}</span> }))

const row: NetworkConnection = {
  id: 'net_01JF8Q4ZK3M9X2T7AAAAAAAAAA',
  startedAt: '2026-12-15T11:22:52.012Z',
  targetHost: 'api.example.com',
  targetPort: 443,
  keyId: 'key_1',
  keyName: 'Laptop',
  clientHost: '10.0.0.1',
  userAgent: null,
  resolvedIp: '2001:db8::1',
  statusCode: 200,
  outcome: 'ok',
  denialReason: null,
  durationMs: 17,
  connectMs: 2,
  bytesDown: 3891,
  bytesUp: 1536,
  error: null,
}
const props = {
  mobile: false,
  row,
  error: null,
  onRetry: vi.fn(),
  outsideList: false,
  search: {
    timeframe: 'custom' as const,
    from: 1,
    to: 101,
    ranges: [{ from: 30, to: 90 }],
    host: 'unrelated',
    key: ['key_other'],
  },
  proxyUrl: 'http://localhost:3000',
  hasPrev: false,
  hasNext: true,
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onClose: vi.fn(),
  onOpen: vi.fn(),
  onFilter: vi.fn(),
  onReplaceFilters: vi.fn(),
}
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

it('labels proxy status and elapsed time, and keeps missing values out of the summary', () => {
  mock.related.mockReturnValue({ data: { items: [row], total: 1 } })
  render(<NetworkDrawer {...props} />)
  expect(screen.getByText('CONNECT 200')).toBeTruthy()
  expect(screen.getByText(/\.012$/)).toBeTruthy()
  expect(screen.getByText('Total').nextElementSibling?.textContent).toBe('17ms')
  expect(screen.getByText('TCP connect').nextElementSibling?.textContent).toBe('2ms')
  expect(screen.queryByText('User agent')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Filter by host' }))
  expect(props.onFilter).toHaveBeenCalledWith({ host: row.targetHost, hostExact: true })
})

it('uses the same interval for related results and View all, dropping unrelated filters', () => {
  const other = { ...row, id: 'net_01JF8Q4ZK3M9X2T7AAAAAAAAAB', durationMs: 18 }
  mock.related.mockReturnValue({ data: { items: [row, other], total: 2 } })
  render(<NetworkDrawer {...props} />)
  const time = { timeframe: 'custom', from: 1, to: 101, ranges: props.search.ranges }
  expect(mock.related).toHaveBeenLastCalledWith(
    expect.objectContaining({ ...time, host: row.targetHost, hostExact: true }),
  )
  expect(screen.getByRole('button', { name: /17ms/ }).getAttribute('aria-current')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: /18ms/ }))
  expect(props.onOpen).toHaveBeenCalledWith(other.id)
  fireEvent.click(screen.getByRole('button', { name: 'Key' }))
  expect(mock.related).toHaveBeenLastCalledWith(
    expect.objectContaining({ keyFilter: { mode: 'include', values: [row.keyId] }, host: undefined }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Client' }))
  fireEvent.click(screen.getByRole('button', { name: 'View all 2' }))
  expect(props.onReplaceFilters).toHaveBeenCalledWith({ ...time, targetHost_not: [], client: row.clientHost })
})

it('prioritizes the denial reason and limits related results to denials for that key', () => {
  mock.related.mockReturnValue({ data: { items: [], total: 0 } })
  render(
    <NetworkDrawer
      {...props}
      row={{ ...row, statusCode: 403, outcome: 'denied', denialReason: 'port', targetPort: 8443, connectMs: null }}
    />,
  )
  expect(screen.getByRole('region', { name: 'Reason' }).textContent).toContain('8443')
  expect(screen.queryByText('TCP connect')).toBeNull()
  expect(mock.related).toHaveBeenCalledWith(
    expect.objectContaining({
      outcomeFilter: { mode: 'include', values: ['denied'] },
      keyFilter: { mode: 'include', values: [row.keyId] },
    }),
  )
})

it('shows TCP timing when the upstream connection failed', () => {
  mock.related.mockReturnValue({ data: { items: [], total: 0 } })
  render(
    <NetworkDrawer {...props} row={{ ...row, statusCode: 502, outcome: 'connect_failed', bytesUp: 0, bytesDown: 0 }} />,
  )
  expect(screen.getByText('TCP connect').nextElementSibling?.textContent).toBe('2ms')
})

it('distinguishes a missing connection from a temporary failure', () => {
  const view = render(<NetworkDrawer {...props} row={undefined} error={Object.assign(new Error(), { status: 404 })} />)
  expect(screen.getByRole('status').textContent).toContain('no longer available')
  view.rerender(<NetworkDrawer {...props} row={undefined} error={new Error('offline')} />)
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(props.onRetry).toHaveBeenCalledOnce()
})

it('opens a modal sheet on phones and closes it on unmount', () => {
  const show = vi.fn(function (this: HTMLDialogElement) {
    this.open = true
  })
  const close = vi.fn()
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: show })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: close })
  const view = render(<NetworkDrawer {...props} mobile row={undefined} />)
  expect(show).toHaveBeenCalledOnce()
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(props.onClose).toHaveBeenCalledOnce()
  view.unmount()
  expect(close).toHaveBeenCalledOnce()
})
