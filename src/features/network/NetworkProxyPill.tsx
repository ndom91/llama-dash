import { Link } from '@tanstack/react-router'
import { cn } from '../../lib/cn'

/** Proxy status; opens Settings › Network proxy. */
export function NetworkProxyPill({ enabled, port }: { enabled: boolean; port: string }) {
  return (
    <Link
      to="/settings"
      hash="network-proxy"
      className="inline-flex h-8 items-center gap-2 rounded-[2px] border border-border-strong bg-surface-1 px-3 font-mono text-[11.5px] text-fg no-underline transition-colors hover:bg-surface-2"
    >
      <span className={cn('size-1.5 rounded-full', enabled ? 'bg-ok' : 'bg-fg-faint')} aria-hidden="true" />
      {enabled ? (
        <>
          proxy on <span className="text-fg-faint">·</span> :{port}
        </>
      ) : (
        'proxy off'
      )}
    </Link>
  )
}
