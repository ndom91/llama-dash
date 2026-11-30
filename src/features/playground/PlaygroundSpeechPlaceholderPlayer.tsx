import { Download, Play } from 'lucide-react'

// Fixed bar heights so the placeholder does not flicker between renders.
const PLACEHOLDER_BARS = Array.from({ length: 64 }, (_, index) => ({
  id: `bar-${index}`,
  height: 10 + ((index * 37) % 29),
}))

/** Disabled player row shown while audio is still rendering. */
export function PlaygroundSpeechPlaceholderPlayer({ totalLabel, format }: { totalLabel: string; format: string }) {
  return (
    <div className="rounded border border-border bg-surface-1 p-2.5" aria-hidden="true">
      <div className="flex flex-row items-center gap-3">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-3 text-fg-faint">
          <Play className="size-3.5 shrink-0" strokeWidth={2.5} />
        </span>
        <span className="mono min-w-[6.5rem] text-[11px] text-fg-faint">– / {totalLabel}</span>
        <div className="flex h-16 min-w-0 flex-1 items-center justify-between gap-[3px] overflow-hidden rounded border border-border bg-surface-0 px-2 py-2">
          {PLACEHOLDER_BARS.map((bar) => (
            <span key={bar.id} className="w-1 rounded-full bg-fg-faint/20" style={{ height: `${bar.height}px` }} />
          ))}
        </div>
        <span className="flex h-7 shrink-0 items-center gap-1 rounded-sm bg-surface-2 px-2 font-mono text-[10px] text-fg-faint">
          {format}
          <Download className="size-3 shrink-0" strokeWidth={2} />
        </span>
      </div>
    </div>
  )
}
