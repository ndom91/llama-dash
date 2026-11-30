import { useModels } from '../../lib/queries'

type Props = {
  id: string
  value: string
  onChange: (model: string) => void
}

/** `MODEL` select for a playground settings bar, grouped into local and peer models. */
export function PlaygroundModelSelect({ id, value, onChange }: Props) {
  const { data: models } = useModels()
  const localModels = models?.filter((m) => m.kind === 'local') ?? []
  const peerModels = models?.filter((m) => m.kind === 'peer') ?? []

  return (
    <label className="flex min-w-[220px] items-center gap-3" htmlFor={id}>
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-fg-faint">model</span>
      <select
        id={id}
        className="select-native min-w-0 border-0 bg-transparent py-0 font-mono text-xs text-fg outline-none"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">select…</option>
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
