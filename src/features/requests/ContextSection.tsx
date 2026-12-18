import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export function ContextSection({
  title,
  action,
  warning,
  children,
}: {
  title: string
  action?: ReactNode
  warning?: boolean
  children: ReactNode
}) {
  return (
    <section className="border-b border-border px-4 py-3.5 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2
          className={cn(
            'm-0 min-w-0 wrap-anywhere text-[9.5px] leading-3.5 font-normal tracking-[.16em] uppercase',
            warning ? 'text-warn' : 'text-fg-dim',
          )}
        >
          {title}
        </h2>
        {action && <span className="shrink-0 text-[10.5px] text-accent [&_a:hover]:underline">{action}</span>}
      </div>
      {children}
    </section>
  )
}
