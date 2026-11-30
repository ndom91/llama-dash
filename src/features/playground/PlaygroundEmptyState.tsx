import type { ReactNode } from 'react'

export type PlaygroundSample = { label: string; text: string }

type Props = {
  icon: ReactNode
  title: string
  children: ReactNode
  samples?: PlaygroundSample[]
  onSample?: (text: string) => void
}

/** Centered first-visit state for a playground feed, with optional sample chips. */
export function PlaygroundEmptyState({ icon, title, children, samples = [], onSample }: Props) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <span className="text-fg-faint" aria-hidden="true">
        {icon}
      </span>
      <div className="text-base font-semibold text-fg">{title}</div>
      <p className="font-mono text-[11px] leading-5 text-fg-dim">{children}</p>
      {samples.length > 0 && onSample ? (
        <div className="mt-2 flex flex-wrap justify-center gap-2.5">
          {samples.map((sample) => (
            <button
              key={sample.label}
              type="button"
              className="rounded-sm border border-border-strong bg-transparent px-3 py-1.5 font-mono text-[11px] text-fg-muted transition-[background-color,color,border-color] duration-100 hover:border-fg-faint hover:bg-surface-1 hover:text-fg active:scale-[0.98]"
              onClick={() => onSample(sample.text)}
            >
              {sample.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
