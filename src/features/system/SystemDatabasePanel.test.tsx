// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SystemDatabasePanel } from './SystemDatabasePanel'

const compact = vi.hoisted(() => ({ confirmCompact: vi.fn(), isPending: false }))
const checkpoint = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }))
vi.mock('../../lib/queries', () => ({ useCompactDatabase: () => compact, useCheckpointDatabase: () => checkpoint }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  compact.isPending = false
})

const database = {
  path: '/data/dash.db',
  specialPath: false,
  incrementalVacuum: false,
  sizeBytes: 4096,
  reusableBytes: 1024,
  requestRows: 3,
  walBytes: 0,
  compressionSavedBytes: 500,
  payloadBytes: 2048,
  payloadBudgetBytes: 30 * 1024 ** 3,
}

it('separates reusable space, payloads, WAL and compression savings', () => {
  render(<SystemDatabasePanel database={database} />)
  expect(screen.getByText('4 KB · 3 KB')).toBeTruthy()
  expect(screen.getByText('1 KB · 0 B')).toBeTruthy()
  expect(screen.getByText(/2 KB \/ 30/)).toBeTruthy()
  expect(screen.getByText('compact to enable')).toBeTruthy()
  expect(screen.getByText('500 B')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'checkpoint' }))
  expect(checkpoint.mutate).toHaveBeenCalledOnce()
  expect(compact.confirmCompact).not.toHaveBeenCalled()
})

it('disables both actions while compacting', () => {
  const view = render(<SystemDatabasePanel database={database} />)
  fireEvent.click(screen.getByRole('button', { name: 'compact' }))
  expect(compact.confirmCompact).toHaveBeenCalledOnce()
  compact.isPending = true
  view.rerender(<SystemDatabasePanel database={database} />)
  for (const button of screen.getAllByRole('button')) expect((button as HTMLButtonElement).disabled).toBe(true)
})
