import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LogHeader } from '../../components/LogHeader'
import { ShimmerText } from '../../components/ShimmerText'
import { PageHeader } from '../../components/PageHeader'
import { RouteNetworkSkeleton } from '../../components/skeleton/RouteNetworkSkeleton'
import { isLeaderPending } from '../../lib/nav-leader'
import { isTypingTarget } from '../../lib/is-typing-target'
import {
  useNetworkConnection,
  useNetworkConnections,
  useNetworkProxySettings,
  useNetworkSummary,
} from '../../lib/queries'
import { ALL_SET_FILTER, isSetFilterActive, isSetFilterEmpty, type SetFilter } from '../../lib/request-filters'
import { setFilterPatch } from '../../lib/search-set-filter'
import { cn } from '../../lib/cn'
import { useSkeletonReveal } from '../../lib/use-skeleton-reveal'
import { useMediaQuery } from '../../lib/use-media-query'
import { RequestsTimeframePicker } from '../requests/RequestsTimeframePicker'
import { NetworkDrawer } from './NetworkDrawer'
import { NetworkFilterSidebar } from './NetworkFilterSidebar'
import { NetworkProxyOff } from './NetworkProxyOff'
import { NetworkProxyPill } from './NetworkProxyPill'
import { NetworkProxyWaiting } from './NetworkProxyWaiting'
import { NetworkQueryError } from './NetworkQueryError'
import { NetworkStatsStrip } from './NetworkStatsStrip'
import { NetworkTable } from './NetworkTable'
import { NetworkTrafficChart } from './NetworkTrafficChart'
import {
  type NetworkSearch,
  type NetworkSetFilterDimension,
  networkQueryFromSearch,
  usesDefaultHostFilter,
} from './networkSearch'
import { proxyUrl, useProxyOrigin } from './useProxyOrigin'

const routeApi = getRouteApi('/network')

/** Like `setFilterPatch`, but "all hosts" is stored as `targetHost_not=[]` so the default exclusions stay off. */
function networkSetFilterPatch(dim: NetworkSetFilterDimension, filter: SetFilter): Partial<NetworkSearch> {
  if (dim === 'targetHost' && !isSetFilterActive(filter)) return { targetHost: undefined, targetHost_not: [] }
  return setFilterPatch(dim, filter)
}

/** Filter params cleared by "clear"; the time range and open row stay. */
const FILTER_PARAMS = [
  'host',
  'hostExact',
  'targetHost',
  'targetHost_not',
  'client',
  'key',
  'key_not',
  'outcome',
  'outcome_not',
  'port',
  'port_not',
  'ranges',
] as const

export function NetworkPage() {
  const search = routeApi.useSearch()
  // Leave room for both the filter sidebar and the 380px inspector.
  const mobile = useMediaQuery('(width < 80rem)')
  const navigate = useNavigate()
  const settingsQuery = useNetworkProxySettings()
  const settings = settingsQuery.data
  const origin = useProxyOrigin(settings)
  const enabled = settings?.enabled === true

  // The open row is UI state, not a filter: keep it out of the query key.
  const { net: openId, ...filterSearch } = search
  const filterKey = JSON.stringify(filterSearch)
  // biome-ignore lint/correctness/useExhaustiveDependencies: memoised on the serialised filters
  const query = useMemo(() => networkQueryFromSearch(filterSearch), [filterKey])

  const summaryQuery = useNetworkSummary(query, enabled)
  const summary = summaryQuery.data
  const showList = enabled && (summary?.everLogged === true || !!openId)
  const list = useNetworkConnections(query, showList)
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data])

  const updateSearch = useCallback(
    (patch: Partial<NetworkSearch>, replaceFilters = false) => {
      void navigate({
        to: '/network',
        search: (prev) => {
          const next: Record<string, unknown> = { ...prev }
          if (replaceFilters) for (const key of FILTER_PARAMS) delete next[key]
          Object.assign(next, patch)
          for (const key of Object.keys(patch)) {
            // Empty arrays stay: an empty inclusion list means "nothing selected".
            if (next[key] === undefined || next[key] === '') delete next[key]
          }
          return next as NetworkSearch
        },
        replace: true,
      })
    },
    [navigate],
  )

  const [cursorId, setCursorId] = useState<string>()
  const scrollRef = useRef<HTMLDivElement>(null)
  const selectedId = openId ?? cursorId
  const selectedIdx = selectedId ? rows.findIndex((row) => row.id === selectedId) : -1
  const openIndex = openId ? selectedIdx : -1
  // Linked rows outside the loaded pages are fetched on their own.
  const openRowQuery = useNetworkConnection(enabled ? openId : undefined, rows[openIndex])
  const openRow = openIndex >= 0 ? rows[openIndex] : openRowQuery.error ? undefined : openRowQuery.data

  const openConnection = useCallback(
    (id: string) => {
      updateSearch({ net: id })
    },
    [updateSearch],
  )

  const restoreFocus = useRef(false)
  const closeConnection = useCallback(
    (patch: NetworkSearch = {}, replaceFilters = false) => {
      restoreFocus.current = true
      setCursorId(openId)
      updateSearch({ ...patch, net: undefined }, replaceFilters)
    },
    [updateSearch, openId],
  )

  // The modal covers the filtered results. Reveal them immediately after applying a filter.
  const applyDrawerFilters = mobile ? closeConnection : updateSearch

  useEffect(() => {
    if (openId || !restoreFocus.current || list.isLoading) return
    // A changed filter can remount the virtualizer. Wait for its first visible rows.
    const frame = requestAnimationFrame(() => {
      restoreFocus.current = false
      scrollRef.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [openId, list.isLoading])

  const step = useCallback(
    (delta: 1 | -1) => {
      if (!rows.length || (openId && selectedIdx < 0)) return
      const index = Math.max(0, Math.min(rows.length - 1, selectedIdx + delta))
      if (openId) openConnection(rows[index].id)
      else setCursorId(rows[index].id)
    },
    [rows, openId, selectedIdx, openConnection],
  )

  useEffect(() => {
    if (!showList) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement
      if (target.closest?.('[data-request-histogram], [data-request-timeframe], [role="listbox"], [role="menu"]'))
        return
      if (isTypingTarget(event)) {
        if (event.key === 'Escape') target.blur()
        return
      }
      if (isLeaderPending()) return
      if (event.key === 'Escape' && openId) {
        event.preventDefault()
        closeConnection()
        return
      }
      const focusedRow = target.closest?.('[data-network-row]')
      if (event.key === 'Enter') {
        // Buttons and links handle their own Enter, including every virtualized row.
        if (target === document.body && !openId && selectedIdx >= 0) {
          event.preventDefault()
          openConnection(rows[selectedIdx].id)
        }
        return
      }
      if (
        !focusedRow &&
        !target.closest?.('[data-network-drawer]') &&
        target.closest?.('button, a, summary, [role="button"]')
      )
        return
      const delta =
        event.key === 'ArrowDown' || event.key === 'j' ? 1 : event.key === 'ArrowUp' || event.key === 'k' ? -1 : 0
      if (!delta) return
      event.preventDefault()
      // Tabbing into the first row starts navigation there, even before a selection exists.
      if (focusedRow && !openId && selectedIdx < 0) setCursorId(rows[delta === 1 && rows.length > 1 ? 1 : 0]?.id)
      else step(delta)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showList, step, selectedIdx, rows, openId, openConnection, closeConnection])

  const onSetFilterChange = useCallback(
    (dim: NetworkSetFilterDimension, filter: SetFilter) => updateSearch(networkSetFilterPatch(dim, filter)),
    [updateSearch],
  )
  const onHostChange = useCallback(
    (host: string | undefined) => updateSearch({ host, hostExact: undefined }),
    [updateSearch],
  )
  const hasFilters =
    !!query.host ||
    !!query.client ||
    !!query.ranges?.length ||
    [query.keyFilter, query.outcomeFilter, query.portFilter].some(isSetFilterActive) ||
    (!usesDefaultHostFilter(search) && isSetFilterActive(query.hostFilter))

  const emptyFilters = (
    [
      { dim: 'outcome', noun: 'outcomes', filter: query.outcomeFilter },
      { dim: 'key', noun: 'keys', filter: query.keyFilter },
      { dim: 'port', noun: 'ports', filter: query.portFilter },
      { dim: 'targetHost', noun: 'hosts', filter: query.hostFilter },
    ] as const
  ).filter(({ filter }) => isSetFilterEmpty(filter))
  const showSkeleton = !settings || (enabled && !summary)
  const reveal = useSkeletonReveal(showSkeleton)

  if (settingsQuery.error && !settings) {
    return (
      <NetworkQueryError
        message="Could not load network proxy settings."
        onRetry={() => void settingsQuery.refetch()}
      />
    )
  }
  if (enabled && summaryQuery.error && !summary) {
    return (
      <div className="content">
        <NetworkQueryError message="Could not load the network summary." onRetry={() => void summaryQuery.refetch()} />
        {hasFilters ? (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => updateSearch({}, true)}>
            Clear filters
          </button>
        ) : null}
      </div>
    )
  }
  if (showSkeleton) return <RouteNetworkSkeleton />

  let body: ReactNode
  if (!enabled) {
    body = <NetworkProxyOff settings={settings} origin={origin} />
  } else if (!showList || !summary) {
    body = <NetworkProxyWaiting settings={settings} origin={origin} />
  } else {
    body = (
      <div className="flex min-h-0 flex-1">
        <div className={cn('log-layout min-w-0', reveal && 't-reveal')}>
          <NetworkFilterSidebar
            query={query}
            facets={summary.facets}
            hasFilters={hasFilters}
            onHostChange={onHostChange}
            onSetFilterChange={onSetFilterChange}
            onClearClient={() => updateSearch({ client: undefined })}
            onClear={() => updateSearch({}, true)}
          />
          <div className="@container/log flex min-h-0 min-w-0 flex-col border-l border-border bg-surface-1 max-[901px]:border-l-0">
            <NetworkStatsStrip summary={summary} />
            <NetworkTrafficChart
              summary={summary}
              time={query}
              ranges={query.ranges}
              onRangesChange={(ranges) => updateSearch({ ranges: ranges.length ? ranges : undefined })}
            />
            <LogHeader>
              <span className="panel-sub">
                {rows.length.toLocaleString()} loaded ·{' '}
                {summaryQuery.isPlaceholderData || rows.length > summary.totals.connections
                  ? 'counting matches…'
                  : `${summary.totals.connections.toLocaleString()} ${summary.totals.connections === 1 ? 'match' : 'matches'}`}
              </span>
            </LogHeader>
            {list.error ? (
              <NetworkQueryError
                message={list.isFetchNextPageError ? 'Could not load more connections.' : 'Could not load connections.'}
                // Recover live rows missed during the error. The table then loads the next page if still near the end.
                onRetry={() => void list.refetch()}
              />
            ) : null}
            {list.error && !rows.length ? null : list.isLoading ? (
              <div className="empty-state" role="status">
                <ShimmerText text="Loading connections…" />
              </div>
            ) : !rows.length && emptyFilters.length ? (
              <div className="empty-state">
                No {emptyFilters.map(({ noun }) => noun).join(' or ')} selected.{' '}
                <button
                  type="button"
                  className="cursor-pointer bg-transparent p-0 text-accent hover:underline"
                  onClick={() =>
                    updateSearch(
                      Object.assign({}, ...emptyFilters.map(({ dim }) => networkSetFilterPatch(dim, ALL_SET_FILTER))),
                    )
                  }
                >
                  Select all
                </button>
              </div>
            ) : rows.length === 0 ? (
              <div className="empty-state">
                {hasFilters ? 'No connections match filters' : 'No connections in this range'}
              </div>
            ) : (
              <NetworkTable
                rows={rows}
                selectedIdx={selectedIdx}
                filterKey={filterKey}
                scrollRef={scrollRef}
                pagination={{
                  hasNextPage: !!list.hasNextPage,
                  isFetching: list.isFetching,
                  isRefetching: list.isRefetching,
                  isFetchingNextPage: list.isFetchingNextPage,
                  isFetchNextPageError: list.isFetchNextPageError,
                  fetchNextPage: () => void list.fetchNextPage({ cancelRefetch: false }),
                }}
                onOpen={openConnection}
              />
            )}
          </div>
        </div>
        {openId ? (
          <NetworkDrawer
            mobile={mobile}
            row={openRow}
            search={search}
            error={openRowQuery.error}
            onRetry={() => void openRowQuery.refetch()}
            outsideList={openIndex < 0 && !list.isLoading}
            proxyUrl={proxyUrl(origin)}
            hasPrev={openIndex > 0}
            hasNext={openIndex >= 0 && openIndex < rows.length - 1}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            onClose={() => closeConnection()}
            onOpen={openConnection}
            onFilter={(patch) => applyDrawerFilters(patch)}
            onReplaceFilters={(patch) => applyDrawerFilters(patch, true)}
          />
        ) : null}
      </div>
    )
  }

  return (
    <div className="content">
      <div className="page flex min-h-full flex-1">
        <PageHeader
          kicker="net · connections"
          title="Network"
          subtitle={
            <span className="font-mono">
              CONNECT tunnels from agents · metadata only · retained {settings.retentionDays}d
            </span>
          }
          variant="integrated"
          action={
            <div className="flex items-center gap-2">
              <NetworkProxyPill enabled={enabled} port={origin.port} />
              {enabled ? (
                <RequestsTimeframePicker
                  value={{ timeframe: search.timeframe, from: search.from, to: search.to }}
                  earliestRetainedAt={summary?.earliestRetainedAt}
                  onChange={(value) => {
                    setCursorId(undefined)
                    scrollRef.current?.scrollTo({ top: 0 })
                    updateSearch({ ...value, ranges: undefined })
                  }}
                />
              ) : null}
            </div>
          }
        />
        {enabled && summaryQuery.error ? (
          <NetworkQueryError
            message="Could not refresh the network summary."
            onRetry={() => void summaryQuery.refetch()}
          />
        ) : null}
        {body}
      </div>
    </div>
  )
}
