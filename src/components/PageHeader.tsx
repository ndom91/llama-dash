import { Fragment, type ReactNode, type Ref } from 'react'

export function PageHeader({
  kicker,
  kickerLead,
  title,
  titleNode,
  subtitle,
  action,
  variant = 'default',
  className = '',
  headerRef,
}: {
  kicker?: string
  /** Rendered before the kicker segments, e.g. a back link, joined by a "/" separator. */
  kickerLead?: ReactNode
  title: string
  titleNode?: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  variant?: 'default' | 'integrated'
  className?: string
  headerRef?: Ref<HTMLDivElement>
}) {
  const kickerSegments = kicker ? kicker.split(/\s*·\s*/).filter(Boolean) : []

  return (
    <div
      ref={headerRef}
      className={`page-header page-header-${variant} flex shrink-0 items-start justify-between gap-4 ${className}`}
    >
      <div className="page-header-copy flex flex-1 flex-col gap-0.5">
        {kickerSegments.length > 0 || kickerLead ? (
          <div className="page-header-kicker font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint font-medium flex items-center gap-1.5">
            {kickerLead ? (
              <>
                {kickerLead}
                <span className="text-fg-faint opacity-60">/</span>
              </>
            ) : null}
            {kickerSegments.map((seg, i) => {
              const isLast = i === kickerSegments.length - 1
              const key = kickerSegments.slice(0, i + 1).join('>')
              return (
                <Fragment key={key}>
                  <span className={isLast ? 'text-fg font-semibold' : undefined}>{seg}</span>
                  {isLast ? null : <span className="text-fg-faint opacity-60">›</span>}
                </Fragment>
              )
            })}
          </div>
        ) : null}
        {titleNode ?? (
          <h1 className="page-header-title text-balance text-xl font-semibold -tracking-[0.015em] text-fg m-0">
            {title}
          </h1>
        )}
        {subtitle ? (
          <div className="page-header-subtitle text-pretty font-mono text-xs text-fg-dim m-0">{subtitle}</div>
        ) : null}
      </div>
      {action ? <div className="page-header-action shrink-0 flex items-center gap-1.5">{action}</div> : null}
    </div>
  )
}
