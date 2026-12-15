import { StatusDot } from '../../components/StatusDot'
import { cn } from '../../lib/cn'
import type { NetworkOutcome as Outcome } from '../../lib/schemas/network'
import { outcomeTone } from './networkFormat'

const LABEL = { ok: 'text-ok', warn: 'text-warn', err: 'text-err' } as const

/** `dotOnly` keeps the outcome name for screen readers. */
export function NetworkOutcome({
  outcome,
  dotOnly,
  className,
}: {
  outcome: Outcome
  dotOnly?: boolean
  className?: string
}) {
  const tone = outcomeTone(outcome)
  return (
    <span className={cn('inline-flex items-baseline gap-1.5 leading-none whitespace-nowrap', className)}>
      <StatusDot tone={tone} />
      <span className={dotOnly ? 'sr-only' : cn('mono', LABEL[tone])}>{outcome}</span>
    </span>
  )
}
