import { Link } from '@tanstack/react-router'
import type { RequestDiagnosis } from '../../lib/schemas/request-context'
import { ContextSection } from './ContextSection'

const prose =
  'm-0 wrap-anywhere font-plex-sans text-[12.5px] leading-[1.55] text-fg-muted [&_strong]:font-medium [&_strong]:text-fg [&_code]:font-plex-mono [&_code]:text-[11px] [&_code]:text-fg'
const bar = 'mt-3 flex h-2.5 bg-surface-3'
const legend = 'mt-1.5 flex justify-between text-[10px] text-fg-dim [&_b]:font-normal [&_b]:text-fg'
const fix = 'mt-1.5 inline-block wrap-anywhere text-accent hover:underline'
const number = new Intl.NumberFormat('en')

export function RequestDiagnosisPanel({
  diagnosis,
  model,
  durationMs,
}: {
  diagnosis: RequestDiagnosis
  model: string | null
  durationMs: number
}) {
  if (diagnosis.kind === 'exceed_context_size_error') {
    const { prompt, context, tools } = diagnosis
    return (
      <ContextSection title="Diagnosis">
        <p className={prose}>
          <strong>Prompt is {(prompt / context).toFixed(1)}× the context window.</strong> {number.format(prompt)} tokens
          against <code>n_ctx</code> {number.format(context)}
          {model && <> on {model}</>}.
          {tools && (
            <>
              {' '}
              {tools.percent}% of the request is tool definitions ({tools.count} {tools.count === 1 ? 'tool' : 'tools'}
              ).
            </>
          )}
        </p>
        <div aria-hidden className={bar}>
          <span className="bg-accent/55" style={{ width: `${(100 * context) / prompt}%` }} />
          <span className="flex-1 bg-err/75" />
        </div>
        <div className={legend}>
          <span>0</span>
          <span>
            n_ctx <b>{number.format(context)}</b>
          </span>
          <span>
            prompt <b>{number.format(prompt)}</b>
          </span>
        </div>
        <Link to="/config" search={{ model: model ?? undefined }} className={fix}>
          Config › {model && <>{model} › </>}context size →
        </Link>
      </ContextSection>
    )
  }
  const { waitMs, unloaded } = diagnosis
  const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)}s`
  const inference = seconds(durationMs - waitMs)
  return (
    <ContextSection title="Slow request" warning>
      <p className={prose}>
        <strong>
          Cold start: {seconds(waitMs)} of {seconds(durationMs)} was spent loading the model.
        </strong>{' '}
        {diagnosis.model} wasn’t resident
        {unloaded && (
          <>
            , so llama-swap unloaded <code>{unloaded}</code> and loaded it first
          </>
        )}
        . Inference itself took {inference}.
      </p>
      <div aria-hidden className={bar}>
        <span className="bg-warn/80" style={{ width: `${(100 * waitMs) / durationMs}%` }} />
        <span className="flex-1 bg-accent/55" />
      </div>
      <div className={legend}>
        <span>
          load <b>{seconds(waitMs)}</b>
        </span>
        <span>
          inference <b>{inference}</b>
        </span>
      </div>
      <Link to="/models/$id" params={{ id: diagnosis.model }} className={fix}>
        Models › {diagnosis.model} · ttl →
      </Link>
    </ContextSection>
  )
}
