import { Link } from '@tanstack/react-router'
import { CopyButton } from '../../components/CopyButton'
import { type ProxyOrigin, proxyUrl } from './useProxyOrigin'
import { SECTION_LABEL } from './networkStyles'

/** The two env vars an agent needs, with the API key as a placeholder. */
export function NetworkAgentEnv({ origin }: { origin: ProxyOrigin }) {
  const noProxy = [...new Set([origin.host, 'localhost', '127.0.0.1'])].join(',')
  const text = `HTTPS_PROXY=${proxyUrl(origin)}\nNO_PROXY=${noProxy}`
  return (
    <section className="rounded-[2px] border border-border bg-surface-1" aria-label="Agent environment">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className={SECTION_LABEL}>Agent environment</span>
        <CopyButton text={text} />
      </div>
      <pre className="m-0 overflow-x-auto px-4 py-3 font-mono text-[12px] leading-relaxed text-fg" translate="no">
        <span>HTTPS_PROXY</span>
        <span className="text-fg-dim">=http://agent:</span>
        <span className="text-fg-faint">SK_KEY</span>
        <span className="text-fg-dim">@</span>
        {`${origin.host}:${origin.port}`}
        {'\n'}
        <span>NO_PROXY</span>
        <span className="text-fg-dim">=</span>
        {noProxy}
      </pre>
      {origin.viaReverseProxy && (
        <p className="m-0 border-t border-border px-4 py-2 text-[12px] leading-relaxed text-fg-dim">
          You're viewing llama-dash through a reverse proxy, which can't pass proxy tunnels. Agents must reach
          llama-dash directly on :{origin.port}. If that's a different address, set it in{' '}
          <Link to="/settings" hash="network-proxy" className="text-fg underline underline-offset-2">
            Settings › Network proxy
          </Link>
          .
        </p>
      )}
    </section>
  )
}
