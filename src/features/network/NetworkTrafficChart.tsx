import { useMemo } from 'react'
import type { RequestTimeFilter } from '../../lib/request-timeframe'
import type { NetworkSummary } from '../../lib/schemas/network'
import type { RequestInterval } from '../../lib/schemas/request-search'
import { LogTrafficChart } from '../requests/LogTrafficChart'

type Props = {
  summary: NetworkSummary
  time: RequestTimeFilter
  ranges: readonly RequestInterval[] | undefined
  onRangesChange: (ranges: RequestInterval[]) => void
}

const LEGEND = [
  { label: 'ok', className: 'bg-ok' },
  { label: 'auth / timeout', className: 'bg-warn' },
  { label: 'denied / failed', className: 'bg-err' },
]

/** Map tunnel outcome counts to the shared stacked histogram. */
export function NetworkTrafficChart({ summary, time, ranges, onRangesChange }: Props) {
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
  return (
    <LogTrafficChart
      noun="tunnels"
      buckets={buckets}
      bucketMs={bucketMs}
      time={{ ...time, from: time.from ?? buckets[0]?.timestamp }}
      ranges={ranges ?? []}
      onRangesChange={onRangesChange}
      legend={LEGEND.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-fg-muted">
          <span className={`size-2 rounded-[1px] ${item.className}`} aria-hidden="true" />
          {item.label}
        </span>
      ))}
    />
  )
}
