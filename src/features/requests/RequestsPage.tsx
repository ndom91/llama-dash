import { ShimmerText } from '../../components/ShimmerText'
import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DurationBar } from '../../components/DurationBar'
import { PageHeader } from '../../components/PageHeader'
import {
  ResponsiveDisclosure,
  ResponsiveDisclosurePanel,
  ResponsiveDisclosureTrigger,
} from '../../components/ResponsiveDisclosure'
import { RouteError } from '../../components/RouteError'
import { StatusCell } from '../../components/StatusCell'
import { cn } from '../../lib/cn'
import { isTypingTarget } from '../../lib/is-typing-target'
import {
  DEFAULT_REQUEST_TIMEFRAME,
  mergeRequestIntervals,
  requestMatchesIntervals,
  type RequestInterval,
} from '../../lib/request-timeframe'
import { isLeaderPending } from '../../lib/nav-leader'
import {
  requestQueryOptions,
  useAttributionSettings,
  useRequestFilterCounts,
  useRequestFilterOptions,
  useRequestHistogram,
  useRequestsList,
} from '../../lib/queries'
import { useMediaQuery } from '../../lib/use-media-query'
import { useSkeletonReveal } from '../../lib/use-skeleton-reveal'
import { RequestsFilterSidebar } from './RequestsFilterSidebar'
import { RequestsMatchCount } from './RequestsMatchCount'
import { RequestsHistogram } from './RequestsHistogram'
import { RequestsPageSkeleton } from './RequestsPageSkeleton'
import { RequestsPaginationCard } from './RequestsPaginationCard'
import { RequestsTimeframePicker } from './RequestsTimeframePicker'
import { RequestsSortHeader } from './RequestsSortHeader'
import { RequestsVirtualColgroup } from './RequestsVirtualColgroup'
import { formatCostUsd } from './requestDetailUtils'
import { shouldLoadNextRequestPage } from './requestPagination'
import {
  colWidthsFor,
  formatWhen,
  REQUEST_HOST_FILTER_NONE,
  REQUEST_KEY_FILTER_NONE,
  REQUEST_KEY_FILTER_PROXY,
  REQUESTS_ALL_COLS,
  REQUESTS_ROW_HEIGHT,
  type RequestListFilters,
  type RequestsColKey,
  requestKeyLabel,
  requestKeyNameFilterValue,
  type SortDir,
  type SortKey,
  type StatusFilter,
  toOption,
  withSelected,
} from './requestsListUtils'
import {
  ALL_SET_FILTER,
  isSetFilterActive,
  isSetFilterEmpty,
  requestKeyFilterLabel,
  type SetFilter,
} from '../../lib/request-filters'
import { type RequestsSearch, setFilterFromSearch, setFilterSearchPatch } from './requestsSearch'
import { useFreshRowIds } from './use-fresh-row-ids'

const requestsRouteApi = getRouteApi('/requests/')
const MOBILE_TABLE_WIDTH = 600

export function RequestsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const routeSearch = requestsRouteApi.useSearch()
  const timeframe = routeSearch.timeframe ?? DEFAULT_REQUEST_TIMEFRAME
  const from = routeSearch.from
  const to = routeSearch.to
  const showMcpRelays = routeSearch.mcp === true
  const statusFilter: StatusFilter = routeSearch.status ?? 'all'
  const selectedRanges = routeSearch.ranges ?? NO_RANGES
  const { data: attribution } = useAttributionSettings()
  const filterOptionsQuery = useRequestFilterOptions()
  const filterOptions = filterOptionsQuery.data

  const search = routeSearch.q ?? ''
  const modelFilter = useMemo(
    () => setFilterFromSearch({ model: routeSearch.model, model_not: routeSearch.model_not }, 'model'),
    [routeSearch.model, routeSearch.model_not],
  )
  const sortKey: SortKey = routeSearch.sortKey ?? 'startedAt'
  const sortDir: SortDir = routeSearch.sortDir ?? 'desc'
  const keyFilter = useMemo(
    () => setFilterFromSearch({ key: routeSearch.key, key_not: routeSearch.key_not }, 'key'),
    [routeSearch.key, routeSearch.key_not],
  )
  const routingFilter = useMemo(
    () => setFilterFromSearch({ routing: routeSearch.routing, routing_not: routeSearch.routing_not }, 'routing'),
    [routeSearch.routing, routeSearch.routing_not],
  )
  const clientFilter = routeSearch.client ?? ''
  const hostFilter = useMemo(
    () => setFilterFromSearch({ host: routeSearch.host, host_not: routeSearch.host_not }, 'host'),
    [routeSearch.host, routeSearch.host_not],
  )
  const endUserFilter = routeSearch.endUser ?? ''
  const sessionFilter = routeSearch.session ?? ''
  const [searchDraft, setSearchDraft] = useState(search)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const hasLocalFilters =
    searchDraft !== '' ||
    isSetFilterActive(modelFilter) ||
    isSetFilterActive(keyFilter) ||
    isSetFilterActive(routingFilter) ||
    clientFilter !== '' ||
    isSetFilterActive(hostFilter) ||
    endUserFilter !== '' ||
    sessionFilter !== ''

  const filters = useMemo<RequestListFilters>(
    () => ({
      statusFilter,
      modelFilter,
      keyFilter,
      routingFilter,
      clientFilter,
      hostFilter,
      endUserFilter,
      sessionFilter,
    }),
    [statusFilter, modelFilter, keyFilter, routingFilter, clientFilter, hostFilter, endUserFilter, sessionFilter],
  )
  const [debouncedAttribution, setDebouncedAttribution] = useState({ clientFilter, endUserFilter, sessionFilter })
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedAttribution({ clientFilter, endUserFilter, sessionFilter }), 180)
    return () => window.clearTimeout(timer)
  }, [clientFilter, endUserFilter, sessionFilter])
  const queryFilters = useMemo(
    () => ({
      ...filters,
      ...debouncedAttribution,
      search,
      includeMcp: showMcpRelays,
      sortKey,
      sortDir,
      timeframe,
      from,
      to,
      ranges: selectedRanges,
    }),
    [filters, debouncedAttribution, search, showMcpRelays, sortKey, sortDir, timeframe, from, to, selectedRanges],
  )
  const { data, error, isLoading, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } =
    useRequestsList([], statusFilter, queryFilters)

  const histogramFilters = useMemo(
    () => ({ ...queryFilters, ranges: undefined, sortKey: undefined, sortDir: undefined }),
    [queryFilters],
  )
  const {
    data: histogramData,
    isError: histogramError,
    refetch: refetchHistogram,
  } = useRequestHistogram(histogramFilters, statusFilter)
  const histogram = histogramData?.buckets
  const bucketMs = histogramData?.bucketMs ?? 60_000
  const selectedBuckets = useMemo(
    () =>
      histogram
        ?.filter((b) => selectedRanges.length && requestMatchesIntervals(b.timestamp, selectedRanges))
        .map((b) => b.timestamp) ?? [],
    [histogram, selectedRanges],
  )
  const updateSearch = useCallback(
    (patch: Partial<RequestsSearch>) => {
      navigate({
        to: '/requests',
        search: (prev) => {
          const next: Record<string, unknown> = { ...prev, ...patch }
          for (const k of Object.keys(patch)) {
            const v = next[k]
            // Empty arrays stay: an empty inclusion list means "nothing selected".
            if (v === undefined || v === '' || (v === 'all' && k !== 'timeframe')) delete next[k]
          }
          return next as RequestsSearch
        },
        replace: true,
      })
    },
    [navigate],
  )

  const setSelectedRanges = useCallback(
    (ranges: RequestInterval[]) => updateSearch({ ranges: ranges.length ? ranges : undefined }),
    [updateSearch],
  )
  const selectBuckets = useCallback(
    (timestamps: number[]) =>
      setSelectedRanges(mergeRequestIntervals(timestamps.map((from) => ({ from, to: from + bucketMs })))),
    [bucketMs, setSelectedRanges],
  )
  const [selectedIdx, setSelectedIdx] = useState(-1)
  const [hoveredRequestId, setHoveredRequestId] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSearchDraft(search)
  }, [search])

  useEffect(() => {
    if (searchDraft === search) return
    const timeout = window.setTimeout(() => updateSearch({ q: searchDraft || undefined }), 180)
    return () => window.clearTimeout(timeout)
  }, [search, searchDraft, updateSearch])

  const allRows = useMemo(() => data?.pages.flatMap((p) => p.requests) ?? [], [data])

  const models = filterOptions?.models ?? NO_VALUES
  const keyNames = filterOptions?.keys ?? NO_VALUES
  const hosts = filterOptions?.hosts ?? NO_VALUES

  const systemKeys = filterOptions?.systemKeys ?? NO_VALUES

  const modelOptions = useMemo(
    () => withSelected(models.map(toOption), modelFilter.values),
    [models, modelFilter.values],
  )
  const keyOptions = useMemo(
    () =>
      withSelected(
        [
          { value: REQUEST_KEY_FILTER_PROXY, label: 'proxy' },
          { value: REQUEST_KEY_FILTER_NONE, label: 'No key', system: true },
          ...keyNames.map((k) => ({ value: requestKeyNameFilterValue(k), label: k, system: systemKeys.includes(k) })),
        ],
        keyFilter.values,
        (value) => ({ value, label: requestKeyFilterLabel(value) }),
      ),
    [keyNames, systemKeys, keyFilter.values],
  )
  const hostOptions = useMemo(
    () =>
      withSelected(
        [{ value: REQUEST_HOST_FILTER_NONE, label: 'No host', system: true }, ...hosts.map(toOption)],
        hostFilter.values,
      ),
    [hosts, hostFilter.values],
  )
  const { data: filterCounts } = useRequestFilterCounts({ timeframe, from, to, includeMcp: showMcpRelays })

  const displayed = allRows

  useEffect(() => {
    const values = modelFilter.values
    if (values.length === 0 || models.length === 0) return
    if (values.every((f) => models.includes(f))) return
    const resolved = values.map((f) => models.find((m) => m === f || m.endsWith(`/${f}`)) ?? f)
    if (resolved.some((m, i) => m !== values[i]))
      updateSearch(setFilterSearchPatch('model', { mode: modelFilter.mode, values: resolved }))
  }, [models, modelFilter, updateSearch])

  const freshRowIds = useFreshRowIds(allRows, queryFilters)
  // Every filter change is a new query key, so isLoading flips back to true. Only the first load
  // gets the page skeleton; later loads keep the sidebar mounted and skip the reveal fade.
  const [hasLoaded, setHasLoaded] = useState(false)
  if (data && !hasLoaded) setHasLoaded(true)
  const showPageSkeleton = isLoading && !hasLoaded
  const reveal = useSkeletonReveal(showPageSkeleton)
  const rows = displayed

  const prefetchId = hoveredRequestId ?? rows[selectedIdx]?.id
  useEffect(() => {
    if (!prefetchId) return
    // Ignore rows crossed while moving the pointer or quickly stepping with j/k.
    const timer = window.setTimeout(() => {
      void qc.prefetchQuery(requestQueryOptions(prefetchId, 'low'))
    }, 100)
    return () => window.clearTimeout(timer)
  }, [prefetchId, qc])

  const openRequest = useCallback(
    (id: string) => {
      void qc.prefetchQuery(requestQueryOptions(id))
      void navigate({ to: '/requests/$id', params: { id } })
    },
    [navigate, qc],
  )

  const errCount = useMemo(() => displayed.filter((r) => r.statusCode >= 400).length, [displayed])
  const maxDuration = useMemo(() => rows.reduce((max, row) => Math.max(max, row.durationMs), 0), [rows])

  // responsive column visibility — table-layout:fixed so colgroup must match cells
  const dropCacheCost = useMediaQuery('(max-width: 1600px)')
  const dropTokens = useMediaQuery('(max-width: 1280px)')
  const dropApiKey = useMediaQuery('(max-width: 1400px)')
  const mobile = useMediaQuery('(max-width: 768px)')
  const visibleCols = useMemo(() => {
    const set = new Set<RequestsColKey>(REQUESTS_ALL_COLS)
    if (dropApiKey) set.delete('apiKey')
    if (dropCacheCost) {
      set.delete('cache')
      set.delete('cost')
    }
    if (dropTokens) {
      set.delete('tokIn')
      set.delete('tokOut')
    }
    return set
  }, [dropApiKey, dropCacheCost, dropTokens])
  const colWidths = useMemo(() => colWidthsFor(visibleCols), [visibleCols])
  const showApiKey = visibleCols.has('apiKey')
  const showCache = visibleCols.has('cache')
  const showCost = visibleCols.has('cost')
  const showTokIn = visibleCols.has('tokIn')
  const showTokOut = visibleCols.has('tokOut')

  const fetchNextRef = useRef({
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    hasLocalFilters,
    fetchNextPage,
    rowCount: rows.length,
  })
  fetchNextRef.current = {
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    hasLocalFilters,
    fetchNextPage,
    rowCount: rows.length,
  }

  const loadNextIfNearEnd = useCallback((lastIndex: number | undefined) => {
    const next = fetchNextRef.current
    if (shouldLoadNextRequestPage({ ...next, lastIndex })) {
      void next.fetchNextPage({ cancelRefetch: false })
    }
  }, [])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => REQUESTS_ROW_HEIGHT,
    overscan: 20,
    onChange: (v) => {
      loadNextIfNearEnd(v.getVirtualItems().at(-1)?.index)
    },
  })

  useEffect(() => {
    if (!isFetching && !isFetchNextPageError) loadNextIfNearEnd(virtualizer.getVirtualItems().at(-1)?.index)
  }, [isFetching, isFetchNextPageError, virtualizer, loadNextIfNearEnd])

  useEffect(() => {
    if (selectedIdx >= 0) virtualizer.scrollToIndex(selectedIdx, { align: 'auto' })
  }, [selectedIdx, virtualizer])

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        (e.target as HTMLElement).closest?.('[data-request-histogram], [data-request-timeframe]')
      )
        return
      if (isTypingTarget(e)) {
        setSelectedIdx(-1)
        if (e.key === 'Escape') (e.target as HTMLElement).blur()
        return
      }

      // `g k` navigates to API Keys; without this, it would also move the row
      // selection up. See nav-leader.ts for why propagation can't be used here.
      if (isLeaderPending()) return

      if (e.key === '/' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        setFiltersOpen(true)
        requestAnimationFrame(() => searchRef.current?.focus())
        return
      }

      if (rows.length === 0) return

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault()
        setSelectedIdx((i) => Math.min(i + 1, rows.length - 1))
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault()
        setSelectedIdx((i) => Math.max(i - 1, 0))
      } else if (e.key === 'Enter' && selectedIdx >= 0 && selectedIdx < rows.length) {
        e.preventDefault()
        openRequest(rows[selectedIdx].id)
      }
    },
    [rows, selectedIdx, openRequest],
  )

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onKeyDown])

  useEffect(() => {
    const clearSelection = () => setSelectedIdx(-1)
    window.addEventListener('blur', clearSelection)
    return () => window.removeEventListener('blur', clearSelection)
  }, [])

  const toggleSort = (key: SortKey) => {
    setSelectedIdx(-1)
    setHoveredRequestId(null)
    scrollRef.current?.scrollTo({ top: 0 })
    if (sortKey === key) {
      const nextDir: SortDir = sortDir === 'asc' ? 'desc' : 'asc'
      updateSearch({ sortDir: nextDir, sortKey: key })
    } else {
      const nextDir: SortDir = key === 'startedAt' ? 'desc' : 'asc'
      updateSearch({ sortKey: key, sortDir: nextDir })
    }
  }

  const hasFilters =
    searchDraft !== '' ||
    statusFilter !== 'all' ||
    isSetFilterActive(modelFilter) ||
    isSetFilterActive(keyFilter) ||
    isSetFilterActive(routingFilter) ||
    showMcpRelays ||
    clientFilter !== '' ||
    isSetFilterActive(hostFilter) ||
    endUserFilter !== '' ||
    sessionFilter !== '' ||
    selectedRanges.length > 0 ||
    timeframe !== DEFAULT_REQUEST_TIMEFRAME

  const emptySetFilters = (
    [
      { dim: 'model', noun: 'models', filter: modelFilter },
      { dim: 'key', noun: 'keys', filter: keyFilter },
      { dim: 'routing', noun: 'routing', filter: routingFilter },
      { dim: 'host', noun: 'hosts', filter: hostFilter },
    ] as const satisfies ReadonlyArray<{ dim: string; noun: string; filter: SetFilter }>
  ).filter((f) => isSetFilterEmpty(f.filter))

  const clearFilters = () => {
    setSearchDraft('')
    updateSearch({
      ranges: undefined,
      timeframe: undefined,
      from: undefined,
      to: undefined,
      q: undefined,
      status: undefined,
      model: undefined,
      key: undefined,
      routing: undefined,
      host: undefined,
      model_not: undefined,
      key_not: undefined,
      routing_not: undefined,
      host_not: undefined,
      mcp: undefined,
      client: undefined,
      endUser: undefined,
      session: undefined,
    })
  }

  if (error && !data) {
    return <RouteError kicker="dsh · requests" title="Failed to load requests" message={error.message} />
  }

  return (
    <div className="content">
      <div className="page flex min-h-full flex-1">
        <PageHeader
          kicker="req · log"
          title="Request log"
          subtitle="proxied API calls across retained history"
          variant="integrated"
          action={
            <RequestsTimeframePicker
              value={{ timeframe, from, to }}
              earliestRetainedAt={histogramData?.earliestRetainedAt}
              onChange={(value) => {
                setSelectedIdx(-1)
                scrollRef.current?.scrollTo({ top: 0 })
                updateSearch({ ...value, ranges: undefined })
              }}
            />
          }
        />

        {showPageSkeleton ? (
          <RequestsPageSkeleton />
        ) : (
          <div
            className={cn(
              'grid min-h-0 flex-1 grid-cols-[240px_minmax(0,1fr)] items-stretch gap-0 max-[1280px]:grid-cols-[200px_minmax(0,1fr)] max-[1100px]:grid-cols-[180px_minmax(0,1fr)] max-[900px]:grid-cols-1 max-[900px]:grid-rows-[auto_minmax(400px,1fr)]',
              reveal && 't-reveal',
            )}
          >
            <RequestsFilterSidebar
              open={filtersOpen}
              onToggle={() => setFiltersOpen((open) => !open)}
              searchRef={searchRef}
              searchDraft={searchDraft}
              onSearchDraftChange={setSearchDraft}
              filters={filters}
              showMcpRelays={showMcpRelays}
              filterOptionsStatus={{
                failed: filterOptionsQuery.isError,
                cached: filterOptions !== undefined,
                pending: filterOptionsQuery.isFetching,
                onRetry: () => void filterOptionsQuery.refetch(),
              }}
              modelOptions={modelOptions}
              keyOptions={keyOptions}
              hostOptions={hostOptions}
              counts={filterCounts}
              attribution={attribution}
              updateSearch={updateSearch}
              hasFilters={hasFilters}
              onClearFilters={clearFilters}
            />

            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 border-l border-border bg-surface-0 max-[900px]:border-l-0">
              {histogramError ? (
                <div
                  role="status"
                  className="flex items-center gap-3 border-b border-border px-4 py-2 text-xs text-fg-muted"
                >
                  Traffic chart could not refresh.
                  <button type="button" className="btn btn-xs" onClick={() => void refetchHistogram()}>
                    Retry chart
                  </button>
                </div>
              ) : null}
              {histogramData?.earliestRetainedAt != null &&
              (timeframe === 'all' ||
                (histogramData.from !== undefined && histogramData.from < histogramData.earliestRetainedAt)) ? (
                <p className="m-0 border-b border-border px-4 py-2 font-mono text-[11px] text-fg-dim">
                  Only retained logs are available. Earliest request:{' '}
                  {new Date(histogramData.earliestRetainedAt).toLocaleString()}.
                </p>
              ) : null}
              {histogram && histogram.length > 0 ? (
                <ResponsiveDisclosure
                  render={<section />}
                  desktopMinWidth={768}
                  className="panel rounded-none! border-t-0! border-x-0! bg-surface-1!"
                >
                  <div className="histogram-header panel-head bg-transparent px-4">
                    <ResponsiveDisclosureTrigger className="responsive-disclosure-trigger flex items-center gap-2 min-[768px]:hidden">
                      <span className="panel-title">Traffic</span>
                      {selectedRanges.length > 0 ? (
                        <span className="panel-sub">{selectedRanges.length} selected ranges</span>
                      ) : null}
                      <ChevronDown className="responsive-disclosure-chevron size-4 text-fg-dim" aria-hidden="true" />
                    </ResponsiveDisclosureTrigger>
                    <div className="max-[767px]:hidden">
                      <span className="panel-title">Requests</span>
                      <span className="panel-sub" style={{ marginLeft: 8 }}>
                        {Math.round(bucketMs / 60_000)}m buckets ·{' '}
                        {timeframe === 'all' ? 'retained history' : timeframe === 'custom' ? 'custom range' : timeframe}
                      </span>
                    </div>
                    {selectedRanges.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs ml-auto !inline-flex items-center"
                        aria-label="Clear time filter"
                        onClick={() => setSelectedRanges([])}
                      >
                        <X className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" /> <span>clear</span>
                      </button>
                    ) : null}
                  </div>
                  <ResponsiveDisclosurePanel>
                    <RequestsHistogram
                      buckets={histogram}
                      selected={selectedBuckets}
                      onSelect={selectBuckets}
                      bucketMs={bucketMs}
                    />
                    <div className="histogram-labels px-4 pb-3">
                      <span>
                        {histogramData?.from !== undefined ? new Date(histogramData.from).toLocaleString() : ''}
                      </span>
                      <span>{timeframe === 'custom' && to !== undefined ? new Date(to).toLocaleString() : 'now'}</span>
                    </div>
                  </ResponsiveDisclosurePanel>
                </ResponsiveDisclosure>
              ) : null}

              <section className="panel !rounded-none !border-x-0 !border-t-0 !bg-surface-1 flex min-h-0 flex-1 flex-col">
                <div className="panel-head bg-transparent px-4">
                  <span className="panel-title">Log</span>
                  <RequestsMatchCount
                    filters={queryFilters}
                    status={statusFilter}
                    loadedCount={displayed.length}
                    errorCount={errCount}
                  />
                  <span className="ml-auto font-mono text-[11px] text-fg-dim max-[600px]:hidden">
                    ↑↓ navigate · ⏎ open · / search
                  </span>
                </div>
                {isLoading ? (
                  <div className="empty-state">
                    <ShimmerText text="Loading requests…" />
                  </div>
                ) : rows.length === 0 && emptySetFilters.length > 0 ? (
                  <div className="empty-state">
                    no {emptySetFilters.map((f) => f.noun).join(' or ')} selected.{' '}
                    <button
                      type="button"
                      className="cursor-pointer bg-transparent p-0 text-accent hover:underline"
                      onClick={() =>
                        updateSearch(
                          Object.assign({}, ...emptySetFilters.map((f) => setFilterSearchPatch(f.dim, ALL_SET_FILTER))),
                        )
                      }
                    >
                      select all
                    </button>
                  </div>
                ) : rows.length === 0 ? (
                  <div className="empty-state">
                    {hasFilters || allRows.length > 0 ? (
                      'no requests match filters'
                    ) : (
                      <>
                        no requests yet. call <code translate="no">/v1/*</code> to populate.
                      </>
                    )}
                    {hasNextPage || (hasLocalFilters && allRows.length > 0) ? (
                      <RequestsPaginationCard
                        hasLocalFilters={hasLocalFilters}
                        hasNextPage={!!hasNextPage}
                        isFetching={isFetching}
                        isFetchingNextPage={isFetchingNextPage}
                        isFetchNextPageError={isFetchNextPageError}
                        onLoadMore={() => void fetchNextPage({ cancelRefetch: false })}
                      />
                    ) : null}
                  </div>
                ) : (
                  <section
                    className="dtable-virtual-wrap min-w-0 max-h-none max-[768px]:overflow-x-auto"
                    aria-label="Request log table"
                    tabIndex={mobile ? 0 : undefined}
                  >
                    <div
                      className="request-table-inner flex min-h-0 flex-1 flex-col"
                      style={mobile ? { minWidth: MOBILE_TABLE_WIDTH } : undefined}
                    >
                      <table className="dtable dtable-virtual">
                        <RequestsVirtualColgroup widths={colWidths} />
                        <thead>
                          <tr>
                            <RequestsSortHeader
                              field="startedAt"
                              current={sortKey}
                              dir={sortDir}
                              onToggle={toggleSort}
                              className="mono"
                            >
                              t
                            </RequestsSortHeader>
                            <th className="mono">endpoint</th>
                            {showApiKey ? <th>api key</th> : null}
                            <th>model</th>
                            <RequestsSortHeader
                              field="statusCode"
                              current={sortKey}
                              dir={sortDir}
                              onToggle={toggleSort}
                            >
                              status
                            </RequestsSortHeader>
                            {showTokIn ? (
                              <RequestsSortHeader
                                field="totalTokens"
                                current={sortKey}
                                dir={sortDir}
                                onToggle={toggleSort}
                                className="num"
                              >
                                tok-in
                              </RequestsSortHeader>
                            ) : null}
                            {showTokOut ? <th className="num">tok-out</th> : null}
                            {showCache ? <th className="num">cache</th> : null}
                            {showCost ? <th className="num">cost</th> : null}
                            <RequestsSortHeader
                              field="durationMs"
                              current={sortKey}
                              dir={sortDir}
                              onToggle={toggleSort}
                              className="num"
                            >
                              duration
                            </RequestsSortHeader>
                          </tr>
                        </thead>
                      </table>
                      <div ref={scrollRef} className="dtable-virtual-body">
                        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                          {virtualizer.getVirtualItems().map((vRow) => {
                            const r = rows[vRow.index]
                            const keyLabel = requestKeyLabel(r)
                            return (
                              // biome-ignore lint/a11y/noStaticElementInteractions: virtual row wrapper, keyboard nav handled in page-level listeners
                              <div
                                key={r.id}
                                tabIndex={-1}
                                className={cn(
                                  'vt-row clickable-row',
                                  vRow.index === selectedIdx && 'selected-row',
                                  freshRowIds.has(r.id) && 't-row-fresh',
                                )}
                                style={{
                                  position: 'absolute',
                                  top: 0,
                                  left: 0,
                                  width: '100%',
                                  height: REQUESTS_ROW_HEIGHT,
                                  transform: `translateY(${vRow.start}px)`,
                                }}
                                onPointerEnter={(e) => {
                                  if (e.pointerType !== 'touch') setHoveredRequestId(r.id)
                                }}
                                onPointerLeave={() => setHoveredRequestId(null)}
                                onClick={() => openRequest(r.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') openRequest(r.id)
                                }}
                              >
                                <table className="dtable dtable-virtual">
                                  <RequestsVirtualColgroup widths={colWidths} />
                                  <tbody>
                                    <tr>
                                      <td className="mono dim" style={{ whiteSpace: 'nowrap' }}>
                                        <span className="block overflow-hidden text-ellipsis whitespace-nowrap">
                                          {formatWhen(r.startedAt)}
                                        </span>
                                      </td>
                                      <td className="mono" translate="no">
                                        <span
                                          className="block overflow-hidden text-ellipsis whitespace-nowrap"
                                          title={r.endpoint}
                                        >
                                          {r.endpoint}
                                        </span>
                                      </td>
                                      {showApiKey ? (
                                        <td className="dim" translate="no">
                                          <span
                                            className="block overflow-hidden text-ellipsis whitespace-nowrap"
                                            title={keyLabel}
                                          >
                                            {keyLabel}
                                          </span>
                                        </td>
                                      ) : null}
                                      <td className="dim" translate="no">
                                        <div className="flex min-w-0 items-center gap-2">
                                          <span
                                            className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap"
                                            title={r.model ?? '—'}
                                          >
                                            {r.model ?? '—'}
                                          </span>
                                          {r.routingActionType ? (
                                            <span
                                              className="shrink-0 border border-info/30 bg-info/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-info max-[1400px]:hidden"
                                              title={`${r.routingRuleName ?? 'routing rule'} · ${r.routingActionType}${r.routingRoutedModel ? ` · ${r.routingRoutedModel}` : ''}`}
                                            >
                                              {r.routingActionType === 'rewrite_model'
                                                ? 'rewrite'
                                                : r.routingActionType === 'continue' || r.routingActionType === 'noop'
                                                  ? 'continue'
                                                  : 'reject'}
                                            </span>
                                          ) : null}
                                        </div>
                                      </td>
                                      <td>
                                        <StatusCell code={r.statusCode} streamed={r.streamed} />
                                      </td>
                                      {showTokIn ? <td className="num dim">{r.promptTokens ?? '—'}</td> : null}
                                      {showTokOut ? <td className="num">{r.completionTokens ?? '—'}</td> : null}
                                      {showCache ? (
                                        <td className="num dim">
                                          {'cacheReadTokens' in r ? (r.cacheReadTokens?.toLocaleString() ?? '—') : '—'}
                                        </td>
                                      ) : null}
                                      {showCost ? (
                                        <td className="num">
                                          {'costUsd' in r && r.costUsd != null ? formatCostUsd(r.costUsd) : '—'}
                                        </td>
                                      ) : null}
                                      <td>
                                        <DurationBar
                                          ms={r.durationMs}
                                          maxMs={maxDuration}
                                          isErr={r.statusCode >= 400}
                                        />
                                      </td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>
                            )
                          })}
                        </div>
                        {hasLocalFilters || (hasNextPage && isFetchNextPageError) ? (
                          <RequestsPaginationCard
                            hasLocalFilters={hasLocalFilters}
                            hasNextPage={!!hasNextPage}
                            isFetching={isFetching}
                            isFetchingNextPage={isFetchingNextPage}
                            isFetchNextPageError={isFetchNextPageError}
                            onLoadMore={() => void fetchNextPage({ cancelRefetch: false })}
                          />
                        ) : isFetchingNextPage ? (
                          <div className="empty-state" style={{ paddingBlock: 8 }} role="status">
                            <ShimmerText text="Loading older requests…" />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </section>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const NO_VALUES: readonly string[] = []

const NO_RANGES: RequestInterval[] = []
