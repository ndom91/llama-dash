import { Switch } from '../../components/Switch'

type Props = {
  title: string
  description: string
  enabled: boolean
  disabled?: boolean
  onToggle: () => void
}

export function SettingsToggleRow({ title, description, enabled, disabled, onToggle }: Props) {
  return (
    <div className="flex items-center justify-between gap-4 rounded border border-border bg-surface-2 p-3">
      <div>
        <div className="font-mono text-xs font-semibold text-fg">{title}</div>
        <div className="mt-1 font-mono text-[11px] leading-relaxed text-fg-dim">{description}</div>
      </div>
      <Switch
        checked={enabled}
        disabled={disabled}
        onCheckedChange={onToggle}
        aria-label={`${enabled ? 'Disable' : 'Enable'} ${title.toLowerCase()}`}
      />
    </div>
  )
}
