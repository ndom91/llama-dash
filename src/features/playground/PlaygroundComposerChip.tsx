import type { ReactNode } from 'react'

type Props = {
  label: string
  children: ReactNode
}

/** `LABEL value ▾` control for a composer toolbar. Give the inner control its own aria-label. */
export function PlaygroundComposerChip({ label, children }: Props) {
  return (
    <div className="flex h-7 items-center gap-2 rounded-sm bg-surface-2 px-2.5">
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
