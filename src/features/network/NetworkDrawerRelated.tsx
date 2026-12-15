import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { SegmentedControl } from '../../components/SegmentedControl'
import { cn } from '../../lib/cn'
import { useNetworkRelated } from '../../lib/queries'
import { REQUEST_TIMEFRAMES } from '../../lib/request-timeframe'
import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkBytes } from './NetworkBytes'
import { NetworkOutcome } from './NetworkOutcome'
import { formatClock, formatTunnelDuration, preciseClock, tunnelOpened } from './networkFormat'
import { defaultRelation, type RelatedBy, relatedOptions, relatedSpec } from './networkRelated'
import type { NetworkSearch } from './networkSearch'
import { LINK_BUTTON, SELECTED_CONNECTION } from './networkStyles'

type Props = {
  row: NetworkConnection
  search: NetworkSearch
  onOpen: (id: string) => void
  onShowAll: (filters: NetworkSearch) => void
}

export function NetworkDrawerRelated({ row, search, onOpen, onShowAll }: Props) {
  const [choice, setChoice] = useState<RelatedBy>()
  const options = relatedOptions(row)
  const by = choice && options.some((option) => option.value === choice) ? choice : defaultRelation(row)
  const spec = relatedSpec(row, by, search)
  const { data, isError, refetch } = useNetworkRelated(spec.query)
  const total = data?.total ?? 0
  const period = search.ranges?.length
    ? 'Selected intervals'
    : REQUEST_TIMEFRAMES.find((t) => t.value === search.timeframe)?.label
  return (
    <section aria-label="Related connections" className="px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] text-fg-muted">
        <h3 className="m-0 text-[11px] font-normal">
          {by === 'denials' ? 'Same key · denied' : 'Related'} · {period}
        </h3>
        {total > 0 && (
          <button
            type="button"
            className={cn(LINK_BUTTON, 'inline-flex items-center gap-1 pointer-coarse:min-h-11')}
            title="Replace filters and keep the selected time range"
            onClick={() => onShowAll(spec.search)}
          >
            View all {total.toLocaleString()} <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="h-8 [--tabs-text-muted:var(--fg-muted)] pointer-coarse:h-11">
        <SegmentedControl<RelatedBy>
          legend="Find related connections by"
          value={by}
          onChange={setChoice}
          options={options}
          fullWidth
          variant="strip"
        />
      </div>
      {!data?.items.length ? (
        <p role="status" className="mt-3 mb-0 font-mono text-[11.5px] text-fg-muted">
          {data ? (
            'No matches in this time range.'
          ) : isError ? (
            <>
              Could not load connections.{' '}
              <button type="button" className={LINK_BUTTON} onClick={() => void refetch()}>
                Retry
              </button>
            </>
          ) : (
            'Loading connections…'
          )}
        </p>
      ) : (
        <ul className="mt-3 mb-0 -mx-2 list-none p-0">
          {data.items.map((item) => {
            const opened = tunnelOpened(item)
            const label = by === 'host' ? (item.keyName ?? item.keyId ?? 'No key') : item.targetHost
            const current = item.id === row.id
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpen(item.id)}
                  aria-current={current || undefined}
                  title={`${preciseClock(item.startedAt)} · ${item.outcome} · ${label}`}
                  className={cn(
                    'grid w-full cursor-pointer grid-cols-[auto_8px_minmax(0,1fr)_auto_auto] items-center gap-2 px-2 py-1.5 text-left font-mono text-[11.5px] text-fg-muted tabular-nums pointer-coarse:min-h-11',
                    current ? SELECTED_CONNECTION : 'hover:bg-surface-2',
                  )}
                >
                  <span>{formatClock(item.startedAt)}</span>
                  <NetworkOutcome outcome={item.outcome} dotOnly />
                  <span className="truncate text-fg">{label}</span>
                  <span className="min-w-[7ch] text-right">
                    {opened ? <NetworkBytes bytes={item.bytesDown} /> : `:${item.targetPort}`}
                  </span>
                  <span className="min-w-[7ch] text-right">
                    {opened ? formatTunnelDuration(item.durationMs) : item.statusCode}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
