import { Link } from '@tanstack/react-router'
import type { NetworkConnection } from '../../lib/schemas/network'
import { NetworkDrawerSection } from './NetworkDrawerSection'
import type { NetworkWhy } from './networkWhy'

/** Plain-language reason for a row that isn't ok, plus the raw error string. */
export function NetworkDrawerWhy({ row, why }: { row: NetworkConnection; why: NetworkWhy }) {
  return (
    <NetworkDrawerSection label="Why">
      <div className="rounded-[2px] border border-border bg-surface-2 p-3.5 text-[13px] leading-relaxed text-fg-dim">
        <strong className="font-semibold text-fg">{why.headline}</strong>{' '}
        {why.detail.map((part, i) =>
          typeof part === 'string' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: static sentence parts
            <span key={i}>{part}</span>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: static sentence parts
            <code key={i} className="font-mono text-[12px] text-fg">
              {part.code}
            </code>
          ),
        )}
        {why.link ? (
          <div className="mt-2.5">
            <Link
              to={why.link.to}
              hash={why.link.hash}
              className="font-mono text-[12px] text-accent no-underline hover:underline"
            >
              {why.link.label} →
            </Link>
          </div>
        ) : null}
      </div>
      {row.error ? <div className="mt-2.5 font-mono text-[12px] break-words text-err">error: {row.error}</div> : null}
    </NetworkDrawerSection>
  )
}
