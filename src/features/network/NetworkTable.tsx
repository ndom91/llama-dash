import { useVirtualizer } from '@tanstack/react-virtual'
import { type RefObject, useCallback, useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import type { NetworkConnection } from '../../lib/schemas/network'
import { useMediaQuery } from '../../lib/use-media-query'
import { shouldLoadNextRequestPage } from '../requests/requestPagination'
import { NetworkBytes } from './NetworkBytes'
import { NetworkOutcome } from './NetworkOutcome'
import { formatClock, formatTunnelDuration, preciseClock, tunnelOpened } from './networkFormat'
import { SELECTED_CONNECTION } from './networkStyles'

export const NETWORK_ROW_HEIGHT = 30

type Props = {
  rows: NetworkConnection[]
  selectedIdx: number
  compact: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  pagination: {
    hasNextPage: boolean
    isFetching: boolean
    isFetchNextPageError: boolean
    fetchNextPage: () => void
  }
  onOpen: (id: string) => void
}

export function NetworkTable({ rows, selectedIdx, compact, scrollRef, pagination, onOpen }: Props) {
  const phone = useMediaQuery('(width < 48rem)')
  const rowHeight = phone ? 52 : NETWORK_ROW_HEIGHT
  const full = !phone && !compact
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
    'grid w-full items-center gap-x-3 px-3.5 text-left font-mono',
    phone
      ? 'grid-cols-[84px_minmax(0,1fr)_64px] gap-y-0'
      : compact
        ? 'grid-cols-[70px_102px_minmax(0,1fr)_114px_72px_74px] @min-[820px]:grid-cols-[70px_102px_minmax(0,1fr)_114px_72px_74px_74px]'
        : 'grid-cols-[70px_118px_minmax(0,1fr)_114px_48px_72px_74px_74px_68px]',
  )
  const up = cn('text-right', phone ? 'hidden' : compact && 'hidden @min-[820px]:block')
  return (
    <section
      className="@container flex min-h-[220px] min-w-0 flex-1 flex-col overflow-x-auto"
      aria-label="Network connections"
    >
      <div className={cn('flex min-h-0 flex-1 flex-col', !phone && (compact ? 'min-w-[640px]' : 'min-w-[880px]'))}>
        <div
          className={cn(
            columns,
            'border-b border-border bg-surface-0 py-2 text-[10.5px] font-medium tracking-widest text-fg-muted uppercase',
          )}
        >
          <span>Time</span>
          {!phone && <span>Key</span>}
          <span>Target</span>
          {!phone && <span>Outcome</span>}
          {full && <span className="text-right">Code</span>}
          <span className="text-right">Duration</span>
          {!phone && <span className="text-right">↓ Down</span>}
          <span className={up}>↑ Up</span>
          {full && <span className="text-right">Connect</span>}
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
                    'absolute top-0 left-0 cursor-pointer max-md:py-1 max-md:border-b max-md:border-border text-[11.5px] whitespace-nowrap text-fg tabular-nums focus-visible:-outline-offset-2',
                    selected ? SELECTED_CONNECTION : 'hover:bg-surface-2',
                  )}
                  style={{ height: rowHeight, transform: `translateY(${start}px)` }}
                  onClick={() => onOpen(row.id)}
                >
                  <time dateTime={row.startedAt} title={preciseClock(row.startedAt)}>
                    {formatClock(row.startedAt)}
                  </time>
                  <span className="truncate max-md:col-start-2 max-md:row-start-2 max-md:text-fg-muted" translate="no">
                    {row.keyName ?? row.keyId ?? '—'}
                  </span>
                  <span className="truncate" translate="no" title={row.targetHost}>
                    {row.targetHost}
                    <span className="text-fg-muted">:{row.targetPort}</span>
                  </span>
                  <NetworkOutcome
                    outcome={row.outcome}
                    className="max-md:col-start-1 max-md:row-start-2 max-md:text-[10px]"
                  />
                  {full && <span className="text-right text-fg-muted">{row.statusCode}</span>}
                  <span className="text-right">
                    {opened || row.connectMs != null ? formatTunnelDuration(row.durationMs) : '—'}
                  </span>
                  <span className="text-right">
                    <span className="sr-only">Down </span>
                    <NetworkBytes bytes={row.bytesDown} />
                  </span>
                  <span className={up}>
                    <span className="sr-only">Up </span>
                    <NetworkBytes bytes={row.bytesUp} />
                  </span>
                  {full && (
                    <span className="text-right text-fg-muted">
                      <span className="sr-only">TCP connect </span>
                      {row.connectMs != null ? formatTunnelDuration(row.connectMs) : '—'}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
