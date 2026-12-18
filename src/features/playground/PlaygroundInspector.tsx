import { EfficiencyMetrics } from '../../components/EfficiencyMetrics'
import { CopyButton } from '../../components/CopyButton'
import { useMemo, useState } from 'react'
import { Tabs } from '../../components/Tabs'
import { cn } from '../../lib/cn'
import { useGpu, useModels } from '../../lib/queries'
import type { InspectorState } from '../../lib/use-playground-chat'
import { PlaygroundActiveModelCell } from './PlaygroundActiveModelCell'
import { PlaygroundInspectorSection } from './PlaygroundInspectorSection'
import { PlaygroundTimingBars } from './PlaygroundTimingBars'
import { formatContextLength } from '../models/modelUtils'

type InspectorTab = 'request' | 'response' | 'timing' | 'events' | 'curl'

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: 'request', label: 'request' },
  { id: 'response', label: 'response' },
  { id: 'timing', label: 'timing' },
  { id: 'events', label: 'events' },
  { id: 'curl', label: 'curl' },
]

const inspectorPreClass =
  'm-0 whitespace-pre-wrap break-words rounded border border-border bg-surface-2 p-3 font-mono text-[11px] leading-[1.55] text-fg-muted'

type Props = {
  model: string
  inspector: InspectorState
  apiKey: string | null
}

export function PlaygroundInspector({ model, inspector, apiKey }: Props) {
  const [tab, setTab] = useState<InspectorTab>('request')
  const { data: models } = useModels()
  const { data: gpu } = useGpu()

  const active = models?.find((m) => m.id === model)
  const residentMiB = gpu?.gpus.reduce((sum, g) => sum + (g.memoryUsedMiB ?? 0), 0) ?? null
  const contextLabel = formatContextLength(active?.contextLength)

  const requestJson = useMemo(() => {
    if (!inspector.lastRequestBody) return ''
    return JSON.stringify(inspector.lastRequestBody, null, 2)
  }, [inspector.lastRequestBody])

  const curlCommand = useMemo(() => {
    if (!inspector.lastRequestBody || !inspector.lastRequestUrl) return ''
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const auth = apiKey
      ? ` \\
  -H 'authorization: Bearer ${apiKey}'`
      : ''
    const body = JSON.stringify(inspector.lastRequestBody, null, 2).replace(/'/g, "'\\''")
    return `curl -N ${origin}${inspector.lastRequestUrl} \\
  -H 'content-type: application/json'${auth} \\
  -d '${body}'`
  }, [inspector.lastRequestBody, inspector.lastRequestUrl, apiKey])

  return (
    <aside className="pg-inspector-shell flex min-h-0 flex-col bg-surface-1">
      <Tabs
        items={TABS}
        value={tab}
        onChange={setTab}
        variant="accent"
        density="compact"
        equalWidth
        className="h-10 shrink-0 bg-surface-1 px-0"
        ariaLabel="Playground inspector panels"
      />

      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-4 pt-2 pb-5">
        <PlaygroundInspectorSection label="active model">
          <div className="grid grid-cols-2 gap-2">
            <PlaygroundActiveModelCell
              label="model"
              value={active?.id ?? model ?? '—'}
              sub={active ? (active.kind === 'local' ? 'local' : 'peer') : undefined}
              mono
            />
            <PlaygroundActiveModelCell
              label="context"
              value={contextLabel ?? '—'}
              sub={contextLabel ? 'cfg' : undefined}
            />
            <PlaygroundActiveModelCell
              label="resident"
              value={residentMiB != null ? (residentMiB / 1024).toFixed(1) : '—'}
              unit="GB"
            />
            <PlaygroundActiveModelCell
              label="ttft"
              value={inspector.lastMetrics.ttftMs != null ? String(Math.round(inspector.lastMetrics.ttftMs)) : '—'}
              unit="ms"
              sub={inspector.lastMetrics.ttftMs != null ? 'last run' : undefined}
            />
          </div>
        </PlaygroundInspectorSection>

        {tab === 'request' ? (
          <PlaygroundInspectorSection
            label={`POST ${inspector.lastRequestUrl ?? '/v1/chat/completions'}`}
            action={requestJson ? <CopyButton text={requestJson} /> : null}
          >
            {inspector.lastRequestUrl ? (
              <div className="flex items-center gap-2 rounded border border-border bg-surface-2 px-2.5 py-2">
                <span className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-accent">
                  POST
                </span>
                <span className="font-mono text-[11px] text-fg-muted">
                  {typeof window !== 'undefined' ? window.location.host : ''}
                  {inspector.lastRequestUrl}
                </span>
              </div>
            ) : null}
            {requestJson ? (
              <pre className={inspectorPreClass}>{requestJson}</pre>
            ) : (
              <EmptyNote>No request sent yet.</EmptyNote>
            )}
          </PlaygroundInspectorSection>
        ) : null}

        {tab === 'response' ? (
          <PlaygroundInspectorSection
            label="response"
            action={inspector.lastResponseText ? <CopyButton text={inspector.lastResponseText} /> : null}
          >
            {inspector.lastResponseText ? (
              <pre className={inspectorPreClass}>{inspector.lastResponseText}</pre>
            ) : (
              <EmptyNote>Run a request to capture its response.</EmptyNote>
            )}
          </PlaygroundInspectorSection>
        ) : null}

        {tab === 'timing' ? (
          <PlaygroundInspectorSection label="timings">
            <PlaygroundTimingBars inspector={inspector} />
            <div className="flex flex-wrap gap-2 font-mono text-[11px] text-fg-dim">
              {inspector.lastMetrics.totalMs != null ? (
                <>
                  <span>total {(inspector.lastMetrics.totalMs / 1000).toFixed(2)} s</span>
                  {inspector.lastMetrics.tokOut != null ? <span>· {inspector.lastMetrics.tokOut} tokens</span> : null}
                  {inspector.lastMetrics.tokPerSec != null ? (
                    <span>· {inspector.lastMetrics.tokPerSec.toFixed(1)} tok/s</span>
                  ) : null}
                </>
              ) : (
                <span className="dim">Run a request to populate timing.</span>
              )}
            </div>
          </PlaygroundInspectorSection>
        ) : null}

        {tab === 'timing' && inspector.efficiency && (
          <PlaygroundInspectorSection label="efficiency">
            <EfficiencyMetrics efficiency={inspector.efficiency} />
          </PlaygroundInspectorSection>
        )}

        {tab === 'events' ? (
          <PlaygroundInspectorSection label="event tape">
            {inspector.events.length ? (
              <div className="pg-event-timeline">
                {inspector.events.map((event, index) => (
                  <div key={event.id} className="pg-event-row">
                    <div className="pg-event-rail" aria-hidden="true">
                      <span className={cn('pg-event-node', `pg-event-node-${event.tag.toLowerCase()}`)} />
                      {index < inspector.events.length - 1 ? <span className="pg-event-line" /> : null}
                    </div>
                    <div className="pg-event-card">
                      <div className="pg-event-meta">
                        <span className="pg-event-time">{formatClock(event.at)}</span>
                        <span className={cn('pg-event-tag', `pg-event-tag-${event.tag.toLowerCase()}`)}>
                          {event.tag}
                        </span>
                      </div>
                      <div className="pg-event-text">{event.text}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyNote>Event tape fills while streaming.</EmptyNote>
            )}
          </PlaygroundInspectorSection>
        ) : null}

        {tab === 'curl' ? (
          <PlaygroundInspectorSection label="curl" action={curlCommand ? <CopyButton text={curlCommand} /> : null}>
            {curlCommand ? (
              <pre className={inspectorPreClass}>{curlCommand}</pre>
            ) : (
              <EmptyNote>Send a request to generate a curl command.</EmptyNote>
            )}
          </PlaygroundInspectorSection>
        ) : null}
      </div>
    </aside>
  )
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 rounded border border-dashed border-border bg-surface-2 px-3 py-2 text-[11px] text-fg-dim">
      {children}
    </p>
  )
}

function formatClock(at: number): string {
  const date = new Date(at)
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  const ms = String(date.getMilliseconds()).padStart(3, '0').slice(0, 1)
  return `${mm}:${ss}.${ms}`
}
