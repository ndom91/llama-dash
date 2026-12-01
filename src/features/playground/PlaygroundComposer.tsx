import { Square } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect } from 'react'
import { cn } from '../../lib/cn'
import { PlaygroundProgressLine } from './PlaygroundProgressLine'

type Props = {
  /** Input area above the toolbar. */
  children: ReactNode
  /** Strip across the top of the card, e.g. the model picker. */
  header?: ReactNode
  /** Left side of the toolbar row: mode toggles and setting chips. */
  toolbar?: ReactNode
  meta: ReactNode
  running: boolean
  /** Shown as the top progress line while running; omit when progress is unknown. */
  progress?: number | null
  canRun: boolean
  onRun: () => void
  onStop: () => void
  runLabel: string
  runIcon: ReactNode
  /** `enter` runs on ↵ (⇧↵ stays a newline), as chat expects; ⌘↵ always runs. */
  runKey?: 'mod-enter' | 'enter'
  hint: ReactNode
  modelHint?: ReactNode
  /** `full` fills a narrow column, such as chat between its rails. */
  width?: '920' | 'full'
}

/** Docked composer card shared by the playground tabs: input on top, one toolbar row along the bottom. */
export function PlaygroundComposer({
  children,
  header,
  toolbar,
  meta,
  running,
  progress = null,
  canRun,
  onRun,
  onStop,
  runLabel,
  runIcon,
  runKey = 'mod-enter',
  hint,
  modelHint,
  width = '920',
}: Props) {
  useEffect(() => {
    if (!running) return
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      // Skip Esc that closed a popup or menu first.
      if (e.key === 'Escape' && !e.defaultPrevented) onStop()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [running, onStop])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    const mod = e.metaKey || e.ctrlKey
    if (!mod && (runKey !== 'enter' || e.shiftKey)) return
    // Also cancels an inner form's implicit submit, so ⌘↵ never triggers it.
    e.preventDefault()
    if (!running && canRun) onRun()
  }

  return (
    <div className={cn('mx-auto w-full', width === '920' && 'max-w-[920px]')}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: captures the run key bubbling from the inputs inside */}
      <div
        className="relative overflow-hidden rounded border border-border-strong bg-surface-0 transition-[border-color] duration-100 focus-within:border-fg-faint"
        onKeyDown={onKeyDown}
      >
        {running && progress != null ? <PlaygroundProgressLine progress={progress} /> : null}
        {header ? (
          <div className="flex min-h-9 items-center gap-3 border-b border-border px-3.5 py-1.5">{header}</div>
        ) : null}
        {children}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2.5 pt-1.5 pb-2.5">
          {toolbar}
          <div className="ml-auto flex items-center gap-3">
            <span className="font-mono text-[11px] text-fg-dim tabular-nums">{meta}</span>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            {running ? (
              <button
                type="button"
                className="flex h-8 items-center gap-2 rounded-sm bg-surface-3 px-3 text-xs font-semibold text-fg transition-[background-color,transform] duration-100 hover:bg-surface-4 active:scale-[0.97]"
                onClick={onStop}
              >
                <Square className="size-2.5 fill-current" strokeWidth={0} aria-hidden="true" />
                Stop
                <kbd className="rounded-sm border border-border-strong px-1 font-mono text-[10px] font-normal text-fg-dim">
                  esc
                </kbd>
              </button>
            ) : (
              <button
                type="button"
                className={cn(
                  'flex h-8 items-center gap-2 rounded-sm px-3 text-xs font-semibold transition-[background-color,transform] duration-100 active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100',
                  canRun ? 'bg-accent text-accent-on hover:bg-accent-strong' : 'bg-surface-3 text-fg-faint',
                )}
                disabled={!canRun}
                onClick={onRun}
              >
                {runIcon}
                {runLabel}
                <kbd className="rounded-sm border border-current/30 px-1 font-mono text-[10px] font-normal opacity-80">
                  {runKey === 'enter' ? '↵' : '⌘↵'}
                </kbd>
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3 font-mono text-[10px] text-fg-faint">
        <span>{hint}</span>
        <span className="truncate">{modelHint}</span>
      </div>
    </div>
  )
}
