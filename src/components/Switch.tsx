import { cn } from '../lib/cn'

type Props = {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** Accessible name; the visible label usually sits next to the switch. */
  'aria-label': string
  disabled?: boolean
}

/** On/off toggle used by settings rows and the Network page's ProxyOff state. */
export function Switch({ checked, onCheckedChange, disabled, ...props }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={props['aria-label']}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'motion-toggle relative inline-flex h-5 w-8 shrink-0 cursor-pointer items-center rounded-full border disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'border-accent bg-accent/30' : 'border-border bg-surface-3',
      )}
    >
      <span
        className={cn(
          'motion-toggle-thumb inline-block h-3.5 w-3.5 rounded-full bg-fg',
          checked ? 'translate-x-[14px]' : 'translate-x-[2px]',
        )}
      />
    </button>
  )
}
