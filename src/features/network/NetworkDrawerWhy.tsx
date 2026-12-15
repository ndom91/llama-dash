import { Link } from '@tanstack/react-router'
import type { NetworkConnection } from '../../lib/schemas/network'
import type { NetworkWhy } from './networkWhy'

/** Plain-language reason for a row that isn't ok, plus the raw error string. */
export function NetworkDrawerWhy({ row, why }: { row: NetworkConnection; why: NetworkWhy }) {
  return (
    <section aria-label="Reason" className="border-b border-border px-5 py-4 [overflow-wrap:anywhere]">
      <div className="text-[13px] leading-relaxed text-fg-muted">
        <strong className="mb-1 block font-semibold text-fg">{why.headline}</strong>{' '}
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
              className="font-mono text-[12px] text-accent-strong no-underline hover:underline"
            >
              {why.link.label} →
            </Link>
          </div>
        ) : null}
      </div>
      {row.error && !why.detail.some((part) => typeof part === 'string' && part.includes(row.error ?? '')) && (
        <details className="mt-2 font-mono text-xs text-fg-muted">
          <summary className="cursor-pointer">Raw error</summary>
          <div className="mt-1 text-fg">{row.error}</div>
        </details>
      )}
    </section>
  )
}
