import { ChevronDown } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { CopyButton } from '../../components/CopyButton'
import { useStickyToggle } from '../../lib/use-sticky-toggle'
import { assembleSseText, type ParsedSseStream, parseSseStream, sseTextLength } from './requestDetailUtils'
import { RequestSseEvent } from './RequestSseEvent'
import { RequestTextView } from './RequestTextView'
import { MAX_TEXT_ROW_CHARS } from './textRows'

type Props = {
  body: string
  stream?: ParsedSseStream | null
}

export function RequestSseEvents({ body, stream }: Props) {
  const parsed = useMemo(() => stream ?? parseSseStream(body), [body, stream])
  const events = parsed.events
  const [open, toggleOpen] = useStickyToggle('requests-assembled-text-open', false)
  const assembled = useMemo(() => (open ? assembleSseText(parsed) : null), [open, parsed])
  const length = useMemo(() => assembled?.length ?? sseTextLength(parsed), [assembled, parsed])
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualized = events.length > 100
  const virtualizer = useVirtualizer({
    count: events.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 160,
    overscan: 5,
    enabled: virtualized,
    initialRect: { width: 0, height: 600 },
  })
  if (events.length === 0) {
    if (body.length > MAX_TEXT_ROW_CHARS) return <RequestTextView text={body} className="min-h-[50%] flex-1" />
    return <>{body}</>
  }
  return (
    <div className="flex min-h-[50%] min-w-0 flex-1 flex-col">
      {length > 0 ? (
        <div className="t-acc m-2 shrink-0 overflow-hidden rounded-sm border border-border text-xs" data-open={open}>
          <div className="flex w-full items-center bg-surface-0">
            <button
              type="button"
              className="t-acc-head flex flex-1 items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-fg-dim hover:bg-surface-1"
              onClick={toggleOpen}
              aria-expanded={open}
              aria-controls="request-sse-assembled"
            >
              <span className="t-acc-chevron">
                <ChevronDown className="size-3 shrink-0" strokeWidth={2} />
              </span>
              <span>assembled text</span>
              <span className="dim normal-case tracking-normal">{length.toLocaleString()} chars</span>
            </button>
            <CopyButton
              text={assembled ?? (() => assembleSseText(parsed))}
              variant="icon"
              ariaLabel="Copy assembled text"
            />
          </div>
          <div id="request-sse-assembled" className="t-acc-panel" aria-hidden={!open}>
            <div className="t-acc-panel-inner">
              {assembled ? (
                <RequestTextView
                  text={assembled}
                  className="max-h-[300px] border-t border-border px-3 py-2.5 text-[11px]"
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <div ref={scrollRef} className="body-pre min-h-0 flex-1 border-t-0">
        <ul
          className="relative m-0 w-full list-none p-0"
          aria-label={`${events.length} SSE events`}
          style={virtualized ? { height: virtualizer.getTotalSize() } : undefined}
        >
          {virtualized
            ? virtualizer.getVirtualItems().map((item) => (
                <li
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  aria-posinset={item.index + 1}
                  aria-setsize={events.length}
                  className="absolute top-0 left-0 w-full pb-2"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <RequestSseEvent
                    event={events[item.index]}
                    truncated={Boolean(parsed.truncationNotice) && item.index === events.length - 1}
                  />
                </li>
              ))
            : events.map((event, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: captured event order is immutable
                <li key={index}>
                  <RequestSseEvent
                    event={event}
                    truncated={Boolean(parsed.truncationNotice) && index === events.length - 1}
                  />
                </li>
              ))}
        </ul>
        {parsed.truncationNotice ? (
          <div className="px-2 py-2 text-fg-dim" role="note">
            {parsed.truncationNotice}
          </div>
        ) : null}
      </div>
    </div>
  )
}
