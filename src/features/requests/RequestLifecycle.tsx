import { cn } from '../../lib/cn'
import { formatDuration } from '../../lib/format'
import type { RequestPhase } from '../../lib/schemas/request-context'
import { ContextSection } from './ContextSection'

export function RequestLifecycle({ phases, durationMs }: { phases: RequestPhase[]; durationMs: number }) {
  const percent = (ms: number) => (100 * ms) / Math.max(1, durationMs)
  return (
    <ContextSection title="Lifecycle" action={formatDuration(durationMs)}>
      <div className="grid gap-1.5 text-[10.5px] leading-3.5">
        {phases.map(({ name, detail, offsetMs, durationMs: ms }) => {
          const wait = name.startsWith('wait:')
          const color = wait ? 'bg-warn' : name === 'prefill' || name === 'decode' ? 'bg-accent/70' : 'bg-fg-dim'
          const offset = Math.min(percent(offsetMs), 99.4)
          const width = Math.min(100 - offset, Math.max(0.6, percent(ms)))
          return (
            <div
              key={name}
              title={
                name === 'upstream: tokenize'
                  ? 'Proxy time waiting for the context error, including network transit'
                  : undefined
              }
              className="grid grid-cols-[minmax(0,1fr)_46px] gap-x-2 gap-y-0.5"
            >
              <span className="wrap-anywhere">
                {name}
                {detail && (
                  <>
                    {wait ? ' ' : ' · '}
                    {detail}
                  </>
                )}
              </span>
              <span className="text-right text-fg">{ms > 0 && ms < 1 ? '<1ms' : formatDuration(Math.round(ms))}</span>
              <div className="h-1.5 bg-surface-3" aria-hidden>
                <div className={cn('h-full', color)} style={{ marginLeft: `${offset}%`, width: `${width}%` }} />
              </div>
            </div>
          )
        })}
      </div>
    </ContextSection>
  )
}
