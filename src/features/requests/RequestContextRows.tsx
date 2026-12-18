import { Link } from '@tanstack/react-router'
import { StatusDot } from '../../components/StatusDot'
import { cn } from '../../lib/cn'
import { requestKeyNameFilterValue } from '../../lib/request-filters'
import type { ApiRequestMetadata } from '../../lib/schemas/request'
import type { RequestContext } from '../../lib/schemas/request-context'
import { formatClock, formatTunnelDuration, outcomeTone } from '../network/networkFormat'
import { ContextSection } from './ContextSection'

const rowClass =
  '-mx-2 grid min-h-6 grid-cols-[55px_8px_minmax(0,1fr)_auto] items-center gap-2 px-2 hover:bg-surface-3 hover:text-fg [&_.rounded-pill]:size-1.5 [&_.rounded-pill]:shadow-none'
const note = 'mt-1.5 wrap-anywhere text-[10.5px] leading-[1.4] text-fg-dim'

export function RequestContextRows({
  req,
  related,
}: {
  req: ApiRequestMetadata
  related: NonNullable<RequestContext['related']>
}) {
  const session = related.kind === 'session'
  const { footer } = related
  const title = session
    ? `Same session · ${related.total} ${related.total === 1 ? 'turn' : 'turns'}`
    : 'Same key · last 15m'
  const action = session ? (
    <Link to="/sessions/$id" params={{ id: req.id }}>
      open session →
    </Link>
  ) : req.keyName ? (
    <Link to="/requests" search={{ key: [requestKeyNameFilterValue(req.keyName)], timeframe: 'all' }}>
      all →
    </Link>
  ) : null
  return (
    <ContextSection title={title} action={action}>
      {related.rows.map((row) => {
        const current = row.id === req.id
        const failed = row.statusCode >= 400
        const summary = `${row.turn ? `turn ${row.turn} · ` : ''}${row.summary}${row.repeats ? ` ×${row.repeats}` : ''}${row.slow ? ' · cold' : ''}`
        return (
          <Link
            key={row.id}
            to="/requests/$id"
            params={{ id: row.id }}
            activeOptions={{ exact: true }}
            className={cn(rowClass, current ? 'bg-surface-3 text-fg' : 'text-fg-muted')}
            title={`${summary} · HTTP ${row.statusCode}`}
          >
            <span>{formatClock(row.startedAt)}</span>
            <StatusDot tone={failed ? 'err' : row.slow || row.statusCode >= 300 ? 'warn' : 'ok'} />
            <span className="truncate">{summary}</span>
            <span>{failed && !session ? row.statusCode : formatTunnelDuration(row.durationMs)}</span>
          </Link>
        )
      })}
      {session && <div className={note}>prev and next turns of {related.sessionId}</div>}
      {footer?.kind === 'errors' && (
        <div className={note}>
          {footer.count} matching errors since {formatClock(footer.since).slice(0, 5)}
          {footer.noRetries && ', none retried by the client'}
        </div>
      )}
      {footer?.kind === 'warm' && (
        <div className={note}>next requests were warm, ~{formatTunnelDuration(footer.averageMs)} each</div>
      )}
    </ContextSection>
  )
}

export function RequestNetworkRows({ network }: { network: NonNullable<RequestContext['network']> }) {
  const { client, from, to, rows } = network
  const search = { timeframe: 'custom' as const, client, from, to, targetHost_not: [] }
  return (
    <ContextSection
      title={`Network · ${client} · ±1m`}
      action={
        <Link to="/network" search={search}>
          open →
        </Link>
      }
    >
      {rows.map((row) => (
        <Link
          className={cn(rowClass, 'text-fg-muted')}
          key={row.id}
          to="/network"
          search={{ ...search, net: row.id }}
          title={`${row.targetHost}:${row.targetPort} · ${row.outcome}`}
        >
          <span>{formatClock(row.startedAt)}</span>
          <StatusDot tone={outcomeTone(row.outcome)} />
          <span className="truncate">
            {row.targetHost}:{row.targetPort}
          </span>
          <span>{formatTunnelDuration(row.durationMs)}</span>
        </Link>
      ))}
    </ContextSection>
  )
}
