import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { NetworkConnection, NetworkProxySettings } from '../../lib/schemas/network'
import { NetworkDrawerDetails } from './NetworkDrawerDetails'
import { NetworkDrawerMetrics } from './NetworkDrawerMetrics'
import { NetworkDrawerRelated } from './NetworkDrawerRelated'
import { NetworkDrawerWhy } from './NetworkDrawerWhy'
import { NetworkOutcome } from './NetworkOutcome'
import { preciseClock, tunnelOpened } from './networkFormat'
import type { NetworkSearch } from './networkSearch'
import { ACTION_BUTTON } from './networkStyles'
import { explainConnection } from './networkWhy'

type Props = {
  mobile: boolean
  row: NetworkConnection | undefined
  error: Error | null
  onRetry: () => void
  outsideList: boolean
  search: NetworkSearch
  settings: NetworkProxySettings
  proxyUrl: string
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onOpen: (id: string) => void
  onFilter: (patch: NetworkSearch) => void
  onReplaceFilters: (patch: NetworkSearch) => void
}

const ICON_BUTTON =
  'flex size-7 cursor-pointer items-center justify-center rounded-[2px] text-fg-muted hover:bg-surface-3 hover:text-fg disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent pointer-coarse:size-11'

export function NetworkDrawer(props: Props) {
  const { mobile, row, error, onRetry, hasPrev, hasNext, onPrev, onNext, onClose, outsideList } = props
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current
    if (!mobile || !node) return
    node.showModal()
    return () => node.close()
  }, [mobile])

  const missing = error && 'status' in error && error.status === 404
  const content = (
    <>
      <header className="sticky top-0 z-10 border-b border-border bg-surface-1 px-5 py-4 max-[400px]:px-4">
        <div className="flex items-start justify-between gap-2">
          <h2
            className="m-0 max-h-[25dvh] min-w-0 overflow-y-auto pt-1 font-mono text-[15px] max-[400px]:text-[14px] leading-5 font-medium text-fg [overflow-wrap:anywhere]"
            translate="no"
            aria-live="polite"
          >
            {row ? (
              <>
                {row.targetHost || 'Invalid target'}
                {row.targetPort > 0 && <span className="whitespace-nowrap text-fg-muted">:{row.targetPort}</span>}
              </>
            ) : (
              'Connection'
            )}
          </h2>
          <div className="-mr-1.5 flex shrink-0">
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={onPrev}
              disabled={!hasPrev}
              title="Previous connection (K)"
              aria-label="Previous connection"
            >
              <ChevronUp className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={onNext}
              disabled={!hasNext}
              title="Next connection (J)"
              aria-label="Next connection"
            >
              <ChevronDown className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={onClose}
              title="Close (Esc)"
              aria-label="Close drawer"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {row && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-fg-muted">
            <NetworkOutcome outcome={row.outcome} className="text-fg" />
            <span>CONNECT {row.statusCode}</span>
            <time
              className="ml-auto tabular-nums"
              dateTime={row.startedAt}
              title={new Date(row.startedAt).toLocaleDateString()}
            >
              {preciseClock(row.startedAt)}
            </time>
          </div>
        )}
        {row && outsideList && (
          <p className="mt-2 mb-0 text-xs text-fg-muted">This connection is outside the loaded results.</p>
        )}
      </header>
      {row ? (
        <DrawerBody {...props} row={row} />
      ) : (
        <div role="status" className="px-5 py-4 text-[13px] text-fg-muted">
          {missing
            ? 'Connection no longer available. It may have expired.'
            : error
              ? 'Could not load this connection.'
              : 'Loading connection…'}
          {error && (
            <div className="mt-3">
              <button type="button" className={ACTION_BUTTON} onClick={missing ? onClose : onRetry}>
                {missing ? 'Close' : 'Retry'}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )

  return mobile ? (
    <dialog
      ref={dialog}
      data-network-drawer=""
      aria-label="Connection details"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 bg-surface-1 p-0 pb-[env(safe-area-inset-bottom)] text-fg"
    >
      {content}
    </dialog>
  ) : (
    <aside
      data-network-drawer=""
      aria-label="Connection details"
      className="min-h-0 w-[380px] shrink-0 overflow-y-auto border-l border-border bg-surface-1"
    >
      {content}
    </aside>
  )
}

function DrawerBody({
  row,
  settings,
  proxyUrl,
  search,
  onOpen,
  onFilter,
  onReplaceFilters,
}: Props & { row: NetworkConnection }) {
  const why = explainConnection(row, { settings, proxyUrl })
  return (
    <>
      {why && <NetworkDrawerWhy row={row} why={why} />}
      {tunnelOpened(row) && <NetworkDrawerMetrics row={row} />}
      <NetworkDrawerDetails row={row} onFilter={onFilter} />
      <NetworkDrawerRelated row={row} search={search} onOpen={onOpen} onShowAll={onReplaceFilters} />
    </>
  )
}
