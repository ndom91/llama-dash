import { ShimmerText } from '../../components/ShimmerText'
import { useHotkey } from '@tanstack/react-hotkeys'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { ChevronDown, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import * as v from 'valibot'
import { CopyButton } from '../../components/CopyButton'
import { PageHeader } from '../../components/PageHeader'
import {
  ResponsiveDisclosure,
  ResponsiveDisclosurePanel,
  ResponsiveDisclosureTrigger,
} from '../../components/ResponsiveDisclosure'
import { Tooltip } from '../../components/Tooltip'
import type { ApiRequestDetail } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDuration } from '../../lib/format'
import { isLeaderPending } from '../../lib/nav-leader'
import {
  type StoredCredentialInjectionAudit,
  StoredCredentialInjectionAuditSchema,
} from '../../lib/schemas/credential-injection'
import type { ApiRequestMetadata } from '../../lib/schemas/request'
import { RequestPayloadsPanel } from './RequestPayloadsPanel'
import { RequestTokenTrace } from './RequestTokenTrace'
import {
  buildCurlCommand,
  calculateTokPerSec,
  deriveClientLabel,
  deriveRewriteLabel,
  formatCostUsd,
} from './requestDetailUtils'
import type { RequestPayloadState } from './requestPayloadState'
import { formatWhen, isProxyRequestKey, requestKeyLabel } from './requestsListUtils'
import { useRequestPayloadAnalysis } from './use-request-payload-analysis'

type Props = {
  req: ApiRequestMetadata
  prevId: string | null
  nextId: string | null
  payloads: RequestPayloadState
  isMetadataLoading: boolean
  onRetryPayloads: () => void
}

type CredentialInjectionSummary = {
  countLabel: string
  credentialsLabel: string
  locationsLabel: string
  modesLabel: string
}

export function RequestDetailContent({ req, prevId, nextId, payloads, isMetadataLoading, onRetryPayloads }: Props) {
  const ok = req.statusCode >= 200 && req.statusCode < 300
  const statusColor =
    req.statusCode >= 400
      ? '!text-err'
      : req.statusCode >= 300
        ? '!text-warn'
        : req.statusCode >= 200
          ? '!text-ok'
          : '!text-fg-muted'
  const navigate = useNavigate()
  const isNavigating = useRouterState({
    select: (state) => state.isLoading && state.location.pathname !== state.resolvedLocation?.pathname,
  })
  const railSectionTitle = 'mb-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint'
  const missingDetailValue = isMetadataLoading || payloads.status === 'loading' ? 'loading…' : '—'
  const railSectionDivider = 'mt-3.5 border-t border-border pt-3.5 max-md:mt-0 max-md:pt-0'
  const endpointMetricLabel = 'font-mono text-[10px] uppercase tracking-[0.12em] text-fg-dim'
  const endpointMetricValue = 'mt-1 font-mono text-[17px] font-semibold tracking-[-0.03em] text-fg'
  const statMetricCell = 'border-r border-b border-border px-4 py-3.5 min-[1500px]:border-b-0 max-md:border-b-0'
  const navButtonClass =
    'inline-flex h-8 w-8 max-md:h-11 max-md:w-11 items-center justify-center rounded border outline-none focus-visible:border-fg-dim focus-visible:shadow-none active:scale-95'

  useHotkey('H', (e) => {
    if (isNavigating || !prevId) return
    e.preventDefault()
    navigate({ to: '/requests/$id', params: { id: prevId } })
  })

  useHotkey('L', (e) => {
    // `g l` navigates to Logs. Both the sequence manager and this handler listen
    // on document, so without this guard pressing `g` then `l` here would fire
    // both — navigating to Logs *and* stepping to the next request.
    if (isLeaderPending()) return
    if (isNavigating || !nextId) return
    e.preventDefault()
    navigate({ to: '/requests/$id', params: { id: nextId } })
  })

  const payloadData = payloads.status === 'loading' ? undefined : payloads.data
  const hasCompleteDetail = !isMetadataLoading && payloadData !== undefined
  const payloadAnalysis = useRequestPayloadAnalysis(
    payloadData,
    req.streamed,
    req.streamCloseMs,
    req.prefillMs,
    req.decodeMs,
  )
  const { reqHeaders, resHeaders, requestPayload, timing } = payloadAnalysis
  const credentialInjection = useMemo(
    () => parseCredentialInjectionSummary(req.credentialInjectionJson),
    [req.credentialInjectionJson],
  )
  const clientLabel = deriveClientLabel(reqHeaders) ?? req.clientHost
  const kickerParts = ['req', req.id.slice(4, 30)]
  if (clientLabel) kickerParts.push(clientLabel)
  if (req.routingRuleName) kickerParts.push(req.routingRuleName)
  const modelLabel = req.routingRoutedModel
    ? `${req.model ?? 'request detail'} -> ${req.routingRoutedModel}`
    : req.model
  const curlCommand = useMemo(
    () => buildCurlCommand(req.endpoint, payloadData?.requestBody ?? null, reqHeaders),
    [req.endpoint, payloadData?.requestBody, reqHeaders],
  )
  const tokPerSec = calculateTokPerSec(req.completionTokens, req.durationMs)
  const sessionId = req.sessionId ?? reqHeaders?.['x-claude-code-session-id'] ?? reqHeaders?.['session-id'] ?? null
  const hasAttribution = Boolean(req.clientName || req.endUserId || sessionId)
  const hasCostInfo = req.cacheCreationTokens != null || req.cacheReadTokens != null || req.costUsd != null
  // Model names are deliberately excluded; they live in the Model section.
  const isRouted = Boolean(
    req.routingRuleName ||
      req.routingActionType ||
      req.routingAuthMode ||
      req.routingTargetType ||
      req.routingTargetBaseUrl ||
      req.routingRejectReason ||
      credentialInjection,
  )
  const keyLabel = requestKeyLabel(req)
  const shouldShowKeyInSubtitle = req.keyName != null || isProxyRequestKey(req)

  return (
    <>
      <PageHeader
        kicker={kickerParts.join(' · ')}
        title={`${req.method} ${req.endpoint}`}
        titleNode={
          <div className="request-detail-title flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="page-header-title m-0 min-w-0 text-balance text-xl font-semibold max-md:break-all -tracking-[0.015em] text-fg">
              {req.method} {req.endpoint}
            </h1>
          </div>
        }
        subtitle={
          <span translate="no">
            <span>{modelLabel ?? 'request detail'}</span>
            {shouldShowKeyInSubtitle ? <span className="text-fg-muted"> · {keyLabel}</span> : null}
          </span>
        }
        variant="integrated"
        action={
          <div className="flex items-center gap-2 max-md:flex-col max-md:items-end">
            {hasCompleteDetail ? (
              <CopyButton
                text={curlCommand}
                label="copy curl"
                variant="button"
                className="btn btn-ghost btn-sm max-md:hidden"
              />
            ) : null}
            <div className="flex shrink-0 items-center gap-1.5">
              <Tooltip
                label={
                  <>
                    Newer <kbd className="tooltip-kbd">H</kbd>
                  </>
                }
                side="bottom"
              >
                {prevId ? (
                  <Link
                    to="/requests/$id"
                    params={{ id: prevId }}
                    aria-label="Newer request"
                    className={cn(
                      navButtonClass,
                      'border-border-strong text-fg-muted transition-[background-color,color,border-color,transform] duration-100 hover:border-fg-dim hover:bg-surface-3 hover:text-fg',
                    )}
                  >
                    <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={cn(navButtonClass, 'border-border text-fg-faint opacity-30 transition-none')}
                    disabled
                    aria-label={isMetadataLoading ? 'Loading newer request navigation' : 'No newer request'}
                  >
                    <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </Tooltip>
              <Tooltip
                label={
                  <>
                    Older <kbd className="tooltip-kbd">L</kbd>
                  </>
                }
                side="bottom"
              >
                {nextId ? (
                  <Link
                    to="/requests/$id"
                    params={{ id: nextId }}
                    aria-label="Older request"
                    className={cn(
                      navButtonClass,
                      'border-border-strong text-fg-muted transition-[background-color,color,border-color,transform] duration-100 hover:border-fg-dim hover:bg-surface-3 hover:text-fg',
                    )}
                  >
                    <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={cn(navButtonClass, 'border-border text-fg-faint opacity-30 transition-none')}
                    disabled
                    aria-label={isMetadataLoading ? 'Loading older request navigation' : 'No older request'}
                  >
                    <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </Tooltip>
            </div>
            <span className={cn('hidden font-mono text-xs font-semibold max-md:inline', statusColor)}>
              {req.statusCode}
              {ok ? ' OK' : ''}
            </span>
          </div>
        }
      />

      <div className="request-detail-grid grid min-h-0 flex-1 items-stretch gap-0 max-[1024px]:flex-none max-md:flex max-md:flex-col">
        <aside className="flex min-h-0 min-w-0 flex-col border-r border-border bg-surface-1 max-[1024px]:border-r-0 max-[1024px]:border-b max-md:order-2">
          <div className="border-b border-border px-3.5 py-4 max-[1200px]:px-3 max-md:py-0">
            <DetailSection title="Summary">
              <dl className="detail-meta-list">
                <div>
                  <dt>method</dt>
                  <dd>{req.method}</dd>
                </div>
                <div>
                  <dt>endpoint</dt>
                  <dd className="mono">{req.endpoint}</dd>
                </div>
                <div>
                  <dt>status</dt>
                  <dd className={statusColor}>
                    {req.statusCode} {ok ? 'OK' : ''}
                  </dd>
                </div>
                <div>
                  <dt>stream</dt>
                  <dd>{streamedLabel(req)}</dd>
                </div>
                <div>
                  <dt>key</dt>
                  <dd>{keyLabel}</dd>
                </div>
                <div>
                  {/* Labeled `host`, not `client`: this is the origin hostname
                    derived from request headers. The Attribution section below
                    has its own `client` (req.clientName), and two rows in the
                    same rail sharing one label meant different things. */}
                  <dt>host</dt>
                  <dd>{clientLabel ?? '—'}</dd>
                </div>
                <div>
                  <dt>date</dt>
                  <dd className="mono">{formatWhen(req.startedAt)}</dd>
                </div>
              </dl>
            </DetailSection>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4 max-[1200px]:px-3 max-md:overflow-visible max-md:px-0 max-md:py-0 max-md:[&>section]:px-3 [&>section:first-child]:mt-0 [&>section:first-child]:border-t-0 [&>section:first-child]:pt-0">
            {hasAttribution ? (
              <DetailSection title="Attribution" className={railSectionDivider}>
                <dl className="detail-meta-list">
                  <div>
                    <dt>client</dt>
                    <dd>{req.clientName ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>end user</dt>
                    <dd>{req.endUserId ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>session</dt>
                    <dd>
                      {sessionId ? (
                        <Link
                          to="/sessions/$id"
                          params={{ id: req.id }}
                          className="font-mono text-info no-underline hover:text-fg"
                        >
                          {sessionId}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>related</dt>
                    <dd>
                      {sessionId ? (
                        <Link
                          to="/sessions/$id"
                          params={{ id: req.id }}
                          className="font-mono text-info no-underline hover:text-fg"
                        >
                          view session history
                        </Link>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                </dl>
              </DetailSection>
            ) : null}

            <DetailSection title="Model" className={railSectionDivider}>
              <dl className="detail-meta-list">
                <div>
                  <dt>requested</dt>
                  <dd>{req.routingRequestedModel ?? requestPayload.model ?? missingDetailValue}</dd>
                </div>
                <div>
                  <dt>served</dt>
                  <dd>{req.routingRoutedModel ?? req.model ?? '—'}</dd>
                </div>
                <div>
                  <dt>rewrite</dt>
                  <dd>
                    {hasCompleteDetail
                      ? (deriveRewriteLabel(
                          req.routingRequestedModel ?? requestPayload.model,
                          req.routingRoutedModel ?? req.model,
                          resHeaders,
                        ) ?? '—')
                      : missingDetailValue}
                  </dd>
                </div>
              </dl>
            </DetailSection>

            <DetailSection title="Routing" className={railSectionDivider} hint={req.routingRuleName ?? undefined}>
              {isRouted ? (
                <dl className="detail-meta-list">
                  {req.routingRuleName ? (
                    <div>
                      <dt>rule</dt>
                      <dd>{req.routingRuleName}</dd>
                    </div>
                  ) : null}
                  {req.routingActionType ? (
                    <div>
                      <dt>action</dt>
                      <dd>{req.routingActionType}</dd>
                    </div>
                  ) : null}
                  {req.routingAuthMode ? (
                    <div>
                      <dt>auth</dt>
                      <dd>
                        {req.routingAuthMode}
                        {req.routingAuthMode === 'passthrough' && req.routingPreserveAuthorization
                          ? ' · authorization preserved'
                          : ''}
                      </dd>
                    </div>
                  ) : null}
                  {req.routingTargetType ? (
                    <div>
                      <dt>target</dt>
                      <dd>{req.routingTargetType}</dd>
                    </div>
                  ) : null}
                  {req.routingTargetBaseUrl ? (
                    <div>
                      <dt>upstream</dt>
                      <dd>{req.routingTargetBaseUrl}</dd>
                    </div>
                  ) : null}
                  {req.routingRejectReason ? (
                    <div>
                      <dt>reject</dt>
                      <dd>{req.routingRejectReason}</dd>
                    </div>
                  ) : null}
                  {credentialInjection ? (
                    <>
                      <div>
                        <dt>credential</dt>
                        <dd>{credentialInjection.countLabel}</dd>
                      </div>
                      <div>
                        <dt>credentials</dt>
                        <dd>{credentialInjection.credentialsLabel}</dd>
                      </div>
                      <div>
                        <dt>injected</dt>
                        <dd>{credentialInjection.locationsLabel}</dd>
                      </div>
                      <div>
                        <dt>mode</dt>
                        <dd>{credentialInjection.modesLabel}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>
              ) : (
                <div className="mono text-[11px] text-fg-dim">
                  {isMetadataLoading ? <ShimmerText text="loading routing detail…" /> : 'no routing rule matched'}
                </div>
              )}
            </DetailSection>

            <DetailSection title="Timing" className={railSectionDivider}>
              <dl className="detail-meta-list">
                {/* prefill is llama.cpp `prompt_ms`; real TTFT needs queue/network time we don't capture. */}
                <div>
                  <dt>prefill</dt>
                  <dd>{timing.prefillMs != null ? formatDuration(timing.prefillMs) : missingDetailValue}</dd>
                </div>
                <div>
                  <dt>decode</dt>
                  <dd>{timing.decodeMs != null ? formatDuration(timing.decodeMs) : missingDetailValue}</dd>
                </div>
                <div>
                  <dt>total</dt>
                  <dd>{formatDuration(req.durationMs)}</dd>
                </div>
                <div>
                  <dt>close</dt>
                  <dd>{timing.streamCloseMs != null ? formatDuration(timing.streamCloseMs) : missingDetailValue}</dd>
                </div>
                <div className="md:hidden">
                  <dt>total tokens</dt>
                  <dd>{req.totalTokens?.toLocaleString() ?? '—'}</dd>
                </div>
                <div className="md:hidden">
                  <dt>tok/s</dt>
                  <dd>{tokPerSec?.toLocaleString() ?? '—'}</dd>
                </div>
              </dl>
            </DetailSection>
          </div>
          {hasCostInfo ? (
            <div className="border-t border-border px-3 md:hidden">
              <DetailSection title="Cost">
                <dl className="detail-meta-list">
                  <div>
                    <dt>cache write</dt>
                    <dd>{req.cacheCreationTokens?.toLocaleString() ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>cache read</dt>
                    <dd>{req.cacheReadTokens?.toLocaleString() ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>cost</dt>
                    <dd>{req.costUsd != null ? formatCostUsd(req.costUsd) : '—'}</dd>
                  </div>
                </dl>
              </DetailSection>
            </div>
          ) : null}
          <div className="border-t border-border px-3 md:hidden">
            <DetailSection title="Request ID">
              <div className="flex items-center gap-2">
                <span className="mono min-w-0 break-all text-xs">{req.id}</span>
                <CopyButton text={req.id} label="copy" ariaLabel="Copy request ID" />
              </div>
            </DetailSection>
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-col gap-0 max-md:order-1">
          <div className="border-r border-b border-border bg-surface-1 max-[1024px]:border-r-0 max-[1024px]:border-t max-[1024px]:border-t-border max-md:border-t-0">
            <div className="grid min-h-[72px] grid-cols-6 max-[1500px]:grid-cols-3 max-[1024px]:grid-cols-2 max-md:grid-cols-3">
              <div className={cn(statMetricCell, 'max-md:hidden')}>
                <div className={endpointMetricLabel}>status</div>
                <div className={cn(endpointMetricValue, statusColor)}>{req.statusCode}</div>
              </div>
              <div className={statMetricCell}>
                <div className={endpointMetricLabel}>tok-in</div>
                <div className={endpointMetricValue}>{req.promptTokens?.toLocaleString() ?? '—'}</div>
              </div>
              <div className={statMetricCell}>
                <div className={endpointMetricLabel}>tok-out</div>
                <div className={endpointMetricValue}>{req.completionTokens?.toLocaleString() ?? '—'}</div>
              </div>
              <div className={cn(statMetricCell, 'max-md:hidden')}>
                <div className={endpointMetricLabel}>total</div>
                <div className={endpointMetricValue}>{req.totalTokens?.toLocaleString() ?? '—'}</div>
              </div>
              <div className={statMetricCell}>
                <div className={endpointMetricLabel}>duration</div>
                <div className={endpointMetricValue}>{formatDuration(req.durationMs)}</div>
              </div>
              <div className={cn(statMetricCell, 'border-r-0 max-md:hidden')}>
                <div className={endpointMetricLabel}>tok/s</div>
                <div className={endpointMetricValue}>{tokPerSec?.toLocaleString() ?? '—'}</div>
              </div>
            </div>
          </div>

          {(req.streamed && req.completionTokens) ||
          req.firstOutputMs != null ||
          timing.prefillMs != null ||
          timing.decodeMs != null ? (
            <div className="max-md:order-3">
              <RequestTokenTrace
                durationMs={req.durationMs}
                completionTokens={req.completionTokens}
                streamed={req.streamed}
                tokPerSec={tokPerSec}
                prefillMs={timing.prefillMs}
                decodeMs={timing.decodeMs}
                firstOutputMs={req.firstOutputMs}
                outputSpanMs={req.outputSpanMs}
              />
            </div>
          ) : null}

          {req.error ? (
            <section className="panel !rounded-none !border-l-0 !border-r border-r-border !border-b-0 !bg-surface-1 max-md:order-1">
              <div className="panel-head bg-surface-1 px-4">
                <span className="panel-title text-err">Error</span>
              </div>
              <pre className="m-0 whitespace-pre-wrap break-all px-3.5 py-3.5 font-mono text-xs leading-[1.5] text-err border-b-1 border-border">
                {req.error}
              </pre>
            </section>
          ) : null}

          <div className="flex min-h-0 flex-1 flex-col max-md:order-2">
            <RequestPayloadsPanel request={req} state={payloads} analysis={payloadAnalysis} onRetry={onRetryPayloads} />
          </div>
        </div>

        {/* The sidecar carries only what appears nowhere else on the page. */}
        <aside className="request-detail-sidecar min-w-0 bg-surface-2 px-3.5 py-3">
          {hasCostInfo ? (
            <section>
              <div className={railSectionTitle}>Cost</div>
              <dl className="m-0 grid gap-1.5 font-mono text-xs">
                {req.cacheCreationTokens != null || req.cacheReadTokens != null ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-fg-dim">cache write</dt>
                      <dd className="m-0 text-fg">{req.cacheCreationTokens?.toLocaleString() ?? '—'}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-fg-dim">cache read</dt>
                      <dd className="m-0 text-fg">{req.cacheReadTokens?.toLocaleString() ?? '—'}</dd>
                    </div>
                  </>
                ) : null}
                {req.costUsd != null ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-fg-dim">cost</dt>
                    <dd className="m-0 text-fg">{formatCostUsd(req.costUsd)}</dd>
                  </div>
                ) : null}
              </dl>
            </section>
          ) : null}

          <section className={hasCostInfo ? railSectionDivider : undefined}>
            <div className={railSectionTitle}>Request ID</div>
            <div className="mono wrap-anywhere text-xs text-fg">{req.id}</div>
          </section>

          <section className={cn(railSectionDivider, 'grid gap-2')}>
            <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint">Actions</div>
            <CopyButton
              text={getRequestDetailUrl()}
              label="Copy link"
              variant="button"
              icon="link"
              className="btn btn-ghost btn-sm w-full justify-start"
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm w-full justify-start"
              disabled={!hasCompleteDetail}
              onClick={() => {
                if (payloadData) downloadRequestJsonl({ ...req, ...payloadData })
              }}
            >
              <Download className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              Download .jsonl
            </button>
          </section>
        </aside>
      </div>
    </>
  )
}

function DetailSection({
  title,
  hint,
  className,
  children,
}: {
  title: string
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <ResponsiveDisclosure desktopMinWidth={768} render={<section />} className={className}>
      <div className="mb-2.5 hidden font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint md:block">
        {title}
      </div>
      <ResponsiveDisclosureTrigger className="responsive-disclosure-trigger flex min-h-11 w-full items-center gap-2 text-left font-mono text-xs text-fg md:hidden">
        <span>{title}</span>
        {hint ? <span className="min-w-0 truncate text-fg-dim">· {hint}</span> : null}
        <span className="responsive-disclosure-chevron ml-auto" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
      </ResponsiveDisclosureTrigger>
      <ResponsiveDisclosurePanel>
        <div className="max-md:pb-3">{children}</div>
      </ResponsiveDisclosurePanel>
    </ResponsiveDisclosure>
  )
}

function parseCredentialInjectionSummary(raw: string | null): CredentialInjectionSummary | null {
  const audit = parseCredentialInjectionAudit(raw)
  if (!audit) return null
  try {
    if (!audit.count || audit.count <= 0) return null
    const locations = audit.locations ?? []
    const locationNames = uniqueLabels(locations.map((location) => location.name).filter(isNonEmptyString))
    const modes = uniqueLabels(
      locations.map((location) => formatCredentialInjectionMode(location.mode)).filter(isNonEmptyString),
    )
    const credentialLabels = uniqueLabels((audit.credentials ?? []).map(formatCredentialLabel).filter(isNonEmptyString))
    return {
      countLabel: audit.count === 1 ? '1 injected' : `${audit.count} injected`,
      credentialsLabel: credentialLabels.length > 0 ? credentialLabels.join(', ') : '—',
      locationsLabel: locationNames.length > 0 ? locationNames.join(', ') : '—',
      modesLabel: modes.length > 0 ? modes.join(', ') : '—',
    }
  } catch {
    return null
  }
}

function parseCredentialInjectionAudit(raw: string | null): StoredCredentialInjectionAudit | null {
  if (!raw) return null
  try {
    const result = v.safeParse(StoredCredentialInjectionAuditSchema, JSON.parse(raw))
    return result.success ? result.output : null
  } catch {
    return null
  }
}

function formatCredentialInjectionMode(mode: string | undefined): string {
  if (mode === 'set_header') return 'set header'
  if (mode === 'replace_placeholder') return 'replace placeholder'
  return mode ?? ''
}

function formatCredentialLabel(credential: NonNullable<StoredCredentialInjectionAudit['credentials']>[number]): string {
  if (typeof credential === 'string') return credential
  if (credential.name && credential.slug) return `${credential.name} (${credential.slug})`
  return credential.name ?? credential.slug ?? credential.id ?? ''
}

function uniqueLabels(values: string[]): string[] {
  return [...new Set(values)]
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function downloadRequestJsonl(req: ApiRequestDetail) {
  const row = {
    id: req.id,
    startedAt: req.startedAt,
    durationMs: req.durationMs,
    method: req.method,
    endpoint: req.endpoint,
    statusCode: req.statusCode,
    model: req.model,
    streamed: req.streamed,
    promptTokens: req.promptTokens,
    completionTokens: req.completionTokens,
    totalTokens: req.totalTokens,
    firstOutputMs: req.firstOutputMs,
    outputSpanMs: req.outputSpanMs,
    requestHeaders: req.requestHeaders,
    responseHeaders: req.responseHeaders,
    requestBody: req.requestBody,
    responseBody: req.responseBody,
    error: req.error,
    routing: {
      ruleName: req.routingRuleName,
      actionType: req.routingActionType,
      authMode: req.routingAuthMode,
      targetType: req.routingTargetType,
      targetBaseUrl: req.routingTargetBaseUrl,
      requestedModel: req.routingRequestedModel,
      routedModel: req.routingRoutedModel,
      rejectReason: req.routingRejectReason,
      credentialInjection: parseCredentialInjectionAudit(req.credentialInjectionJson),
    },
    attribution: {
      clientName: req.clientName,
      endUserId: req.endUserId,
      sessionId: req.sessionId,
    },
  }
  const blob = new Blob([`${JSON.stringify(row)}\n`], { type: 'application/x-ndjson' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `llama-dash-${req.id}.jsonl`
  link.click()
  URL.revokeObjectURL(url)
}

function getRequestDetailUrl() {
  return typeof window === 'undefined' ? '' : window.location.href
}

function streamedLabel(req: { streamed: boolean; endpoint: string }): string {
  if (!req.streamed) return 'no'
  if (req.endpoint === '/v1/realtime') return 'yes • WebSocket'
  return 'yes • SSE'
}
