import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

type Props = {
  label: string
  children: ReactNode
  /** Grey fill for the chip the eye should land on first (e.g. voice). */
  filled?: boolean
}

/** `LABEL value ▾` control for a composer toolbar. Give the inner control its own aria-label. */
export function PlaygroundComposerChip({ label, children, filled = false }: Props) {
  return (
    <div className={cn('flex h-7 items-center gap-2 rounded-sm px-2.5', filled ? 'bg-surface-2' : 'px-1')}>
      <span
        className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-faint"
        aria-hidden="true"
      >
        {label}
      </span>
      {children}
    </div>
  )
}

/** Shared classes for a native select or text input inside a chip. */
export const chipControlClass =
  'min-w-0 border-0 bg-transparent py-0 font-mono text-xs text-fg outline-none placeholder:text-fg-faint'
