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
    { label: '↓ Down', value: totals ? formatBytes(totals.bytesDown) : '—' },
    { label: '↑ Up', value: totals ? formatBytes(totals.bytesUp) : '—' },
    { label: 'Open now', value: summary ? String(summary.openTunnels) : '—' },
  ]
  return (
    <div className="grid grid-cols-5 divide-x divide-border border-b border-border bg-surface-1 max-md:grid-cols-2 max-md:divide-x-0">
      {cells.map((cell) => (
        <div key={cell.label} className="min-w-0 px-4 py-3 max-md:border-b max-md:border-border">
          <div className={SECTION_LABEL}>{cell.label}</div>
          <div className={cn('mt-1 truncate font-mono text-[22px] tabular-nums text-fg', cell.err && 'text-err')}>
            <NumberPopIn value={cell.value} />
          </div>
        </div>
      ))}
    </div>
  )
}
