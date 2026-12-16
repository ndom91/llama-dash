import { formatBytes } from '../../lib/format'
import type { NetworkConnection } from '../../lib/schemas/network'
import { formatTunnelDuration } from './networkFormat'

export function NetworkDrawerMetrics({ row }: { row: NetworkConnection }) {
  const metrics = [
    ['Total', formatTunnelDuration(row.durationMs)],
    ['Connect', row.connectMs == null ? '—' : formatTunnelDuration(row.connectMs)],
    ['↓ Down', formatBytes(row.bytesDown)],
    ['↑ Up', formatBytes(row.bytesUp)],
  ]
  return (
    <dl className="m-0 grid grid-cols-4 border-b border-border font-mono max-[360px]:grid-cols-2 min-[361px]:divide-x min-[361px]:divide-border">
      {metrics.map(([label, value]) => (
        <div
          key={label}
          className="flex flex-col justify-between gap-1 px-3 py-4 first:pl-5 max-[360px]:border-border max-[360px]:odd:border-r max-[360px]:odd:pl-5 max-[360px]:[&:nth-child(-n+2)]:border-b"
        >
          <dt className="truncate text-[11px] text-fg-muted">{label}</dt>
          <dd className="m-0 text-[15px] text-fg tabular-nums [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
