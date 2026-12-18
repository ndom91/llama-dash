import { EfficiencyMetrics } from '../../components/EfficiencyMetrics'
import { Link } from '@tanstack/react-router'
import { Play, Power } from 'lucide-react'
import { useMemo } from 'react'
import { PageHeader } from '../../components/PageHeader'
import { StatusDot, stateTone } from '../../components/StatusDot'
import { TextSwap } from '../../components/TextSwap'
import type { ApiModelDetail } from '../../lib/api'
import { useLoadModel, useModelReasoningEffort, useUnloadModel } from '../../lib/queries'
import { ModelEventsPanel } from './ModelEventsPanel'
import { ModelRequestsPanel } from './ModelRequestsPanel'
import { formatBytesShort } from '../system/systemMetrics'
import { ModelStatsRow } from './ModelStatsRow'
import {
  formatCapabilityLabel,
  formatContextLength,
  formatParamCount,
  formatTtl,
  getModelCapabilityBadges,
  hasModelCapabilities,
  parseModelConfigSnippet,
} from './modelUtils'

type Props = {
  data: ApiModelDetail
}

export function ModelDetailContent({ data }: Props) {
  const { model, events, stats, requests, configSnippet, specs } = data
  const loadModel = useLoadModel()
  const unloadModel = useUnloadModel()
  const tone = model.kind === 'peer' ? ('warn' as const) : stateTone(model.state, model.running)
  const configMeta = useMemo(() => parseModelConfigSnippet(configSnippet), [configSnippet])
  const contextLabel = formatContextLength(model.contextLength) ?? configMeta.ctxSize
  const capabilityBadges = getModelCapabilityBadges(model)
  const isSelector = model.kind === 'selector'
  const reasoningEffortLevels = useModelReasoningEffort(model)

  return (
    <>
      <PageHeader
        kicker={`mdl · ${model.name.toLowerCase()}`}
        title={model.name}
        subtitle={
          <span translate="no">
            {model.id} · {model.kind}
          </span>
        }
        variant="integrated"
        action={
          <div className="flex items-center gap-2">
            {model.kind === 'local' ? (
              model.running ? (
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-xs"
                  onClick={() => unloadModel.mutate(model.id)}
                  disabled={unloadModel.isPending}
                >
                  <Power className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <TextSwap on={unloadModel.isPending} idle="unload" active="unloading…" />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => loadModel.mutate(model.id)}
                  disabled={loadModel.isPending}
                >
                  <Play className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <TextSwap on={loadModel.isPending} idle="load" active="loading…" />
                </button>
              )
            ) : null}
          </div>
        }
      />

      <div className="detail-sidecar-shell">
        <aside className="detail-meta-rail">
          <div className="detail-meta-section">
            <div className="detail-meta-kicker">Summary</div>
            <dl className="detail-meta-list">
              <div>
                <dt>state</dt>
                <dd>
                  <StatusDot tone={tone} live={model.running} />
                  <span>{model.kind === 'peer' ? 'peer' : model.state}</span>
                </dd>
              </div>
              <div>
                <dt>kind</dt>
                <dd>{model.kind}</dd>
              </div>
              {!isSelector ? (
                <>
                  <div>
                    <dt>ctx</dt>
                    <dd>{contextLabel ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>ttl</dt>
                    <dd>{model.ttl != null ? formatTtl(model.ttl) : '—'}</dd>
                  </div>
                  <div>
                    <dt>port</dt>
                    <dd>{configMeta.port ?? '—'}</dd>
                  </div>
                </>
              ) : null}
              {model.kind === 'local' ? (
                <>
                  <div>
                    <dt>size</dt>
                    <dd>{specs?.sizeBytes != null ? formatBytesShort(specs.sizeBytes) : '—'}</dd>
                  </div>
                  <div>
                    <dt>params</dt>
                    <dd>{specs?.paramCount != null ? formatParamCount(specs.paramCount) : '—'}</dd>
                  </div>
                  <div>
                    <dt>quant</dt>
                    <dd>{specs?.quantization ?? '—'}</dd>
                  </div>
                </>
              ) : null}
            </dl>
          </div>

          {model.selector ? (
            <div className="detail-meta-section">
              <div className="detail-meta-kicker">Selector</div>
              <dl className="detail-meta-list">
                <div>
                  <dt>strategy</dt>
                  <dd className="mono">{model.selector.strategy}</dd>
                </div>
                <div>
                  <dt>targets</dt>
                  <dd className="flex flex-wrap gap-x-2 gap-y-1">
                    {model.selector.targets.length > 0
                      ? model.selector.targets.map((target) => (
                          <Link key={target} to="/models/$id" params={{ id: target }} className="detail-meta-link">
                            {target}
                          </Link>
                        ))
                      : '—'}
                  </dd>
                </div>
                {model.selector.spillover != null ? (
                  <div>
                    <dt>spillover</dt>
                    <dd>{model.selector.spillover}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : null}

          {configMeta.aliases.length > 0 ? (
            <div className="detail-meta-section">
              <div className="detail-meta-kicker">Aliases</div>
              <div className="detail-meta-links">
                {configMeta.aliases.map((alias) => (
                  <span key={alias} className="detail-meta-link">
                    {alias}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {hasModelCapabilities(model) || reasoningEffortLevels?.length ? (
            <div className="detail-meta-section">
              <div className="detail-meta-kicker">Capabilities</div>
              {capabilityBadges.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {capabilityBadges.map((capability) => (
                    <span
                      key={capability}
                      className="inline-flex rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] leading-none tracking-[0.08em] text-fg-dim [text-box:trim-both_cap_alphabetic]"
                    >
                      {formatCapabilityLabel(capability)}
                    </span>
                  ))}
                </div>
              ) : null}
              <dl className="detail-meta-list">
                <div>
                  <dt>input</dt>
                  <dd>{model.capabilities.inputModalities.join(', ') || '—'}</dd>
                </div>
                <div>
                  <dt>output</dt>
                  <dd>{model.capabilities.outputModalities.join(', ') || '—'}</dd>
                </div>
                <div>
                  <dt>params</dt>
                  <dd>{model.capabilities.supportedParameters.join(', ') || '—'}</dd>
                </div>
                {reasoningEffortLevels && reasoningEffortLevels.length > 0 ? (
                  <div>
                    <dt>effort</dt>
                    <dd>{reasoningEffortLevels.join(', ')}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : null}
        </aside>

        <div className="detail-main-stack">
          <ModelStatsRow stats={stats} />
          {events.length > 0 ? <ModelEventsPanel events={events} /> : null}
          <ModelRequestsPanel rows={requests.rows} modelId={model.id} />
        </div>

        <aside className="detail-sidecar bg-surface-2 border-l border-border">
          {stats.efficiency || stats.decodeTokPerSec != null ? (
            <section className="detail-sidecar-section">
              <div className="detail-sidecar-title">Efficiency · 30m</div>
              <EfficiencyMetrics efficiency={stats.efficiency} decodeTokPerSec={stats.decodeTokPerSec} />
            </section>
          ) : null}
          {configSnippet ? (
            <section className="detail-sidecar-section">
              <div className="detail-sidecar-title">Command</div>
              <pre className="detail-sidecar-code">{configSnippet}</pre>
            </section>
          ) : null}

          {!isSelector ? (
            <section className="detail-sidecar-section">
              <div className="detail-sidecar-title">Resident</div>
              <dl className="detail-sidecar-metrics">
                <div>
                  <dt>kind</dt>
                  <dd>{model.kind}</dd>
                </div>
                <div>
                  <dt>ttl</dt>
                  <dd>{model.ttl != null ? formatTtl(model.ttl) : '—'}</dd>
                </div>
                <div>
                  <dt>ctx</dt>
                  <dd>{contextLabel ?? '—'}</dd>
                </div>
                <div>
                  <dt>port</dt>
                  <dd>{configMeta.port ?? '—'}</dd>
                </div>
              </dl>
            </section>
          ) : null}

          <section className="detail-sidecar-section detail-sidecar-danger">
            <div className="detail-sidecar-title">Actions</div>
            <Link to="/playground" className="btn btn-sm">
              Open in Playground
            </Link>
            <Link to="/config" className="btn btn-sm">
              Edit in config.yaml
            </Link>
          </section>
        </aside>
      </div>
    </>
  )
}
