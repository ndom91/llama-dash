import type { NetworkConnection } from '../../lib/schemas/network'
import { formatTunnelDuration, tunnelOpened } from './networkFormat'

/** 4px bar scaled to the idle timeout plus the formatted duration; a dash when no tunnel opened. */
export function NetworkDurationCell({ row, idleTimeoutMs }: { row: NetworkConnection; idleTimeoutMs: number }) {
  const opened = tunnelOpened(row)
  const pct = opened ? Math.min(100, (row.durationMs / Math.max(idleTimeoutMs, 1)) * 100) : 0
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="block h-1 w-[60px] shrink-0 overflow-hidden rounded-[1px] bg-surface-3" aria-hidden="true">
        <span className="block h-full bg-fg-dim" style={{ width: `${Math.max(pct, opened ? 2 : 0)}%` }} />
      </span>
      <span className="min-w-[52px] text-right tabular-nums">
        {opened ? formatTunnelDuration(row.durationMs) : <span className="text-fg-faint">—</span>}
      </span>
    </span>
  )
}
