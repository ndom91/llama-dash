import { EfficiencyMetrics } from '../../components/EfficiencyMetrics'
import { Link } from '@tanstack/react-router'
import { ArrowDown } from 'lucide-react'
import { CopyButton } from '../../components/CopyButton'
import { ShimmerText } from '../../components/ShimmerText'
import { useRequestContext } from '../../lib/queries'
import type { ApiRequestMetadata } from '../../lib/schemas/request'
import { ContextSection } from './ContextSection'
import { RequestAnatomy } from './RequestAnatomy'
import type { Anatomy } from './analyzeRequestAnatomy'
import { sessionInputTokens } from './sessionTranscript'
import { RequestDiagnosisPanel } from './RequestDiagnosisPanel'
import { RequestLifecycle } from './RequestLifecycle'
import { RequestContextRows, RequestNetworkRows } from './RequestContextRows'

const button =
  'inline-flex h-[26px] items-center gap-1.5 rounded-[2px] border border-border-strong px-2 text-[11px] hover:bg-surface-3 hover:text-fg disabled:opacity-50'

export function RequestContextRail({
  req,
  anatomy,
  onDownload,
}: {
  req: ApiRequestMetadata
  anatomy: Anatomy | null
  onDownload?: () => void
}) {
  const { data, error, refetch } = useRequestContext(req.id)
  const { diagnosis, related, swap, network } = data ?? {}
  return (
    <aside
      aria-label="Request context"
      className="request-detail-sidecar min-h-0 min-w-0 overflow-y-auto border-l border-border bg-surface-1 font-plex-mono text-[11px] leading-[1.4] text-fg-muted min-[1280px]:-translate-x-px max-[1280px]:col-span-full max-[1280px]:overflow-visible max-[1280px]:border-t max-[1280px]:border-l-0 max-md:order-3"
    >
      {diagnosis && (
        <RequestDiagnosisPanel
          diagnosis={diagnosis}
          durationMs={req.durationMs}
          model={req.routingRoutedModel ?? req.model}
        />
      )}
      {data ? (
        <RequestLifecycle phases={data.lifecycle} durationMs={req.durationMs} />
      ) : (
        <ContextSection title="Lifecycle">
          {error ? (
            <button className={button} type="button" onClick={() => void refetch()}>
              Retry loading context
            </button>
          ) : (
            <ShimmerText text="loading context…" />
          )}
        </ContextSection>
      )}
      {anatomy && (
        <RequestAnatomy
          anatomy={anatomy}
          promptTokens={diagnosis?.kind === 'exceed_context_size_error' ? diagnosis.prompt : sessionInputTokens(req)}
        />
      )}
      {req.efficiency && (
        <ContextSection title="Efficiency">
          <EfficiencyMetrics efficiency={req.efficiency} />
        </ContextSection>
      )}
      {related && <RequestContextRows req={req} related={related} />}
      {swap && (
        <ContextSection title="Model at the time">
          <dl className="m-0 grid grid-cols-[88px_minmax(0,1fr)] gap-x-2 gap-y-1.5 wrap-anywhere text-fg [&_dt]:text-fg-dim">
            <dt>resident</dt>
            <dd>{swap.resident}</dd>
            {swap.requestId && (
              <>
                <dt>swapped by</dt>
                <dd>
                  {swap.requestId === req.id ? (
                    'this request'
                  ) : (
                    <Link className="text-accent hover:underline" to="/requests/$id" params={{ id: swap.requestId }}>
                      {swap.requestId}
                    </Link>
                  )}
                </dd>
              </>
            )}
            {swap.ttl != null && (
              <>
                <dt title={swap.model}>{swap.model.split('-')[0]} ttl</dt>
                <dd>{swap.ttl}s</dd>
              </>
            )}
          </dl>
        </ContextSection>
      )}
      {network && <RequestNetworkRows network={network} />}
      <ContextSection title="Request id">
        <div className="wrap-anywhere text-fg">{req.id}</div>
        <div className="mt-2.5 flex gap-1.5">
          <CopyButton text={() => window.location.href} label="copy link" variant="button" className={button} />
          <button
            className={button}
            type="button"
            disabled={!onDownload}
            onClick={onDownload}
            aria-label="Download .jsonl"
          >
            <ArrowDown className="size-3" aria-hidden />
            .jsonl
          </button>
        </div>
      </ContextSection>
    </aside>
  )
}
