import { X } from 'lucide-react'
import { useMemo } from 'react'
import { mergeRequestIntervals, requestMatchesIntervals } from '../../lib/request-timeframe'
import type { NetworkSummary } from '../../lib/schemas/network'
import type { RequestInterval } from '../../lib/schemas/request-search'
import { RequestsHistogram } from '../requests/RequestsHistogram'
import { formatClock } from './networkFormat'
import { SECTION_LABEL } from './networkStyles'

type Props = {
  summary: NetworkSummary
  ranges: readonly RequestInterval[] | undefined
  onRangesChange: (ranges: RequestInterval[]) => void
}

const LEGEND = [
  { label: 'ok', className: 'bg-accent opacity-55' },
  { label: 'auth / timeout', className: 'bg-warn' },
  { label: 'denied / failed', className: 'bg-err' },
]

/** "TUNNELS / MIN" stacked histogram; selecting buckets narrows the table like on Requests. */
export function NetworkTrafficChart({ summary, ranges, onRangesChange }: Props) {
  const { bucketMs } = summary
  const buckets = useMemo(
    () =>
      summary.buckets.map((b) => ({
        timestamp: b.timestamp,
        total: b.ok + b.warn + b.err,
        errors: b.err,
        warnings: b.warn,
      })),
    [summary.buckets],
  )
  const selected = useMemo(
    () =>
      ranges?.length ? buckets.filter((b) => requestMatchesIntervals(b.timestamp, ranges)).map((b) => b.timestamp) : [],
    [buckets, ranges],
  )
  const ticks = useMemo(() => {
    if (buckets.length < 2) return []
    const step = Math.max(1, Math.floor((buckets.length - 1) / 4))
    return buckets.filter((_, i) => i % step === 0 || i === buckets.length - 1).map((b) => b.timestamp)
  }, [buckets])
  const unit = bucketMs === 60_000 ? 'min' : `${Math.round(bucketMs / 60_000)}m`

  return (
    <section className="border-b border-border bg-surface-1" aria-label="Tunnels over time">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-3">
        <span className={SECTION_LABEL}>Tunnels / {unit}</span>
        {LEGEND.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-fg-dim">
            <span className={`size-2 rounded-[1px] ${item.className}`} aria-hidden="true" />
            {item.label}
          </span>
        ))}
        {selected.length > 0 ? (
          <button
            type="button"
            className="btn btn-ghost btn-xs ml-auto !inline-flex items-center"
            aria-label="Clear time selection"
            onClick={() => onRangesChange([])}
          >
            <X className="size-3" strokeWidth={2} aria-hidden="true" /> clear
          </button>
        ) : null}
      </div>
      <RequestsHistogram
        buckets={buckets}
        bucketMs={bucketMs}
        noun="tunnels"
        okTone="accent"
        selected={selected}
        onSelect={(timestamps) =>
          onRangesChange(mergeRequestIntervals(timestamps.map((from) => ({ from, to: from + bucketMs }))))
        }
      />
      <div className="histogram-labels px-4 pb-2">
        {ticks.map((tick) => (
          <span key={tick}>{formatClock(tick).slice(0, 5)}</span>
        ))}
      </div>
    </section>
  )
}
