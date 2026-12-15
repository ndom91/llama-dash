import { useVirtualizer } from '@tanstack/react-virtual'
import { type RefObject, useCallback, useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import type { NetworkConnection } from '../../lib/schemas/network'
import { RequestsVirtualColgroup } from '../requests/RequestsVirtualColgroup'
import { shouldLoadNextRequestPage } from '../requests/requestPagination'
import { NetworkBytes } from './NetworkBytes'
import { NetworkDurationCell } from './NetworkDurationCell'
import { NetworkOutcome } from './NetworkOutcome'
import { formatClock, formatTunnelDuration, tunnelOpened } from './networkFormat'

export const NETWORK_ROW_HEIGHT = 30

type Props = {
  rows: NetworkConnection[]
  selectedIdx: number
  openId: string | undefined
  /** The drawer takes width, so CODE, ↑ UP and CONNECT drop while it is open. */
  compact: boolean
  idleTimeoutMs: number
  scrollRef: RefObject<HTMLDivElement | null>
  pagination: {
    hasNextPage: boolean
    isFetching: boolean
    isFetchNextPageError: boolean
    fetchNextPage: () => void
  }
  onOpen: (id: string, index: number) => void
}

const FULL_WIDTHS = [82, 130, undefined, 130, 56, 150, 86, 80, 76] as const
const COMPACT_WIDTHS = [82, 120, undefined, 130, 150, 86] as const

export function NetworkTable({
  rows,
  selectedIdx,
  openId,
  compact,
  idleTimeoutMs,
  scrollRef,
  pagination,
  onOpen,
}: Props) {
  const widths = (compact ? COMPACT_WIDTHS : FULL_WIDTHS).map((w) => w ?? 'auto')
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
    estimateSize: () => NETWORK_ROW_HEIGHT,
    overscan: 20,
    onChange: (v) => loadNextIfNearEnd(v.getVirtualItems().at(-1)?.index),
  })

  useEffect(() => {
    if (!pagination.isFetching && !pagination.isFetchNextPageError) {
      loadNextIfNearEnd(virtualizer.getVirtualItems().at(-1)?.index)
    }
  }, [pagination.isFetching, pagination.isFetchNextPageError, virtualizer, loadNextIfNearEnd])

  useEffect(() => {
    if (selectedIdx >= 0) virtualizer.scrollToIndex(selectedIdx, { align: 'auto' })
  }, [selectedIdx, virtualizer])

  const header = (
    <tr>
      <th className="mono">time</th>
      <th>key</th>
      <th>target</th>
      <th>outcome</th>
      {compact ? null : <th className="num">code</th>}
      <th className="num">duration</th>
      <th className="num">↓ down</th>
      {compact ? null : <th className="num">↑ up</th>}
      {compact ? null : <th className="num">connect</th>}
    </tr>
  )

  return (
    <section className="dtable-virtual-wrap min-w-0 max-md:overflow-x-auto" aria-label="Network connections">
      {/* Fixed-layout columns need room; on phones the table scrolls sideways instead of collapsing TARGET. */}
      <div className="flex min-h-0 flex-1 flex-col max-md:min-w-[1000px]">
        <table className="dtable dtable-virtual">
          <RequestsVirtualColgroup widths={widths} />
          <thead>{header}</thead>
        </table>
        <div ref={scrollRef} className="dtable-virtual-body">
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const row = rows[vRow.index]
              const opened = tunnelOpened(row)
              return (
                // biome-ignore lint/a11y/noStaticElementInteractions: virtual row wrapper; keyboard nav is handled by the page
                <div
                  key={row.id}
                  tabIndex={-1}
                  className={cn(
                    'vt-row clickable-row',
                    (vRow.index === selectedIdx || row.id === openId) && 'selected-row',
                  )}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: NETWORK_ROW_HEIGHT,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  onClick={() => onOpen(row.id, vRow.index)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') onOpen(row.id, vRow.index)
                  }}
                >
                  <table className="dtable dtable-virtual font-mono text-[11.5px]">
                    <RequestsVirtualColgroup widths={widths} />
                    <tbody>
                      <tr className="h-[30px]">
                        <td className="mono tabular-nums">{formatClock(row.startedAt)}</td>
                        <td className="truncate" translate="no">
                          <KeyLabel row={row} />
                        </td>
                        <td className="truncate" translate="no">
                          <span className="text-fg">{row.targetHost}</span>
                          <span className="text-fg-faint">:{row.targetPort}</span>
                        </td>
                        <td>
                          <NetworkOutcome outcome={row.outcome} />
                        </td>
                        {compact ? null : <td className="num text-fg-dim">{row.statusCode}</td>}
                        <td className="num">
                          <NetworkDurationCell row={row} idleTimeoutMs={idleTimeoutMs} />
                        </td>
                        <td className="num">
                          <NetworkBytes bytes={row.bytesDown} />
                        </td>
                        {compact ? null : (
                          <td className="num">
                            <NetworkBytes bytes={row.bytesUp} />
                          </td>
                        )}
                        {compact ? null : (
                          <td className="num text-fg-dim">
                            {opened && row.connectMs != null ? (
                              formatTunnelDuration(row.connectMs)
                            ) : (
                              <span className="text-fg-faint">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}

/** Key name, the raw ID for a deleted key, or a dim dash when no key was sent. */
function KeyLabel({ row }: { row: NetworkConnection }) {
  if (row.keyName) return row.keyName
  if (row.keyId) return <span className="text-fg-dim">{row.keyId}</span>
  return <span className="text-fg-faint">—</span>
}
