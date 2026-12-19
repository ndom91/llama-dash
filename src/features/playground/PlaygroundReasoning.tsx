import { useEffect } from 'react'
import { useModelReasoningEffort } from '../../lib/queries'
import type { ApiModel } from '../../lib/schemas/model'
import type { SamplingParams } from '../../lib/schemas/playground'
import { reasoningEffortForOff } from '../../lib/stream-chat'
import { PlaygroundSessionSection } from './PlaygroundSessionSection'

type Props = {
  model: ApiModel | undefined
  mode: SamplingParams['reasoningMode']
  effort: SamplingParams['reasoningEffort']
  onChange: (value: Partial<SamplingParams>) => void
}

function effortLabel(level: string) {
  return level === 'xhigh' ? 'Extra high' : level.charAt(0).toUpperCase() + level.slice(1)
}

export function PlaygroundReasoning({ model, mode, effort, onChange }: Props) {
  const supportsMode = model?.kind === 'local'
  const levels = useModelReasoningEffort(model)
  const effortLevels = (levels ?? (supportsMode && effort ? [effort] : [])).filter(
    (level) => !supportsMode || (level !== 'off' && level !== 'none'),
  )

  useEffect(() => {
    if (effort == null) return
    if (supportsMode && (effort === 'none' || effort === 'off')) {
      onChange({ reasoningMode: 'off', reasoningEffort: null })
    } else if (levels && !levels.includes(effort)) {
      onChange({ reasoningEffort: null })
    } else if (supportsMode && mode === 'default') {
      // Older settings could store a specific effort alongside the model default.
      onChange({ reasoningMode: 'on' })
    }
  }, [effort, levels, mode, onChange, supportsMode])

  if (!supportsMode && effortLevels.length === 0) return null

  const label = supportsMode ? 'Reasoning' : 'Reasoning effort'
  const offEffort = reasoningEffortForOff(levels)
  const selectedMode = supportsMode ? mode : 'default'
  const value = selectedMode !== 'off' && effort && effortLevels.includes(effort) ? `effort:${effort}` : selectedMode

  return (
    <PlaygroundSessionSection label={label}>
      <select
        aria-label={label}
        className="select-native w-full rounded-sm border border-border bg-surface-2 px-2 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
        value={value}
        onChange={(e) => {
          const next = e.target.value
          if (next === 'default' || next === 'on' || next === 'off') {
            onChange({ reasoningMode: next, reasoningEffort: null })
          } else {
            onChange({ reasoningMode: supportsMode ? 'on' : 'default', reasoningEffort: next.slice('effort:'.length) })
          }
        }}
      >
        <option value="default">Model default</option>
        {supportsMode ? (
          <>
            <option value="off">
              {offEffort === 'off' || offEffort === 'none' ? 'Off' : `Off if supported, else ${effortLabel(offEffort)}`}
            </option>
            <option value="on">On · Default effort</option>
          </>
        ) : null}
        {effortLevels.map((level) => (
          <option key={level} value={`effort:${level}`}>
            {supportsMode ? 'On · ' : ''}
            {effortLabel(level)}
          </option>
        ))}
      </select>
    </PlaygroundSessionSection>
  )
}
