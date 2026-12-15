import { cn } from '../../lib/cn'
import { useNetworkRelated } from '../../lib/queries'
import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkBytes } from './NetworkBytes'
import { NetworkDrawerSection } from './NetworkDrawerSection'
import { NetworkOutcome } from './NetworkOutcome'
import { formatClock, formatTunnelDuration, tunnelOpened } from './networkFormat'
import type { RelatedSpec } from './networkRelated'
import { LINK_BUTTON } from './networkStyles'

type Props = {
  row: NetworkConnection
  spec: RelatedSpec
  onOpen: (id: string) => void
  onShowAll: () => void
}

/** Up to six rows sharing the host, key or client with the open row. */
export function NetworkDrawerRelated({ row, spec, onOpen, onShowAll }: Props) {
  const { data } = useNetworkRelated(spec.query)
  const items = data?.items ?? []
  const total = data?.total ?? 0
  return (
    <NetworkDrawerSection
      label={spec.label}
      aside={
        total > 0 ? (
          <button type="button" className={LINK_BUTTON} onClick={onShowAll}>
            all {total} →
          </button>
        ) : null
      }
    >
      {items.length === 0 ? (
        <p className="m-0 font-mono text-[11.5px] text-fg-faint">
          {data ? 'Nothing else in the last hour.' : 'Loading…'}
        </p>
      ) : (
        <ul className="m-0 -mx-2 list-none p-0">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                className={cn(
                  'grid w-full cursor-pointer grid-cols-[64px_12px_minmax(0,1fr)_64px_56px] items-center gap-2 rounded-[2px] bg-transparent px-2 py-1.5 text-left font-mono text-[11.5px] text-fg hover:bg-surface-2',
                  item.id === row.id && 'bg-surface-3 hover:bg-surface-3',
                )}
              >
                <span className="tabular-nums text-fg-dim">{formatClock(item.startedAt)}</span>
                <NetworkOutcome outcome={item.outcome} dotOnly />
                <span className="truncate">
                  {spec.show === 'key'
                    ? (item.keyName ?? <span className="text-fg-faint">no key</span>)
                    : item.targetHost}
                </span>
                <span className="text-right tabular-nums text-fg-dim">
                  {tunnelOpened(item) ? <NetworkBytes bytes={item.bytesDown} /> : `:${item.targetPort}`}
                </span>
                <span className="text-right tabular-nums text-fg-dim">
                  {tunnelOpened(item) ? formatTunnelDuration(item.durationMs) : item.statusCode}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </NetworkDrawerSection>
  )
}
