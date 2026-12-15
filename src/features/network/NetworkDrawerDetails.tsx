import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkDrawerSection } from './NetworkDrawerSection'
import { isIpLiteral } from './networkWhy'

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-faint">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-fg">{children}</dd>
    </>
  )
}

export function NetworkDrawerDetails({ row }: { row: NetworkConnection }) {
  return (
    <NetworkDrawerSection label="Details">
      <dl className="m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 font-mono text-[12px]">
        <DetailRow label="key">
          {row.keyId ? (
            <>
              <Link to="/keys/$id" params={{ id: row.keyId }} className="text-accent no-underline hover:underline">
                {row.keyName ?? 'unnamed key'}
              </Link>{' '}
              <span className="text-fg-faint">{row.keyId.slice(0, 8)}…</span>
            </>
          ) : (
            'none'
          )}
        </DetailRow>
        <DetailRow label="client">{row.clientHost ?? <span className="text-fg-faint">unknown</span>}</DetailRow>
        <DetailRow label="user agent">{row.userAgent ?? <span className="text-fg-faint">not sent</span>}</DetailRow>
        <DetailRow label="resolved ip">
          {row.resolvedIp ? (
            <>
              {row.resolvedIp}
              {isIpLiteral(row.targetHost) ? <span className="text-fg-faint"> · literal</span> : null}
            </>
          ) : (
            <span className="text-fg-faint">not resolved</span>
          )}
        </DetailRow>
        <DetailRow label="id">
          <span className="text-fg-dim">{row.id}</span>
        </DetailRow>
      </dl>
    </NetworkDrawerSection>
  )
}
