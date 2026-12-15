import { cn } from '../../lib/cn'
import type { NetworkOutcome as Outcome } from '../../lib/schemas/network'
import { outcomeTone } from './networkFormat'

const DOT = { ok: 'bg-ok', warn: 'bg-warn', err: 'bg-err' } as const

/** 6px state dot plus the outcome name; `dotOnly` keeps the name for screen readers only. */
export function NetworkOutcome({
  outcome,
  dotOnly,
  className,
}: {
  outcome: Outcome
  dotOnly?: boolean
  className?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <span className={cn('size-1.5 shrink-0 rounded-full', DOT[outcomeTone(outcome)])} aria-hidden="true" />
      <span className={dotOnly ? 'sr-only' : undefined}>{outcome}</span>
    </span>
  )
}
