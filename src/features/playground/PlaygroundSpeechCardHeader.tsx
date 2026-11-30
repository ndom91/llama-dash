import { Square, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tooltip } from '../../components/Tooltip'

type Props = {
  label: ReactNode
  /** Meta groups, rendered with a wider gap between them. */
  meta: ReactNode[]
  action: 'remove' | 'stop'
  onAction: () => void
}

/** Shared feed-card header: kicker label, right-aligned meta, then ✕ or ■. */
export function PlaygroundSpeechCardHeader({ label, meta, action, onAction }: Props) {
  const actionLabel = action === 'stop' ? 'Stop' : 'Remove'
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-faint">{label}</span>
      <div className="flex min-w-0 items-center gap-3 font-mono text-[11px] text-fg-dim">
        {meta.map((group, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: meta groups are positional
          <span key={index} className="truncate">
            {group}
          </span>
        ))}
        <Tooltip label={actionLabel}>
          <button
            type="button"
            className="flex size-4 shrink-0 items-center justify-center rounded-sm text-fg-dim transition-[background-color,color,transform] duration-100 hover:bg-surface-2 hover:text-fg active:scale-[0.96]"
            onClick={onAction}
            aria-label={action === 'stop' ? 'Stop rendering' : 'Remove speech result'}
          >
            {action === 'stop' ? (
              <Square className="size-2.5 fill-current" strokeWidth={0} />
            ) : (
              <X className="size-3" strokeWidth={2} />
            )}
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
