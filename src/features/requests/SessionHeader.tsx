import { Link } from '@tanstack/react-router'
import { ArrowLeft, List } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CopyButton } from '../../components/CopyButton'
import { PageHeader } from '../../components/PageHeader'
import { Tooltip } from '../../components/Tooltip'
import { cn } from '../../lib/cn'
import { formatDuration } from '../../lib/format'
import { SessionExportMenu } from './SessionExportMenu'
import type { SessionExportFormat, SessionCaptureSummary } from './sessionExport'

/** Header width below which the toolbar collapses and the session ID is shortened. */
const NARROW_PX = 900

// 2px accent ring offset 2px. `.btn` sets its own outline-none + shadow ring, so
// both must be overridden for the ring to show.
const focusRing =
  'focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent'

function useNarrow(limit: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0
      setNarrow(width > 0 && width < limit)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [limit])
  return { ref, narrow }
}

function shortenMiddle(value: string) {
  return value.length > 20 ? `${value.slice(0, 13)}…${value.slice(-4)}` : value
}

export function SessionHeader({
  id,
  requestNumber,
  title,
  client,
  sessionId,
  start,
  end,
  requestCount,
  incomplete,
  captures,
  busy,
  onDownload,
  onCopyJsonl,
}: {
  /** Request this session was opened from. */
  id: string
  requestNumber: number | undefined
  title: string
  client: string | null
  sessionId: string | null | undefined
  start: number | null
  end: number | null
  requestCount: number
  incomplete: boolean
  captures: SessionCaptureSummary
  busy: boolean
  onDownload: (format: SessionExportFormat) => void
  onCopyJsonl: () => Promise<boolean>
}) {
  const { ref, narrow } = useNarrow(NARROW_PX)
  const openInRequests = sessionId ? (
    <Link
      to="/requests"
      search={{ session: sessionId }}
      aria-label="Open in requests"
      className={cn('btn btn-ghost btn-sm', narrow && 'size-7 justify-center px-0', focusRing)}
    >
      <List aria-hidden="true" className="size-3.5" />
      {narrow ? null : 'Open in requests'}
    </Link>
  ) : null

  return (
    <PageHeader
      headerRef={ref}
      kicker="dsh · requests · session"
      kickerLead={
        <Link
          to="/requests/$id"
          params={{ id }}
          className={cn(
            'inline-flex items-center gap-1 rounded-sm font-semibold normal-case tracking-normal text-accent hover:underline',
            focusRing,
          )}
        >
          <ArrowLeft aria-hidden="true" className="size-3" />
          request{requestNumber == null ? '' : ` #${requestNumber}`}
        </Link>
      }
      title={title}
      titleNode={
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="page-header-title m-0 min-w-0 break-words text-xl font-semibold text-fg">{title}</h1>
          {client ? (
            <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-fg-dim">
              {client}
            </span>
          ) : null}
        </div>
      }
      subtitle={
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {sessionId && narrow ? (
            <>
              <span className="sr-only">{sessionId}</span>
              <span aria-hidden="true" className="whitespace-nowrap">
                {shortenMiddle(sessionId)}
              </span>
            </>
          ) : (
            <span className="break-all">{sessionId ?? '—'}</span>
          )}
          {sessionId ? (
            <CopyButton
              text={sessionId}
              variant="icon"
              ariaLabel="Copy session ID"
              className="flex h-6 w-6 items-center justify-center rounded-sm text-fg-dim hover:text-fg focus-visible:outline-none focus-visible:shadow-focus"
            />
          ) : null}
          {start != null && end != null ? (
            <span>
              · {new Date(start).toLocaleTimeString()} → {new Date(end).toLocaleTimeString()} ·{' '}
              {formatDuration(end - start)}
              {narrow ? '' : ` · ${requestCount} ${requestCount === 1 ? 'request' : 'requests'}`}
              {incomplete ? ' · loaded' : ''}
            </span>
          ) : null}
        </div>
      }
      action={
        sessionId ? (
          <div className="flex items-center gap-2">
            {narrow && openInRequests ? <Tooltip label="Open in requests">{openInRequests}</Tooltip> : openInRequests}
            <SessionExportMenu
              sessionId={sessionId}
              requestCount={requestCount}
              incomplete={incomplete}
              captures={captures}
              busy={busy}
              focusRing={focusRing}
              onDownload={onDownload}
              onCopyJsonl={onCopyJsonl}
            />
          </div>
        ) : null
      }
    />
  )
}
