import { formatBytes } from '../../lib/format'
import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkDrawerSection } from './NetworkDrawerSection'

export function NetworkDrawerBytes({ row }: { row: NetworkConnection }) {
  return (
    <NetworkDrawerSection label="Bytes">
      <div className="grid grid-cols-2 divide-x divide-border">
        <div className="pr-4">
          <div className="font-mono text-[11px] text-fg-faint">↓ down</div>
          <div className="mt-1 font-mono text-[16px] tabular-nums text-fg">{formatBytes(row.bytesDown)}</div>
        </div>
        <div className="pl-4">
          <div className="font-mono text-[11px] text-fg-faint">↑ up</div>
          <div className="mt-1 font-mono text-[16px] tabular-nums text-fg">{formatBytes(row.bytesUp)}</div>
        </div>
      </div>
    </NetworkDrawerSection>
  )
}
