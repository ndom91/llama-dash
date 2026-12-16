import { useVirtualizer } from '@tanstack/react-virtual'
import { type RefObject, useCallback, useEffect, useMemo, useRef } from 'react'
import { DurationBar } from '../../components/DurationBar'
import { ShimmerText } from '../../components/ShimmerText'
import { useFreshRowIds } from '../requests/use-fresh-row-ids'
import { cn } from '../../lib/cn'
import type { NetworkConnection } from '../../lib/schemas/network'
import { useMediaQuery } from '../../lib/use-media-query'
import { shouldLoadNextRequestPage } from '../requests/requestPagination'
import { REQUESTS_ROW_HEIGHT } from '../requests/requestsListUtils'
import { NetworkBytes } from './NetworkBytes'
import { NetworkOutcome } from './NetworkOutcome'
import { formatClock, formatTunnelDuration, outcomeTone, preciseClock, tunnelOpened } from './networkFormat'
import { SELECTED_CONNECTION } from './networkStyles'

type Props = {
  rows: NetworkConnection[]
  selectedIdx: number
  filterKey: string
  scrollRef: RefObject<HTMLDivElement | null>
  pagination: {
    hasNextPage: boolean
    isFetching: boolean
    /** A full refetch, not a next-page load. Its rows are a new baseline, not live arrivals. */
    isRefetching: boolean
    isFetchingNextPage: boolean
    isFetchNextPageError: boolean
    fetchNextPage: () => void
  }
  onOpen: (id: string) => void
}

export function NetworkTable({ rows, selectedIdx, filterKey, scrollRef, pagination, onOpen }: Props) {
  const phone = useMediaQuery('(width < 48rem)')
  const rowHeight = phone ? 52 : REQUESTS_ROW_HEIGHT
  const freshRowIds = useFreshRowIds(
    rows,
    filterKey,
    pagination.hasNextPage ? 'partial' : 'complete',
    pagination.isRefetching,
  )
  const maxDuration = useMemo(
    () =>
      rows.reduce((max, row) => (tunnelOpened(row) || row.connectMs != null ? Math.max(max, row.durationMs) : max), 0),
    [rows],
  )
  const paginationRef = useRef(pagination)
  paginationRef.current = pagination
  const loadNextIfNearEnd = useCallback(
    (lastIndex: number | undefined) => {
      const next = paginationRef.current
      if (shouldLoadNextRequestPage({ ...next, hasLocalFilters: false, lastIndex, rowCount: rows.length })) {
        next.fetchNextPage()
      }
    },
    [rows.length],
  )

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 20,
    onChange: (v) => loadNextIfNearEnd(v.getVirtualItems().at(-1)?.index),
  })

  useEffect(() => {
    // Invalidate cached offsets when switching between one-line and two-line rows.
    if (virtualizer.getVirtualItems().some((item) => item.size !== rowHeight)) virtualizer.measure()
  }, [virtualizer, rowHeight])

  useEffect(() => {
    if (!pagination.isFetching && !pagination.isFetchNextPageError) {
      loadNextIfNearEnd(virtualizer.getVirtualItems().at(-1)?.index)
    }
  }, [pagination.isFetching, pagination.isFetchNextPageError, virtualizer, loadNextIfNearEnd])

  // Live inserts can move the selected row without a navigation action.
  const selectedId = rows[selectedIdx]?.id
  const previousSelection = useRef<string | undefined>(undefined)
  useEffect(() => {
    const changed = selectedId !== previousSelection.current
    previousSelection.current = selectedId
    if (!selectedId || !changed) return
    const focused = scrollRef.current?.contains(document.activeElement)
    virtualizer.scrollToIndex(selectedIdx, { align: 'auto' })
    if (!focused) return
    const frame = requestAnimationFrame(() =>
      scrollRef.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [selectedId, selectedIdx, virtualizer, scrollRef])

  // Container width accounts for both the collapsible nav and the inspector.
  const columns = cn(
    'grid w-full items-center gap-x-3',
    phone
      ? 'grid-cols-[96px_minmax(0,1fr)_64px] gap-y-0'
      : 'grid-cols-[58px_minmax(0,1fr)_108px_98px] @min-[560px]:grid-cols-[58px_88px_minmax(0,1fr)_108px_98px] @min-[650px]:grid-cols-[58px_88px_minmax(0,1fr)_108px_98px_74px] @min-[740px]:grid-cols-[58px_88px_minmax(0,1fr)_108px_98px_74px_74px] @min-[900px]:grid-cols-[70px_118px_minmax(0,1fr)_114px_48px_98px_74px_74px_68px]',
  )
  const keyColumn = phone ? undefined : 'hidden @min-[560px]:block'
  const down = !phone && 'hidden @min-[650px]:block'
  const up = cn('hidden text-right', !phone && '@min-[740px]:block')
  const detail = 'hidden text-right @min-[900px]:block'
  return (
    <section
      className="@container flex min-h-[220px] min-w-0 flex-1 flex-col overflow-x-auto"
      aria-label="Network connections"
    >
      <div className={cn('flex min-h-0 flex-1 flex-col', !phone && 'min-w-[424px]')}>
        <div className={cn(columns, 'dtable-head')}>
          <span>Time</span>
          {!phone && <span className={keyColumn}>Key</span>}
          <span>Target</span>
          {!phone && <span>Outcome</span>}
          <span className={detail}>Code</span>
          <span className="text-right">Duration</span>
          {!phone && <span className={cn(down, 'text-right')}>↓ Down</span>}
          <span className={up}>↑ Up</span>
          <span className={detail}>Connect</span>
        </div>
        <div ref={scrollRef} className="dtable-virtual-body">
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map(({ index, start }) => {
              const row = rows[index]
              const opened = tunnelOpened(row)
              const selected = index === selectedIdx
              return (
                <button
                  key={row.id}
                  type="button"
                  data-network-row={row.id}
                  tabIndex={index === Math.max(0, selectedIdx) ? 0 : -1}
                  aria-current={selected || undefined}
                  className={cn(
                    columns,
                    'absolute top-0 left-0 cursor-pointer px-3.5 text-left font-mono text-xs whitespace-nowrap text-fg tabular-nums transition-colors duration-(--duration-micro) focus-visible:-outline-offset-2 max-md:border-b max-md:border-border max-md:py-1',
                    freshRowIds.has(row.id) && 't-row-fresh',
                    selected ? SELECTED_CONNECTION : 'hover:bg-surface-2',
                  )}
                  style={{ height: rowHeight, transform: `translateY(${start}px)` }}
                  onClick={() => onOpen(row.id)}
                >
                  <time className="mono text-fg-dim" dateTime={row.startedAt} title={preciseClock(row.startedAt)}>
                    {formatClock(row.startedAt)}
                  </time>
                  <span
                    className={cn(keyColumn, 'truncate font-sans text-fg-dim max-md:col-start-2 max-md:row-start-2')}
                    translate="no"
                  >
                    {row.keyName ?? row.keyId ?? '—'}
                  </span>
                  <span className="mono truncate" translate="no" title={row.targetHost}>
                    {row.targetHost}
                    <span className="text-fg-muted">:{row.targetPort}</span>
                  </span>
                  <NetworkOutcome
                    outcome={row.outcome}
                    className="max-md:col-start-1 max-md:row-start-2 max-md:text-[11px]"
                  />
                  <span className={cn(detail, 'text-fg-muted')}>{row.statusCode}</span>
                  <span className="text-right">
                    {opened || row.connectMs != null ? (
                      phone ? (
                        formatTunnelDuration(row.durationMs)
                      ) : (
                        <DurationBar
                          ms={row.durationMs}
                          maxMs={maxDuration}
                          isErr={outcomeTone(row.outcome) === 'err'}
                        />
                      )
                    ) : (
                      '—'
                    )}
                  </span>
                  <span className={cn(down, 'text-right')}>
                    <span className="sr-only">Down </span>
                    <NetworkBytes bytes={row.bytesDown} />
                  </span>
                  <span className={up}>
                    <span className="sr-only">Up </span>
                    <NetworkBytes bytes={row.bytesUp} />
                  </span>
                  <span className={cn(detail, 'text-fg-muted')}>
                    <span className="sr-only">TCP connect </span>
                    {row.connectMs != null ? formatTunnelDuration(row.connectMs) : '—'}
                  </span>
                </button>
              )
            })}
          </div>
          {pagination.isFetchingNextPage && (
            <div className="empty-state py-2" role="status">
              <ShimmerText text="Loading older connections…" />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
