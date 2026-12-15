import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { CopyButton } from '../../components/CopyButton'
import type { NetworkConnection, NetworkProxySettings } from '../../lib/schemas/network'
import { NetworkDrawerBytes } from './NetworkDrawerBytes'
import { NetworkDrawerDetails } from './NetworkDrawerDetails'
import { NetworkDrawerRelated } from './NetworkDrawerRelated'
import { NetworkDrawerTiming } from './NetworkDrawerTiming'
import { NetworkDrawerWhy } from './NetworkDrawerWhy'
import { NetworkOutcome } from './NetworkOutcome'
import { formatClock, tunnelOpened } from './networkFormat'
import { relatedSpec } from './networkRelated'
import type { NetworkSearch } from './networkSearch'
import { SECTION_LABEL } from './networkStyles'
import { explainConnection } from './networkWhy'

type Props = {
  row: NetworkConnection | undefined
  settings: NetworkProxySettings | undefined
  proxyUrl: string
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onOpen: (id: string) => void
  /** Sets URL filters and keeps the drawer open. */
  onFilter: (patch: Partial<NetworkSearch>) => void
  /** Replaces the URL filters (the related list's "all N →"). */
  onReplaceFilters: (patch: Partial<NetworkSearch>) => void
}

const ICON_BUTTON =
  'flex size-7 cursor-pointer items-center justify-center rounded-[2px] border border-border-strong bg-transparent text-fg-dim hover:bg-surface-2 hover:text-fg disabled:cursor-default disabled:opacity-40'
const ACTION_BUTTON =
  'cursor-pointer rounded-[2px] border border-border-strong bg-transparent px-3 py-1.5 font-mono text-[11.5px] text-fg hover:bg-surface-2'

/** Right-hand connection drawer: 380px column on wide screens, a full-screen sheet on small ones. */
export function NetworkDrawer(props: Props) {
  const { row, hasPrev, hasNext, onPrev, onNext, onClose } = props
  return (
    <aside
      aria-label="Connection details"
      className="flex min-h-0 w-[380px] shrink-0 flex-col overflow-y-auto border-l border-border bg-surface-1 max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:w-full max-lg:border-l-0"
    >
      <div className="px-5 pt-4 pb-4">
        <div className="flex items-center justify-between">
          <span className={SECTION_LABEL}>Connection</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={onPrev}
              disabled={!hasPrev}
              aria-label="Previous connection"
            >
              <ChevronUp className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={onNext}
              disabled={!hasNext}
              aria-label="Next connection"
            >
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </button>
            <button type="button" className={ICON_BUTTON} onClick={onClose} aria-label="Close drawer">
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        {row ? <DrawerHead row={row} /> : <div className="mt-3 font-mono text-[12px] text-fg-faint">Loading…</div>}
      </div>
      {row ? <DrawerBody {...props} row={row} /> : null}
    </aside>
  )
}

function DrawerHead({ row }: { row: NetworkConnection }) {
  const start = new Date(row.startedAt).getTime()
  return (
    <>
      <div className="mt-2 font-mono text-[15px] break-all text-fg" translate="no">
        {row.targetHost}
        <span className="text-fg-faint">:{row.targetPort}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px] text-fg-dim">
        <NetworkOutcome outcome={row.outcome} className="text-fg" />
        <span className="text-fg">{row.statusCode}</span>
        <span>
          {tunnelOpened(row)
            ? `${formatClock(start)} → ${formatClock(start + row.durationMs)}`
            : `${formatClock(start)} · no tunnel opened`}
        </span>
      </div>
    </>
  )
}

function DrawerBody({
  row,
  settings,
  proxyUrl,
  onOpen,
  onFilter,
  onReplaceFilters,
}: Props & { row: NetworkConnection }) {
  const why = explainConnection(row, { settings, proxyUrl })
  const spec = relatedSpec(row)
  const opened = tunnelOpened(row)
  return (
    <>
      {opened ? <NetworkDrawerTiming row={row} /> : null}
      {opened ? <NetworkDrawerBytes row={row} /> : null}
      {why ? <NetworkDrawerWhy row={row} why={why} /> : null}
      <NetworkDrawerDetails row={row} />
      <div className="flex flex-wrap gap-2 border-t border-border px-5 py-4">
        <button type="button" className={ACTION_BUTTON} onClick={() => onFilter({ host: row.targetHost })}>
          filter this host
        </button>
        {row.keyId ? (
          <button
            type="button"
            className={ACTION_BUTTON}
            onClick={() => onFilter({ key: [row.keyId as string], key_not: undefined })}
          >
            filter this key
          </button>
        ) : row.clientHost ? (
          <button
            type="button"
            className={ACTION_BUTTON}
            onClick={() => onFilter({ client: row.clientHost ?? undefined })}
          >
            filter this client
          </button>
        ) : null}
        <CopyButton text={row.id} label="copy id" variant="button" className={ACTION_BUTTON} />
      </div>
      <NetworkDrawerRelated
        row={row}
        spec={spec}
        onOpen={onOpen}
        onShowAll={() => onReplaceFilters({ timeframe: '1h', from: undefined, to: undefined, ...spec.search })}
      />
    </>
  )
}
