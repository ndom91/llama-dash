import { Link } from '@tanstack/react-router'
import { CopyButton } from '../../components/CopyButton'
import type { NetworkConnection } from '../../lib/schemas/network'
import type { NetworkSearch } from './networkSearch'
import { ACTION_BUTTON } from './networkStyles'
import { isIpLiteral } from './networkWhy'

export function NetworkDrawerDetails({
  row,
  onFilter,
}: {
  row: NetworkConnection
  onFilter: (patch: NetworkSearch) => void
}) {
  const { keyId, clientHost, targetHost, id } = row
  return (
    <div className="border-b border-border px-5 py-4">
      <dl className="m-0 grid grid-cols-[96px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 font-mono text-xs text-fg-muted [&_dd]:m-0 [&_dd]:text-fg [&_dd]:[overflow-wrap:anywhere]">
        <dt>Key</dt>
        <dd>
          {keyId ? (
            <Link
              to="/keys/$id"
              params={{ id: keyId }}
              title={keyId}
              className="text-accent-strong no-underline hover:underline"
            >
              {row.keyName ?? keyId}
            </Link>
          ) : (
            'None'
          )}
        </dd>
        <dt>Client</dt>
        <dd>{clientHost ?? 'Unknown'}</dd>
        {row.resolvedIp && (
          <>
            <dt>Resolved IP</dt>
            <dd>
              {row.resolvedIp}
              {isIpLiteral(targetHost) && <span className="text-fg-muted"> · literal</span>}
            </dd>
          </>
        )}
        {row.userAgent && (
          <>
            <dt>User agent</dt>
            <dd>{row.userAgent}</dd>
          </>
        )}
        <dt>Tunnel ID</dt>
        <dd className="flex items-center gap-1">
          <span title={id} translate="no">
            {id.slice(0, 8)}…{id.slice(-6)}
          </span>
          <CopyButton
            key={id}
            text={id}
            variant="icon"
            ariaLabel="Copy tunnel ID"
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-fg-muted hover:bg-surface-2 hover:text-fg pointer-coarse:size-11"
          />
        </dd>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        {targetHost && (
          <button
            type="button"
            className={ACTION_BUTTON}
            onClick={() => onFilter({ host: targetHost, hostExact: true })}
          >
            Filter by host
          </button>
        )}
        {keyId ? (
          <button
            type="button"
            className={ACTION_BUTTON}
            onClick={() => onFilter({ key: [keyId], key_not: undefined })}
          >
            Filter by key
          </button>
        ) : (
          clientHost && (
            <button type="button" className={ACTION_BUTTON} onClick={() => onFilter({ client: clientHost })}>
              Filter by client
            </button>
          )
        )}
      </div>
    </div>
  )
}
