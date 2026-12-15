import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Tooltip } from '../../components/Tooltip'
import type { ApiHistogramBucket } from '../../lib/api'
import { cn } from '../../lib/cn'
import { isTypingTarget } from '../../lib/is-typing-target'

/** `warnings` is an optional middle segment (counted inside `total`, like `errors`). */
type HistogramBucket = ApiHistogramBucket & { warnings?: number }

type Props = {
  bucketMs?: number
  buckets: Array<HistogramBucket>
  selected: number[]
  onSelect: (minutes: number[]) => void
  /** Plural noun for tooltips. */
  noun?: string
  /** Colour of the successful segment: `ok` (Requests) or the accent identity colour (Network). */
  okTone?: 'ok' | 'accent'
}

function range(buckets: HistogramBucket[], start: number, end: number): number[] {
  const low = Math.min(start, end)
  const high = Math.max(start, end)
  return buckets.filter((b) => b.timestamp >= low && b.timestamp <= high).map((b) => b.timestamp)
}

function barAtPosition(chart: HTMLElement, x: number, clamp = true): HTMLElement | undefined {
  const bars = Array.from(chart.querySelectorAll<HTMLElement>('[data-minute]'))
  if (!bars.length) return undefined
  if (!clamp && (x < bars[0].getBoundingClientRect().left || x > bars[bars.length - 1].getBoundingClientRect().right)) {
    return undefined
  }
  return bars.find((bar) => x <= bar.getBoundingClientRect().right) ?? bars.at(-1)
}

export function RequestsHistogram({
  buckets,
  selected,
  onSelect,
  bucketMs = 60_000,
  noun = 'requests',
  okTone = 'ok',
}: Props) {
  const instructionsId = useId()
  const chartRef = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  const drag = useRef<{
    start: number
    end: number
    x: number
    moved: boolean
    additive: boolean
    original: number[]
  } | null>(null)
  const [preview, setPreview] = useState<number[] | null>(null)
  useEffect(() => {
    if (selected.length === 0) anchor.current = null
  }, [selected])
  useEffect(() => {
    if (selected.length === 0) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isTypingTarget(event)) return
      if (document.activeElement instanceof HTMLElement && chartRef.current?.contains(document.activeElement)) {
        document.activeElement.blur()
      }
      onSelect([])
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selected.length, onSelect])
  const active = preview ?? selected
  const maxTotal = useMemo(() => Math.max(Math.ceil(Math.max(...buckets.map((b) => b.total)) * 1.1), 5), [buckets])

  const select = (timestamp: number, shift: boolean, additive: boolean) => {
    let next: number[]
    if (shift && anchor.current != null) next = range(buckets, anchor.current, timestamp)
    else if (additive)
      next = selected.includes(timestamp) ? selected.filter((n) => n !== timestamp) : [...selected, timestamp]
    else next = [timestamp]
    if (!shift) anchor.current = timestamp
    onSelect(next.sort((a, b) => a - b))
  }

  return (
    <div
      ref={chartRef}
      className="histogram select-none touch-none"
      data-request-histogram
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const target =
          (e.target as HTMLElement).closest<HTMLElement>('[data-minute]') ??
          barAtPosition(e.currentTarget, e.clientX, false)
        if (!target) return
        const timestamp = Number(target.dataset.minute)
        if (e.shiftKey) {
          select(timestamp, true, false)
          return
        }
        drag.current = {
          start: timestamp,
          end: timestamp,
          x: e.clientX,
          moved: false,
          additive: e.ctrlKey || e.metaKey,
          original: selected,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const state = drag.current
        if (!state) return
        if (Math.abs(e.clientX - state.x) >= 4) state.moved = true
        if (!state.moved) return
        const target = barAtPosition(e.currentTarget, e.clientX)
        if (!target) return
        state.end = Number(target.dataset.minute)
        const span = range(buckets, state.start, state.end)
        setPreview(state.additive ? [...new Set([...state.original, ...span])].sort((a, b) => a - b) : span)
      }}
      onPointerUp={(e) => {
        const state = drag.current
        if (!state) return
        if (Math.abs(e.clientX - state.x) >= 4) state.moved = true
        if (state.moved) {
          const target = barAtPosition(e.currentTarget, e.clientX)
          if (target) state.end = Number(target.dataset.minute)
          const span = range(buckets, state.start, state.end)
          onSelect((state.additive ? [...new Set([...state.original, ...span])] : span).sort((a, b) => a - b))
          anchor.current = state.start
        } else select(state.start, false, state.additive)
        drag.current = null
        setPreview(null)
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
      }}
      onPointerCancel={() => {
        drag.current = null
        setPreview(null)
      }}
      onLostPointerCapture={() => {
        drag.current = null
        setPreview(null)
      }}
    >
      <span id={instructionsId} className="sr-only">
        Select a time bucket. Shift selects a range; Control or Command toggles individual buckets.
      </span>
      {buckets.map((b) => {
        const warnings = b.warnings ?? 0
        const ok = b.total - b.errors - warnings
        const okH = ok > 0 ? Math.max(Math.sqrt(ok / maxTotal) * 72, 3) : 2
        const warnH = warnings > 0 ? Math.max(Math.sqrt(warnings / maxTotal) * 72, 3) : 0
        const errH = b.errors > 0 ? Math.max(Math.sqrt(b.errors / maxTotal) * 72, 3) : 0
        const empty = b.total === 0
        const isSelected = active.includes(b.timestamp)
        const time = new Date(b.timestamp).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
        const extra = [warnings ? `${warnings} warn` : '', b.errors ? `${b.errors} err` : ''].filter(Boolean).join(', ')
        const label = `${time} · ${Math.round(bucketMs / 60_000)}m · ${b.total} ${noun}${extra ? ` (${extra})` : ''}`
        return (
          <div key={b.timestamp} className="histogram-bar">
            <Tooltip label={label} side="top">
              <button
                type="button"
                data-minute={b.timestamp}
                aria-label={label}
                aria-describedby={instructionsId}
                aria-pressed={isSelected}
                className="relative w-full shrink-0 cursor-pointer border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-accent before:absolute before:bottom-0 before:left-0 before:h-[90px] before:w-full before:content-['']"
                onClick={(e) => {
                  if (e.detail === 0) select(b.timestamp, e.shiftKey, e.ctrlKey || e.metaKey)
                }}
              >
                <div className="histogram-bar-inner" aria-hidden="true">
                  {errH > 0 ? <div className="histogram-bar-err" style={{ height: errH }} /> : null}
                  {warnH > 0 ? <div className="histogram-bar-warn" style={{ height: warnH }} /> : null}
                  <div
                    className={cn('histogram-bar-ok', okTone === 'accent' && 'histogram-bar-ok-accent')}
                    style={{
                      height: okH,
                      background: isSelected ? 'var(--accent)' : undefined,
                      // Accent bars are already accent-coloured, so full opacity marks the selection.
                      opacity: empty ? (isSelected ? 1 : 0.15) : isSelected && okTone === 'accent' ? 1 : undefined,
                    }}
                  />
                </div>
              </button>
            </Tooltip>
          </div>
        )
      })}
    </div>
  )
}
