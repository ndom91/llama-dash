import { RequestsHistogramSkeleton } from './RequestsHistogramSkeleton'
import { PageHeaderSkeleton, SkeletonLine, SkeletonPageFrame } from './SkeletonFrame'

const ROWS = Array.from({ length: 14 }, (_, index) => `pending-row-${index}`)

export function RouteNetworkSkeleton() {
  return (
    <SkeletonPageFrame>
      <PageHeaderSkeleton kickerWidth={120} titleWidth={110} action="live" />
      <div className="flex min-h-0 flex-1 flex-col bg-surface-0">
        <div className="flex items-center gap-2 border-b border-border bg-surface-1 px-4 py-2.5">
          <SkeletonLine width={240} height={32} />
          <SkeletonLine width={110} height={32} />
          <SkeletonLine width={90} height={32} />
          <SkeletonLine width={90} height={32} />
        </div>
        <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface-1">
          {['Tunnels', 'Denied / failed', '↓ Down', '↑ Up', 'Open now'].map((label) => (
            <div key={label} className="px-4 py-3">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-faint">{label}</div>
              <SkeletonLine width={72} height={26} className="mt-1" />
            </div>
          ))}
        </div>
        <div className="border-b border-border bg-surface-1">
          <RequestsHistogramSkeleton />
        </div>
        <div className="flex flex-col gap-2 px-4 py-3">
          {ROWS.map((key) => (
            <SkeletonLine key={key} width="100%" height={18} />
          ))}
        </div>
      </div>
    </SkeletonPageFrame>
  )
}
