import { ChevronDown, X } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import {
  ResponsiveDisclosure,
  ResponsiveDisclosurePanel,
  ResponsiveDisclosureTrigger,
} from '../../components/ResponsiveDisclosure'
import {
  mergeRequestIntervals,
  requestMatchesIntervals,
  requestTimeBounds,
  type RequestInterval,
  type RequestTimeFilter,
} from '../../lib/request-timeframe'
import { RequestsHistogram, type HistogramBucket } from './RequestsHistogram'

type Props = {
  noun: 'requests' | 'tunnels'
  buckets: HistogramBucket[]
  bucketMs: number
  time: RequestTimeFilter
  ranges: readonly RequestInterval[]
  onRangesChange: (ranges: RequestInterval[]) => void
  legend?: ReactNode
}

export function LogTrafficChart({ noun, buckets, bucketMs, time, ranges, onRangesChange, legend }: Props) {
  const selected = useMemo(
    () =>
      ranges.length ? buckets.filter((b) => requestMatchesIntervals(b.timestamp, ranges)).map((b) => b.timestamp) : [],
    [buckets, ranges],
  )
  const { timeframe, from } = time
  const to = timeframe === 'yesterday' ? requestTimeBounds(time).to : time.to
  return (
    <ResponsiveDisclosure
      render={<section aria-label={noun === 'tunnels' ? 'Tunnels over time' : 'Requests over time'} />}
      desktopMinWidth={768}
      className="panel @container/chart shrink-0 rounded-none! border-t-0! border-x-0! bg-surface-1! @max-[760px]/log:[&_.histogram]:gap-px! @max-[520px]/log:[&_.histogram]:gap-0!"
    >
      <div className="histogram-header panel-head bg-transparent px-4">
        <ResponsiveDisclosureTrigger className="responsive-disclosure-trigger flex items-center gap-2 min-[768px]:hidden">
          <span className="panel-title">Traffic</span>
          {ranges.length > 0 && (
            <span className="panel-sub">
              {ranges.length} selected {ranges.length === 1 ? 'range' : 'ranges'}
            </span>
          )}
          <ChevronDown className="responsive-disclosure-chevron size-4 text-fg-dim" aria-hidden="true" />
        </ResponsiveDisclosureTrigger>
        <div className="max-[768px]:hidden">
          <span className="panel-title">{noun}</span>
          <span className="panel-sub ml-2">
            {Math.round(bucketMs / 60_000)}m buckets ·{' '}
            {timeframe === 'all' ? 'retained history' : timeframe === 'custom' ? 'custom range' : timeframe}
          </span>
        </div>
        {legend && <div className="ml-auto hidden gap-4 @min-[630px]/chart:flex">{legend}</div>}
        {ranges.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-xs !inline-flex items-center"
            aria-label="Clear time filter"
            onClick={() => onRangesChange([])}
          >
            <X className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" /> <span>clear</span>
          </button>
        )}
      </div>
      <ResponsiveDisclosurePanel>
        {legend && <div className="flex flex-wrap gap-x-4 gap-y-1 px-3.5 pt-2 @min-[630px]/chart:hidden">{legend}</div>}
        <RequestsHistogram
          buckets={buckets}
          bucketMs={bucketMs}
          noun={noun}
          selected={selected}
          onSelect={(timestamps) =>
            onRangesChange(mergeRequestIntervals(timestamps.map((from) => ({ from, to: from + bucketMs }))))
          }
        />
        <div className="histogram-labels px-4 pb-3">
          <span>{from !== undefined ? new Date(from).toLocaleString() : ''}</span>
          <span>{to !== undefined ? new Date(to).toLocaleString() : 'now'}</span>
        </div>
      </ResponsiveDisclosurePanel>
    </ResponsiveDisclosure>
  )
}
