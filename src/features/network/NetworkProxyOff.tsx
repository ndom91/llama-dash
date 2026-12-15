import { Link } from '@tanstack/react-router'
import { Switch } from '../../components/Switch'
import type { NetworkProxySettings } from '../../lib/schemas/network'
import { useUpdateNetworkProxySettings } from '../../lib/queries'
import { NetworkAgentEnv } from './NetworkAgentEnv'
import { NetworkProxyDefaults } from './NetworkProxyDefaults'
import type { ProxyOrigin } from './useProxyOrigin'

export function NetworkProxyOff({ settings, origin }: { settings: NetworkProxySettings; origin: ProxyOrigin }) {
  const update = useUpdateNetworkProxySettings()
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-6 px-4 py-16">
      <div>
        <h3 className="m-0 text-[17px] font-semibold text-fg">The network proxy is off</h3>
        <p className="mt-2 mb-0 text-[13.5px] leading-relaxed text-fg-dim">
          When on, llama-dash accepts HTTPS <code className="font-mono text-fg">CONNECT</code> requests from your agents
          and logs one row per tunnel: host, port, key, bytes and timing. Traffic stays encrypted; nothing inside the
          tunnel is read or stored.
        </p>
      </div>
      <div className="flex items-center gap-4 rounded-[2px] border border-border bg-surface-1 px-4 py-3">
        <Switch
          checked={false}
          disabled={update.isPending}
          onCheckedChange={() => update.mutate({ enabled: true })}
          aria-label="Enable network proxy"
        />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-fg">Enable network proxy</div>
          <div className="mt-0.5 font-mono text-[11px] text-fg-faint">
            CONNECT on :{origin.port} · API key required · disabled requests get 403
          </div>
        </div>
        <Link to="/settings" hash="network-proxy" className="btn btn-sm no-underline">
          Proxy settings
        </Link>
      </div>
      <NetworkAgentEnv origin={origin} />
      <NetworkProxyDefaults settings={settings} />
    </div>
  )
}
