import { Square, Volume2 } from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'
import { SegmentedControl } from '../../components/SegmentedControl'
import { cn } from '../../lib/cn'
import { SPEECH_FORMATS } from '../../lib/use-playground-speech'
import { PlaygroundSpeechProgressLine } from './PlaygroundSpeechProgressLine'

export type SpeechMode = 'text' | 'article'

const MODE_OPTIONS = [
  { value: 'text', label: 'Text' },
  { value: 'article', label: 'Article' },
] as const

type Props = {
  mode: SpeechMode
  onModeChange: (mode: SpeechMode) => void
  children: ReactNode
  voices: string[] | null
  voice: string
  onVoiceChange: (voice: string) => void
  format: string
  onFormatChange: (format: string) => void
  meta: ReactNode
  /** Set while rendering; drives the top progress line. */
  progress: number | null
  canRun: boolean
  onRun: () => void
  onStop: () => void
  hint: ReactNode
  modelHint: ReactNode
}

const chipLabel = 'font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-faint'

/** Docked composer shared by Text and Article modes: input on top, one toolbar row along the bottom. */
export function PlaygroundSpeechComposer({
  mode,
  onModeChange,
  children,
  voices,
  voice,
  onVoiceChange,
  format,
  onFormatChange,
  meta,
  progress,
  canRun,
  onRun,
  onStop,
  hint,
  modelHint,
}: Props) {
  const running = progress != null

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
    // Also cancels the URL form's implicit submit, so ⌘↵ never extracts.
    e.preventDefault()
    if (!running && canRun) onRun()
  }

  return (
    <div className="mx-auto w-full max-w-[920px]">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: captures ⌘↵ bubbling from the inputs inside */}
      <div
        className="relative overflow-hidden rounded border border-border-strong bg-surface-0 transition-[border-color] duration-100 focus-within:border-fg-faint"
        onKeyDown={onKeyDown}
      >
        {running ? <PlaygroundSpeechProgressLine progress={progress} /> : null}
        {children}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2.5 pt-1.5 pb-2.5">
          <SegmentedControl
            legend="Speech input mode"
            options={MODE_OPTIONS}
            value={mode}
            onChange={onModeChange}
            variant="theme"
          />
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <div className="flex h-7 items-center gap-2 rounded-sm bg-surface-2 px-2.5">
            <span className={chipLabel} aria-hidden="true">
              voice
            </span>
            {voices ? (
              <select
                aria-label="Voice"
                className="select-native min-w-0 border-0 bg-transparent py-0 font-mono text-xs text-fg outline-none"
                value={voice}
                onChange={(e) => onVoiceChange(e.target.value)}
              >
                <option value="">default</option>
                {voices.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label="Voice"
                className="w-24 min-w-0 border-0 bg-transparent font-mono text-xs text-fg outline-none placeholder:text-fg-faint"
                placeholder="default"
                value={voice}
                onChange={(e) => onVoiceChange(e.target.value)}
              />
            )}
          </div>
          <label className="flex h-7 items-center gap-2 px-1">
            <span className={chipLabel}>format</span>
            <select
              className="select-native min-w-0 border-0 bg-transparent py-0 font-mono text-xs text-fg outline-none"
              value={format}
              onChange={(e) => onFormatChange(e.target.value)}
            >
              {SPEECH_FORMATS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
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
                <Volume2 className="size-3.5" strokeWidth={2} aria-hidden="true" />
                {mode === 'text' ? 'Speak' : 'Read aloud'}
                <kbd className="rounded-sm border border-current/30 px-1 font-mono text-[10px] font-normal opacity-80">
                  ⌘↵
                </kbd>
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3 font-mono text-[10px] text-fg-faint">
        <span>{hint}</span>
        <span>{modelHint}</span>
      </div>
    </div>
  )
}
