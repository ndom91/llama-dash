import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkDrawerSection } from './NetworkDrawerSection'
import { formatTunnelDuration } from './networkFormat'

/** Connect time as a share of the whole tunnel lifetime. Only shown when a tunnel was opened. */
export function NetworkDrawerTiming({ row }: { row: NetworkConnection }) {
  const connectMs = row.connectMs ?? 0
  const share = row.durationMs > 0 ? Math.min(100, (connectMs / row.durationMs) * 100) : 0
  return (
    <NetworkDrawerSection label="Timing">
      <div className="flex h-2 overflow-hidden rounded-[1px] bg-border-strong" aria-hidden="true">
        <span className="h-full bg-accent" style={{ width: `${Math.max(share, 1)}%` }} />
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11.5px] text-fg-dim">
        <span>
          connect <span className="text-fg">{formatTunnelDuration(connectMs)}</span>
        </span>
        <span>
          tunnel open <span className="text-fg">{formatTunnelDuration(row.durationMs)}</span>
        </span>
      </div>
    </NetworkDrawerSection>
  )
}
