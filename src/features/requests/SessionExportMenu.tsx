import { Braces, Check, ChevronDown, Copy, Download, FileText } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import type { SessionExportFormat } from './sessionExport'

const COPIED_MS = 1200

type ItemId = SessionExportFormat | 'copy-id' | 'copy-jsonl'

type Item = {
  id: ItemId
  group: 'Download' | 'Copy'
  label: string
  copiedLabel?: string
  subtitle?: string
  warning?: boolean
  shortcut?: string
  icon: ReactNode
  disabled?: boolean
}

export function SessionExportMenu({
  sessionId,
  requestCount,
  incomplete,
  missingBodies,
  busy,
  focusRing,
  onDownload,
  onCopyJsonl,
}: {
  sessionId: string
  requestCount: number
  incomplete: boolean
  /** Loaded requests whose request body was not captured. */
  missingBodies: number
  busy: boolean
  focusRing: string
  onDownload: (format: SessionExportFormat) => void
  /** Resolves true once the clipboard write succeeded. */
  onCopyJsonl: () => Promise<boolean>
}) {
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Bumped on every close so a slow copy cannot reopen state on a closed menu.
  const run = useRef(0)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [copied, setCopied] = useState<ItemId | null>(null)
  const [copying, setCopying] = useState<ItemId | null>(null)

  const rawBlocked = missingBodies > 0
  const items: Item[] = [
    {
      id: 'jsonl',
      group: 'Download',
      label: 'Raw JSONL',
      subtitle: rawBlocked
        ? `Input capture is off for ${missingBodies} of ${requestCount}${incomplete ? ' loaded' : ''} requests`
        : `${requestCount}${incomplete ? '+' : ''} ${requestCount === 1 && !incomplete ? 'request' : 'requests'}, as captured`,
      warning: rawBlocked,
      shortcut: 'j',
      icon: <Braces />,
      disabled: rawBlocked,
    },
    {
      id: 'md',
      group: 'Download',
      label: 'Markdown',
      subtitle: 'Conversation transcript',
      shortcut: 'm',
      icon: <FileText />,
    },
    { id: 'copy-id', group: 'Copy', label: 'Session ID', copiedLabel: 'Copied session ID', icon: <Copy /> },
    {
      id: 'copy-jsonl',
      group: 'Copy',
      label: 'JSONL to clipboard',
      copiedLabel: 'Copied JSONL',
      icon: <Braces />,
      disabled: rawBlocked,
    },
  ]
  const enabled = items.flatMap((item, index) => (item.disabled ? [] : [index]))

  const close = useCallback((restoreFocus: boolean) => {
    run.current += 1
    clearTimeout(timer.current)
    setOpen(false)
    setCopied(null)
    setCopying(null)
    if (restoreFocus) triggerRef.current?.focus()
  }, [])
  const openMenu = () => {
    setActive(enabled[0] ?? 0)
    setOpen(true)
  }

  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (open) itemRefs.current[active]?.focus({ preventScroll: true })
  }, [open, active])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) close(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, close])

  const activate = async (item: Item) => {
    if (item.disabled || busy || copying) return
    if (item.id === 'jsonl' || item.id === 'md') {
      close(true)
      onDownload(item.id)
      return
    }
    const token = run.current
    setCopying(item.id)
    const ok =
      item.id === 'copy-id'
        ? await navigator.clipboard.writeText(sessionId).then(
            () => true,
            () => false,
          )
        : await onCopyJsonl()
    if (token !== run.current) return
    setCopying(null)
    if (!ok) return
    setCopied(item.id)
    timer.current = setTimeout(() => close(true), COPIED_MS)
  }

  const move = (step: 1 | -1) => {
    const position = enabled.indexOf(active)
    setActive(enabled[(position + step + enabled.length) % enabled.length] ?? active)
  }

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const key = event.key
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      move(key === 'ArrowDown' ? 1 : -1)
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault()
      setActive((key === 'Home' ? enabled[0] : enabled.at(-1)) ?? active)
    } else if (key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (key === 'Tab') {
      close(false)
    } else {
      const item = items.find((candidate) => candidate.shortcut === key.toLowerCase())
      if (!item) return
      event.preventDefault()
      void activate(item)
    }
  }

  const announcement = items.find((item) => item.id === copied)?.copiedLabel

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        className={cn('btn btn-sm', focusRing)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return
          event.preventDefault()
          if (!open) openMenu()
        }}
      >
        <Download aria-hidden="true" className="size-3.5 text-fg-dim" />
        Export
        <ChevronDown
          aria-hidden="true"
          className={cn('size-3 text-fg-dim transition-transform duration-150 ease-in-out', open && 'rotate-180')}
        />
      </button>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Export session"
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
          className="absolute top-full right-0 z-40 mt-2 w-[17rem] overflow-hidden rounded border border-border-strong bg-surface-2 py-1 font-mono text-xs shadow-lg outline-none"
        >
          {(['Download', 'Copy'] as const).map((group, groupIndex) => (
            // biome-ignore lint/a11y/useSemanticElements: a <fieldset> is not valid inside role="menu"
            <div
              key={group}
              role="group"
              aria-labelledby={`${menuId}-${group}`}
              className={cn(groupIndex > 0 && 'mt-1 border-t border-border pt-1')}
            >
              <div
                id={`${menuId}-${group}`}
                className="px-3 pt-1.5 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-fg-faint"
              >
                {group}
              </div>
              {items.map((item, index) =>
                item.group === group ? (
                  <MenuRow
                    key={item.id}
                    item={item}
                    active={active === index}
                    copied={copied === item.id}
                    copying={copying === item.id}
                    buttonRef={(node) => {
                      itemRefs.current[index] = node
                    }}
                    onHover={() => !item.disabled && setActive(index)}
                    onSelect={() => void activate(item)}
                  />
                ) : null,
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function MenuRow({
  item,
  active,
  copied,
  copying,
  buttonRef,
  onHover,
  onSelect,
}: {
  item: Item
  active: boolean
  copied: boolean
  copying: boolean
  buttonRef: (node: HTMLButtonElement | null) => void
  onHover: () => void
  onSelect: () => void
}) {
  const subtitle = copying ? 'Collecting requests…' : item.subtitle
  return (
    <button
      ref={buttonRef}
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={item.disabled || undefined}
      onMouseEnter={onHover}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-2.5 px-3 py-1.5 text-left outline-none transition-colors duration-100',
        active && !item.disabled && 'bg-surface-3',
        item.disabled && 'cursor-not-allowed',
      )}
    >
      <span
        className={cn(
          'flex size-3.5 shrink-0 items-center justify-center [&>svg]:size-3.5',
          copied && 'text-ok',
          !copied && (item.disabled ? 'text-fg-faint' : 'text-fg-dim'),
        )}
        aria-hidden="true"
      >
        {copied ? <Check /> : item.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate',
            copied && 'text-ok',
            !copied && (item.disabled ? 'text-fg-faint' : 'text-fg'),
          )}
        >
          {copied ? item.copiedLabel : item.label}
        </span>
        {subtitle ? (
          <span className={cn('block text-[10px] leading-snug', item.warning ? 'text-warn' : 'text-fg-dim')}>
            {subtitle}
          </span>
        ) : null}
      </span>
      {item.shortcut ? (
        <kbd
          className={cn(
            'rounded-sm border border-border bg-surface-1 px-1.5 text-[10px] leading-4 text-fg-dim',
            item.disabled && 'opacity-40',
          )}
        >
          {item.shortcut}
        </kbd>
      ) : null}
    </button>
  )
}
