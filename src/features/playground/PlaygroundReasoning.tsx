import { useEffect, useId } from 'react'
import { useModelReasoningEffort } from '../../lib/queries'
import type { SamplingParams } from '../../lib/schemas/playground'
import { PlaygroundSessionSection } from './PlaygroundSessionSection'

type Props = {
  model: string
  running: boolean
  supportsMode: boolean
  mode: SamplingParams['reasoningMode']
  effort: SamplingParams['reasoningEffort']
  onChange: (value: Partial<SamplingParams>) => void
}

const MODES = [
  { value: 'default', label: 'Model default' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
] as const

export function PlaygroundReasoning({ model, running, supportsMode, mode, effort, onChange }: Props) {
  const modeGroup = useId()
  const { data: levels } = useModelReasoningEffort(model, running)
  const effortLevels = levels?.filter((level) => !supportsMode || (level !== 'off' && level !== 'none')) ?? []

  useEffect(() => {
    if (effort == null) return
    if (supportsMode && (effort === 'none' || effort === 'off')) {
      onChange({ reasoningMode: 'off', reasoningEffort: null })
    } else if (levels && !levels.includes(effort)) {
      onChange({ reasoningEffort: null })
    }
  }, [effort, levels, onChange, supportsMode])

  if (!supportsMode && effortLevels.length === 0) return null

  return (
    <PlaygroundSessionSection label={supportsMode ? 'reasoning' : 'reasoning effort'}>
      {supportsMode ? (
        <fieldset className="flex min-w-0 rounded border border-border bg-surface-2 p-0.5">
          <legend className="sr-only">Reasoning</legend>
          {MODES.map(({ value, label }) => (
            <label key={value} className="relative flex-1 cursor-pointer">
              <input
                type="radio"
                name={modeGroup}
                value={value}
                checked={mode === value}
                onChange={() => onChange({ reasoningMode: value })}
                className="peer sr-only"
              />
              <span className="flex min-h-10 items-center justify-center whitespace-nowrap rounded-sm px-1.5 font-mono text-[11px] text-fg-muted hover:text-fg peer-checked:bg-surface-3 peer-checked:font-semibold peer-checked:text-fg peer-focus-visible:outline peer-focus-visible:outline-accent">
                {label}
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {effortLevels.length > 0 ? (
        <label className="flex flex-col gap-1">
          <span className={supportsMode ? 'font-mono text-[11px] text-fg-muted' : 'sr-only'}>Reasoning effort</span>
          <select
            className="select-native w-full rounded-sm border border-border bg-surface-2 px-2 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            value={effort ?? ''}
            disabled={supportsMode && mode === 'off'}
            onChange={(e) => onChange({ reasoningEffort: e.target.value || null })}
          >
            <option value="">template default</option>
            {effortLevels.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </PlaygroundSessionSection>
  )
}
