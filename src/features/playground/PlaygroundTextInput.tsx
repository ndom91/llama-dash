import { useLayoutEffect, useRef } from 'react'
import { cn } from '../../lib/cn'

const LINE_HEIGHT_PX = 24
const MAX_LINES = 10
const VERTICAL_PADDING_PX = 22

type Props = {
  id: string
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  running?: boolean
  disabled?: boolean
  rows?: number
}

/** Composer textarea: grows from `rows` to 10 lines, then scrolls. */
export function PlaygroundTextInput({
  id,
  label,
  placeholder,
  value,
  onChange,
  running = false,
  disabled = false,
  rows = 3,
}: Props) {
  const ref = useRef<HTMLTextAreaElement | null>(null)

  // Runs on every value change so sample chips and clears resize too, not only typing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: value drives the measurement
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, LINE_HEIGHT_PX * MAX_LINES + VERTICAL_PADDING_PX)}px`
  }, [value])

  return (
    <textarea
      ref={ref}
      id={id}
      aria-label={label}
      rows={rows}
      className={cn(
        'block w-full resize-none overflow-y-auto border-0 bg-transparent px-4 pt-3.5 pb-2 text-[13px] leading-6 text-fg outline-none transition-[color] duration-150 placeholder:text-fg-faint disabled:cursor-not-allowed',
        running && 'text-fg-dim',
      )}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      spellCheck={false}
      autoComplete="off"
    />
  )
}
