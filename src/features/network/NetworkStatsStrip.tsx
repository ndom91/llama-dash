import { NumberPopIn } from '../../components/NumberPopIn'
import { cn } from '../../lib/cn'
import { formatBytes } from '../../lib/format'
import type { NetworkSummary } from '../../lib/schemas/network'
import { SECTION_LABEL } from './networkStyles'

/** Five equal cells: tunnels, denied/failed, bytes down, bytes up, open now. */
export function NetworkStatsStrip({ summary }: { summary: NetworkSummary | undefined }) {
  const totals = summary?.totals
  const cells = [
    { label: 'Tunnels', value: totals ? totals.connections.toLocaleString() : '—' },
    {
      label: 'Denied / failed',
      value: totals ? totals.denied.toLocaleString() : '—',
      err: (totals?.denied ?? 0) > 0,
    },
    { label: '↓ Down', layout: '@max-[620px]/log:col-span-3', value: totals ? formatBytes(totals.bytesDown) : '—' },
    { label: '↑ Up', layout: '@max-[620px]/log:col-span-3', value: totals ? formatBytes(totals.bytesUp) : '—' },
    {
      label: 'Open now',
      layout: '@max-[620px]/log:col-start-5 @max-[620px]/log:row-start-1 @max-[620px]/log:col-span-2',
      value: summary ? String(summary.openTunnels) : '—',
    },
  ]
  return (
    <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface-1 @max-[620px]/log:grid-cols-6 @max-[620px]/log:divide-x-0">
      {cells.map((cell) => (
        <div
          key={cell.label}
          className={cn(
            'min-w-0 px-4 py-3 @max-[820px]/log:px-2 @max-[620px]/log:border-b @max-[620px]/log:border-border @max-[620px]/log:py-1.5',
            cell.layout ?? '@max-[620px]/log:col-span-2',
          )}
        >
          <div className={cn(SECTION_LABEL, '@max-[820px]/log:text-[10px] @max-[820px]/log:tracking-normal')}>
            {cell.label}
          </div>
          <div
            className={cn(
              'mt-1 @max-[620px]/log:mt-0 @max-[820px]/log:text-base truncate font-mono text-[22px] tabular-nums text-fg',
              cell.err && 'text-err',
            )}
          >
            <NumberPopIn value={cell.value} />
          </div>
        </div>
      ))}
    </div>
  )
}
