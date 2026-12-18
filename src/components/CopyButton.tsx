import { Check, Copy, Link } from 'lucide-react'
import { cn } from '../lib/cn'
import { TextSwap } from './TextSwap'
import { useCopyToClipboard } from '../lib/use-copy-to-clipboard'

type CopyButtonVariant = 'text' | 'icon' | 'button'
type CopyButtonIcon = 'copy' | 'link'

type Props = {
  text: string | (() => string)
  label?: string
  ariaLabel?: string
  variant?: CopyButtonVariant
  icon?: CopyButtonIcon
  className?: string
  iconStrokeWidth?: number
  stopPropagation?: boolean
}

const variantClasses: Record<CopyButtonVariant, string> = {
  text: 'inline-flex items-center gap-1 rounded-sm border border-transparent px-1.5 py-1 text-[11px] text-fg-dim transition-[background-color,border-color,color,transform] hover:border-border hover:bg-surface-2 hover:text-fg active:scale-[0.97] focus-visible:outline-none focus-visible:shadow-focus',
  icon: 'flex h-6 w-6 items-center justify-center rounded-sm bg-transparent text-fg-dim transition-[background-color,color,transform] duration-100 hover:bg-surface-1 hover:text-fg active:scale-[0.96] focus-visible:outline-none focus-visible:shadow-focus',
  button: 'btn btn-ghost btn-sm',
}

export function CopyButton({
  text,
  label = 'copy',
  ariaLabel,
  variant = 'text',
  icon = 'copy',
  className,
  iconStrokeWidth = 2,
  stopPropagation = false,
}: Props) {
  const { copied, copy: copyText } = useCopyToClipboard(1500)
  const Icon = icon === 'link' ? Link : Copy

  const copy = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) event.stopPropagation()
    void copyText(typeof text === 'function' ? text() : text)
  }

  return (
    <button type="button" className={cn(className ?? variantClasses[variant])} onClick={copy} aria-label={ariaLabel}>
      <span className={cn('copy-icon-swap', copied && 'copy-icon-swap-done')}>
        <Icon className="copy-icon-swap-from size-3 shrink-0" strokeWidth={iconStrokeWidth} aria-hidden="true" />
        <Check className="copy-icon-swap-to size-3 shrink-0 text-ok" strokeWidth={2} aria-hidden="true" />
      </span>
      {variant === 'icon' ? null : <TextSwap on={copied} idle={label} active="copied" />}
    </button>
  )
}
