import { StatusDot, stateTone } from '../../components/StatusDot'
import { useModels } from '../../lib/queries'
import type { EndpointType } from '../connect/endpointTypes'
import { playgroundModels } from './playgroundModelFilter'

type Props = {
  id: string
  /** Lists only models whose capabilities support this type. */
  type: EndpointType
  value: string
  onChange: (model: string) => void
}

/** Model picker for the composer header strip, grouped into local and peer models. */
export function PlaygroundModelSelect({ id, type, value, onChange }: Props) {
  const { data } = useModels()
  const models = playgroundModels(data ?? [], type, value)
  const localModels = models.filter((m) => m.kind === 'local')
  const peerModels = models.filter((m) => m.kind === 'peer')
  const selected = localModels.find((m) => m.id === value)

  return (
    <label className="flex min-w-0 items-center gap-2.5" htmlFor={id}>
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-faint">model</span>
      {selected ? <StatusDot tone={stateTone(selected.state, selected.running)} /> : null}
      <select
        id={id}
        className="select-native field-sizing-content min-w-0 max-w-full border-0 bg-transparent py-0 font-mono text-xs font-medium text-fg outline-none"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">select a model…</option>
        {localModels.length > 0 ? (
          <optgroup label="Local">
            {localModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
                {m.running ? ' ●' : ''}
              </option>
            ))}
          </optgroup>
        ) : null}
        {peerModels.length > 0 ? (
          <optgroup label="Peers">
            {peerModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
    </label>
  )
}
