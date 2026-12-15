import type { ReactNode } from 'react'

export function LogHeader({ children }: { children: ReactNode }) {
  return (
    <div className="@container/header panel-head shrink-0 bg-transparent px-4">
      <span className="panel-title">Log</span>
      {children}
      <span className="ml-auto hidden font-mono text-[11px] text-fg-dim @min-[600px]/header:block">
        ↑↓ navigate · ⏎ open · / search
      </span>
    </div>
  )
}
