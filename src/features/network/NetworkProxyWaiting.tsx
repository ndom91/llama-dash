import type { NetworkProxySettings } from '../../lib/schemas/network'
import { NetworkAgentEnv } from './NetworkAgentEnv'
import { NetworkProxyDefaults } from './NetworkProxyDefaults'
import { type ProxyOrigin, proxyUrl } from './useProxyOrigin'

export function NetworkProxyWaiting({ settings, origin }: { settings: NetworkProxySettings; origin: ProxyOrigin }) {
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-6 px-4 py-16">
      <div>
        <h3 className="m-0 text-[17px] font-semibold text-fg">Listening on :{origin.port}, no tunnels yet</h3>
        <p className="mt-2 mb-0 text-[13.5px] leading-relaxed text-fg-dim">
          The proxy is on. Point an agent at it and connections appear here as each tunnel closes.
        </p>
      </div>
      <NetworkAgentEnv origin={origin} />
      <NetworkProxyDefaults settings={settings} />
      <p className="m-0 font-mono text-[11.5px] text-fg-faint">
        Test it: <code className="text-fg">curl -x {proxyUrl(origin)} https://example.com -o /dev/null</code>
      </p>
    </div>
  )
}
