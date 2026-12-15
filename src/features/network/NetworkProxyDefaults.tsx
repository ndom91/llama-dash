import type { NetworkProxySettings } from '../../lib/schemas/network'
import { SECTION_LABEL } from './networkStyles'

/** 2×2 grid of the current proxy settings shown in the empty states. */
export function NetworkProxyDefaults({ settings }: { settings: NetworkProxySettings }) {
  const cells = [
    ['Allowed ports', settings.allowedPorts.join(', ') || 'none'],
    ['Private destinations', settings.allowPrivateDestinations ? 'allowed' : 'blocked'],
    ['Idle timeout', `${settings.idleTimeoutSeconds}s`],
    ['Retention', `${settings.retentionDays} days`],
  ] as const
  return (
    <dl className="m-0 grid grid-cols-2 border-t border-l border-border">
      {cells.map(([label, value]) => (
        <div key={label} className="border-r border-b border-border bg-surface-1 px-4 py-3">
          <dt className={SECTION_LABEL}>{label}</dt>
          <dd className="m-0 mt-1 font-mono text-[12.5px] text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
