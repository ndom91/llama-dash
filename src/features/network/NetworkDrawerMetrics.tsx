import { formatBytes } from '../../lib/format'
import type { NetworkConnection } from '../../lib/schemas/network'
import { formatTunnelDuration } from './networkFormat'

export function NetworkDrawerMetrics({ row }: { row: NetworkConnection }) {
  const metrics = [
    ['Total', formatTunnelDuration(row.durationMs)],
    ['TCP connect', row.connectMs == null ? '—' : formatTunnelDuration(row.connectMs)],
    ['↓ Down', formatBytes(row.bytesDown)],
    ['↑ Up', formatBytes(row.bytesUp)],
  ]
  return (
    <dl className="m-0 flex flex-wrap justify-between gap-x-2 gap-y-3 border-b border-border px-5 py-4 font-mono">
      {metrics.map(([label, value]) => (
        <div key={label} className="max-[360px]:w-[45%]">
          <dt className="text-[11px] text-fg-muted">{label}</dt>
          <dd className="m-0 mt-1 text-[15px] whitespace-nowrap text-fg tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
