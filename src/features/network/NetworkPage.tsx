import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader } from '../../components/PageHeader'
import { RouteError } from '../../components/RouteError'
import { RouteNetworkSkeleton } from '../../components/skeleton/RouteNetworkSkeleton'
import { isLeaderPending } from '../../lib/nav-leader'
import { isTypingTarget } from '../../lib/is-typing-target'
import {
  useNetworkConnection,
  useNetworkConnections,
  useNetworkProxySettings,
  useNetworkSummary,
} from '../../lib/queries'
import { isSetFilterActive, type SetFilter } from '../../lib/request-filters'
import { setFilterPatch } from '../../lib/search-set-filter'
import { RequestsTimeframePicker } from '../requests/RequestsTimeframePicker'
import { NetworkDrawer } from './NetworkDrawer'
import { NetworkFilterBar } from './NetworkFilterBar'
import { NetworkProxyOff } from './NetworkProxyOff'
import { NetworkProxyPill } from './NetworkProxyPill'
import { NetworkProxyWaiting } from './NetworkProxyWaiting'
import { NetworkStatsStrip } from './NetworkStatsStrip'
import { NetworkTable } from './NetworkTable'
import { NetworkTrafficChart } from './NetworkTrafficChart'
import { type NetworkSearch, type NetworkSetFilterDimension, networkQueryFromSearch } from './networkSearch'
import { proxyUrl, useProxyOrigin } from './useProxyOrigin'

const routeApi = getRouteApi('/network')

/** Filter params cleared by "clear"; the time range and open row stay. */
const FILTER_PARAMS = [
  'host',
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
  const showList = enabled && summary?.everLogged === true
  const list = useNetworkConnections(query, showList)
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data])
  const total = list.data?.pages[0]?.total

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

  const [selectedIdx, setSelectedIdx] = useState(-1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const openIndex = openId ? rows.findIndex((row) => row.id === openId) : -1
  // Linked rows outside the loaded pages are fetched on their own.
  const openRowQuery = useNetworkConnection(openId && openIndex === -1 ? openId : undefined)
  const openRow = openIndex >= 0 ? rows[openIndex] : openRowQuery.data

  const openConnection = useCallback(
    (id: string | undefined, index?: number) => {
      if (index !== undefined) setSelectedIdx(index)
      updateSearch({ net: id })
    },
    [updateSearch],
  )
  const step = useCallback(
    (delta: 1 | -1) => {
      if (rows.length === 0) return
      const from = openId ? openIndex : selectedIdx
      const index = Math.max(0, Math.min(rows.length - 1, from + delta))
      if (openId) openConnection(rows[index].id, index)
      else setSelectedIdx(index)
    },
    [rows, openId, openIndex, selectedIdx, openConnection],
  )

  useEffect(() => {
    if (!showList) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if ((event.target as HTMLElement).closest?.('[data-request-histogram], [data-request-timeframe]')) return
      if (isTypingTarget(event) || isLeaderPending()) return
      if (event.key === 'ArrowDown' || event.key === 'j') {
        event.preventDefault()
        step(1)
      } else if (event.key === 'ArrowUp' || event.key === 'k') {
        event.preventDefault()
        step(-1)
      } else if (event.key === 'Enter' && selectedIdx >= 0 && selectedIdx < rows.length) {
        event.preventDefault()
        openConnection(rows[selectedIdx].id, selectedIdx)
      } else if (event.key === 'Escape' && openId) {
        event.preventDefault()
        openConnection(undefined)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showList, step, selectedIdx, rows, openId, openConnection])

  const onSetFilterChange = useCallback(
    (dim: NetworkSetFilterDimension, filter: SetFilter) => updateSearch(setFilterPatch(dim, filter)),
    [updateSearch],
  )
  const onHostChange = useCallback((host: string | undefined) => updateSearch({ host }), [updateSearch])
  const hasFilters =
    !!query.host ||
    !!query.client ||
    !!query.ranges?.length ||
    [query.keyFilter, query.outcomeFilter, query.portFilter].some(isSetFilterActive)

  if (settingsQuery.error && !settings) {
    return (
      <RouteError
        kicker="net · connections"
        title="Failed to load network proxy"
        message={settingsQuery.error.message}
      />
    )
  }
  if (!settings || (enabled && !summary)) return <RouteNetworkSkeleton />

  let body: ReactNode
  if (!enabled) {
    body = <NetworkProxyOff settings={settings} origin={origin} />
  } else if (!showList || !summary) {
    body = <NetworkProxyWaiting settings={settings} origin={origin} />
  } else {
    body = (
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-0">
          <NetworkFilterBar
            query={query}
            facets={summary.facets}
            total={total}
            hasFilters={hasFilters}
            onHostChange={onHostChange}
            onSetFilterChange={onSetFilterChange}
            onClearClient={() => updateSearch({ client: undefined })}
            onClear={() => updateSearch({}, true)}
          />
          <NetworkStatsStrip summary={summary} />
          <NetworkTrafficChart
            summary={summary}
            ranges={query.ranges}
            onRangesChange={(ranges) => updateSearch({ ranges: ranges.length ? ranges : undefined })}
          />
          {list.isLoading ? (
            <div className="empty-state">Loading connections…</div>
          ) : rows.length === 0 ? (
            <div className="border-b border-border px-4 py-3 font-mono text-[12px] text-fg-faint">
              No connections in this range
            </div>
          ) : (
            <NetworkTable
              rows={rows}
              selectedIdx={selectedIdx}
              openId={openId}
              compact={!!openId}
              idleTimeoutMs={settings.idleTimeoutSeconds * 1000}
              scrollRef={scrollRef}
              pagination={{
                hasNextPage: !!list.hasNextPage,
                isFetching: list.isFetching,
                isFetchNextPageError: list.isFetchNextPageError,
                fetchNextPage: () => void list.fetchNextPage({ cancelRefetch: false }),
              }}
              onOpen={(id, index) => openConnection(id, index)}
            />
          )}
        </div>
        {openId ? (
          <NetworkDrawer
            row={openRow}
            settings={settings}
            proxyUrl={proxyUrl(origin)}
            hasPrev={openIndex > 0}
            hasNext={openIndex >= 0 && openIndex < rows.length - 1}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            onClose={() => openConnection(undefined)}
            onOpen={(id) => openConnection(id)}
            onFilter={(patch) => updateSearch(patch)}
            onReplaceFilters={(patch) => updateSearch(patch, true)}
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
                    setSelectedIdx(-1)
                    scrollRef.current?.scrollTo({ top: 0 })
                    updateSearch({ ...value, ranges: undefined })
                  }}
                />
              ) : null}
            </div>
          }
        />
        {body}
      </div>
    </div>
  )
}
