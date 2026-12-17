import { useState } from 'react'
import { NumberInput } from '../../components/NumberInput'

type Props = {
  id: string
  value: number | undefined
  min: number
  max: number
  buttonStep: number
  suffix: string
  disabled: boolean
  onSave: (value: number) => void
}

export function SettingsNumberInput({ value, onSave, buttonStep, ...props }: Props) {
  const [draft, setDraft] = useState<string>()
  const commit = (next: number) => {
    setDraft(undefined)
    if (Number.isInteger(next) && next >= props.min && next <= props.max && next !== value) onSave(next)
  }
  return (
    <NumberInput
      {...props}
      value={draft ?? value ?? ''}
      onChange={(event) => setDraft(event.target.value)}
      onStep={(direction) => {
        if (value !== undefined) commit(Math.min(props.max, Math.max(props.min, value + direction * buttonStep)))
      }}
      onBlur={(event) => commit(event.currentTarget.valueAsNumber)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}
