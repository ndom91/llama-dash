import { LogFilterField } from '../LogFilterField'
import { LogHeader } from '../LogHeader'
import { RequestsHistogramSkeleton } from './RequestsHistogramSkeleton'
import { PageHeaderSkeleton, SkeletonLine, SkeletonPageFrame } from './SkeletonFrame'

const ROWS = Array.from({ length: 14 }, (_, index) => `pending-row-${index}`)

export function RouteNetworkSkeleton() {
  return (
    <SkeletonPageFrame>
      <PageHeaderSkeleton kickerWidth={120} titleWidth={110} action="live" />
      <div className="log-layout">
        <aside className="p-4 font-mono max-[901px]:hidden">
          {['Search', 'Outcome', 'Key', 'Port', 'Host'].map((label) => (
            <LogFilterField key={label} label={label}>
              <SkeletonLine width="100%" height={32} />
            </LogFilterField>
          ))}
        </aside>
        <div className="hidden border-b border-border p-3 max-[901px]:block">
          <SkeletonLine width="100%" height={32} />
        </div>
        <div className="min-w-0 overflow-hidden border-l border-border max-[901px]:border-l-0">
          <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface-1">
            {['Tunnels', 'Denied / failed', '↓ Down', '↑ Up', 'Open now'].map((label) => (
              <div key={label} className="px-4 py-3">
                <div className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-fg-faint">{label}</div>
                <SkeletonLine width={72} height={26} className="mt-1" />
              </div>
            ))}
          </div>
          <div className="border-b border-border bg-surface-1">
            <div className="panel-head">
              <span className="panel-title">Tunnels</span>
            </div>
            <div className="max-[767px]:hidden">
              <RequestsHistogramSkeleton />
            </div>
          </div>
          <LogHeader>
            <SkeletonLine width={140} height={12} />
          </LogHeader>
          <div className="flex flex-col gap-[19px] px-4 py-3">
            {ROWS.map((key) => (
              <SkeletonLine key={key} width="100%" height={18} />
            ))}
          </div>
        </div>
      </div>
    </SkeletonPageFrame>
  )
}
