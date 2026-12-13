import { cn } from '../lib/cn'

type Tone = 'ok' | 'warn' | 'err' | 'idle'

const toneStyles: Record<Tone, string> = {
  ok: 'bg-ok shadow-[0_0_6px_var(--ok)]',
  warn: 'bg-warn shadow-[0_0_6px_var(--warn)]',
  err: 'bg-err shadow-[0_0_6px_var(--err)]',
  idle: 'bg-transparent border border-fg-faint shadow-none',
}

export function StatusDot({ tone, live = false }: { tone: Tone; live?: boolean }) {
  const pulse = live && (tone === 'ok' || tone === 'warn')
  return (
    <span
      className={cn(
        'relative size-2 rounded-pill shrink-0 inline-block transition-[background-color,box-shadow] duration-[180ms]',
        toneStyles[tone],
      )}
      aria-hidden="true"
    >
      {pulse && (
        <span
          className={cn(
            'pointer-events-none absolute inset-0 rounded-pill motion-reduce:hidden',
            tone === 'ok'
              ? 'shadow-[0_0_12px_var(--ok)] animate-pulse-ok'
              : 'shadow-[0_0_10px_var(--warn)] animate-pulse-warn',
          )}
        />
      )}
    </span>
  )
}

export function stateTone(state: string, running: boolean): Tone {
  if (!running) return 'idle'
  switch (state) {
    case 'ready':
      return 'ok'
    case 'starting':
    case 'stopping':
      return 'warn'
    case 'stopped':
    case 'shutdown':
      return 'idle'
    default:
      return 'warn'
  }
}
