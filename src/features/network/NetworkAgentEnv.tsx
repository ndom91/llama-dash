import { CopyButton } from '../../components/CopyButton'
import { type ProxyOrigin, proxyUrl } from './useProxyOrigin'
import { SECTION_LABEL } from './networkStyles'

/** The two env vars an agent needs, with the API key as a placeholder. */
export function NetworkAgentEnv({ origin }: { origin: ProxyOrigin }) {
  const noProxy = [...new Set([origin.host, 'localhost'])].join(',')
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
    </section>
  )
}
