import { ChevronDown, Search, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { isTypingTarget } from '../lib/is-typing-target'
import { isLeaderPending } from '../lib/nav-leader'
import { LogFilterField } from './LogFilterField'
import { ResponsiveDisclosure, ResponsiveDisclosurePanel, ResponsiveDisclosureTrigger } from './ResponsiveDisclosure'

type Props = {
  label: string
  placeholder: string
  hint?: string
  searchDraft: string
  onSearchDraftChange: (value: string) => void
  onClearSearch: () => void
  hasFilters: boolean
  onClearFilters: () => void
  children: ReactNode
}

export function LogFilterSidebar({
  label,
  placeholder,
  hint,
  searchDraft,
  onSearchDraftChange,
  onClearSearch,
  hasFilters,
  onClearFilters,
  children,
}: Props) {
  const [open, setOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event) || isLeaderPending()) return
      if (
        (event.target as HTMLElement).closest?.(
          '[data-request-histogram], [data-request-timeframe], [role="listbox"], [role="menu"], dialog',
        )
      )
        return
      event.preventDefault()
      setOpen(true)
      requestAnimationFrame(() => searchRef.current?.focus())
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <ResponsiveDisclosure
      render={<aside />}
      desktopMinWidth={901}
      open={open}
      onOpenChange={setOpen}
      className="border-border bg-surface-1 px-4 py-4 font-mono text-[11px] text-fg max-[901px]:border-r-0 max-[901px]:border-b max-[768px]:py-2"
    >
      <ResponsiveDisclosureTrigger className="btn w-full justify-between min-[901px]:hidden">
        <span>Filters{hasFilters ? ' · active' : ''}</span>
        <span className="responsive-disclosure-chevron" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
      </ResponsiveDisclosureTrigger>
      <ResponsiveDisclosurePanel>
        <div className="max-[901px]:pt-4">
          <LogFilterField label="Search" hint={hint}>
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-dim"
                size={14}
                strokeWidth={2}
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                type="text"
                className="h-8 w-full rounded border border-border-strong bg-surface-2 px-7 pr-7 font-mono text-xs text-fg outline-none transition-[border-color,box-shadow] duration-100 focus:border-accent focus:[box-shadow:var(--shadow-focus)]"
                aria-label={label}
                placeholder={placeholder}
                value={searchDraft}
                onChange={(e) => onSearchDraftChange(e.target.value)}
              />
              {searchDraft ? (
                <button
                  type="button"
                  className="absolute top-1/2 right-1.5 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[3px] bg-transparent p-0 text-fg-dim transition-colors hover:bg-surface-3 hover:text-fg"
                  onClick={onClearSearch}
                  aria-label="Clear search"
                >
                  <X size={12} strokeWidth={2} />
                </button>
              ) : (
                <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-[3px] border border-border px-[3px] py-0 font-mono text-[10px] text-fg-faint">
                  /
                </span>
              )}
            </div>
          </LogFilterField>

          {children}
          {hasFilters ? (
            <button type="button" className="btn btn-ghost btn-xs self-start" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      </ResponsiveDisclosurePanel>
    </ResponsiveDisclosure>
  )
}
