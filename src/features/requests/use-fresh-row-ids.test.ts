// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useFreshRowIds } from './use-fresh-row-ids'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const row = (id: string) => ({ id })
const FILTERS_A = { status: 'all' }
const FILTERS_B = { status: 'err' }

function setup(rows: Array<{ id: string }>, resetKey: unknown = FILTERS_A) {
  return renderHook(({ rows, resetKey }) => useFreshRowIds(rows, resetKey), { initialProps: { rows, resetKey } })
}

it('marks nothing fresh on the first load', () => {
  const { result } = setup([row('req_03'), row('req_02'), row('req_01')])
  expect(result.current.size).toBe(0)
})

it('marks rows newer than any seen row as fresh', () => {
  const { result, rerender } = setup([row('req_02'), row('req_01')])
  rerender({ rows: [row('req_04'), row('req_03'), row('req_02'), row('req_01')], resetKey: FILTERS_A })
  expect([...result.current].sort()).toEqual(['req_03', 'req_04'])
})

it('does not mark older pages as fresh', () => {
  const { result, rerender } = setup([row('req_05'), row('req_04')])
  rerender({ rows: [row('req_05'), row('req_04'), row('req_03'), row('req_02')], resetKey: FILTERS_A })
  expect(result.current.size).toBe(0)
})

it('starts over when the reset key changes', () => {
  const { result, rerender } = setup([row('req_01')])
  rerender({ rows: [row('req_09'), row('req_01')], resetKey: FILTERS_B })
  expect(result.current.size).toBe(0)
})

it('drops rows once they are no longer fresh', () => {
  vi.useFakeTimers()
  const { result, rerender } = setup([row('req_01')])
  rerender({ rows: [row('req_02'), row('req_01')], resetKey: FILTERS_A })
  expect(result.current.has('req_02')).toBe(true)
  vi.advanceTimersByTime(2_000)
  rerender({ rows: [row('req_02'), row('req_01')], resetKey: FILTERS_A })
  expect(result.current.has('req_02')).toBe(false)
})

it('highlights out-of-order tunnel completions within the loaded window and skips older pages', () => {
  const { result, rerender } = renderHook((ids: string[]) => useFreshRowIds(ids.map(row), FILTERS_A, 'partial'), {
    initialProps: ['net_04', 'net_02'],
  })
  expect(result.current.size).toBe(0)
  rerender(['net_05', 'net_04', 'net_03', 'net_02', 'net_01'])
  expect([...result.current]).toEqual(['net_05', 'net_03'])
})

it('highlights a long-running tunnel that finishes last when all pages were loaded', () => {
  const { result, rerender } = renderHook((ids: string[]) => useFreshRowIds(ids.map(row), FILTERS_A, 'complete'), {
    initialProps: ['net_03', 'net_02'],
  })
  rerender(['net_03', 'net_02', 'net_01'])
  expect([...result.current]).toEqual(['net_01'])
})

it('treats rows from a refetch of stale cached rows as a baseline, then highlights live inserts', () => {
  const { result, rerender } = renderHook(
    ({ ids, refetching }: { ids: string[]; refetching: boolean }) =>
      useFreshRowIds(ids.map(row), FILTERS_A, 'partial', refetching),
    { initialProps: { ids: ['net_02', 'net_01'], refetching: true } },
  )
  // The refetch lands in the same render that reports it finished.
  rerender({ ids: ['net_05', 'net_04', 'net_03', 'net_02'], refetching: false })
  expect(result.current.size).toBe(0)
  rerender({ ids: ['net_06', 'net_05', 'net_04', 'net_03'], refetching: false })
  expect([...result.current]).toEqual(['net_06'])
})
