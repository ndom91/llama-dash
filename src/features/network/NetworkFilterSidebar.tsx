import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { MultiSelectFilter, type MultiSelectFilterOption } from '../../components/MultiSelectFilter'
import type { NetworkQuery } from '../../lib/network-query'
import { NETWORK_NO_KEY, NETWORK_OUTCOMES, type NetworkSummary } from '../../lib/schemas/network'
import type { SetFilter } from '../../lib/request-filters'
import type { NetworkSetFilterDimension } from './networkSearch'
import { LogFilterField } from '../../components/LogFilterField'
import { LogFilterSidebar } from '../../components/LogFilterSidebar'
import { withSelected } from '../requests/requestsListUtils'

type Props = {
  query: NetworkQuery
  facets: NetworkSummary['facets'] | undefined
  hasFilters: boolean
  onHostChange: (host: string | undefined) => void
  onSetFilterChange: (dim: NetworkSetFilterDimension, filter: SetFilter) => void
  onClearClient: () => void
  onClear: () => void
}

const OUTCOME_OPTIONS: MultiSelectFilterOption[] = NETWORK_OUTCOMES.map((outcome) => ({
  value: outcome,
  label: outcome,
}))

export function NetworkFilterSidebar({
  query,
  facets,
  hasFilters,
  onHostChange,
  onSetFilterChange,
  onClearClient,
  onClear,
}: Props) {
  const [hostDraft, setHostDraft] = useState(query.host ?? '')
  useEffect(() => setHostDraft(query.host ?? ''), [query.host])
  useEffect(() => {
    if (hostDraft === (query.host ?? '')) return
    const timeout = window.setTimeout(() => onHostChange(hostDraft.trim() || undefined), 180)
    return () => window.clearTimeout(timeout)
  }, [hostDraft, query.host, onHostChange])

  const exact = query.hostExact && hostDraft === query.host
  const keyOptions = useMemo<MultiSelectFilterOption[]>(() => {
    const keys = (facets?.keys ?? []).filter((key) => key.keyId !== null)
    return withSelected(
      [
        ...keys.map((key) => ({ value: key.keyId as string, label: key.keyName ?? (key.keyId as string) })),
        { value: NETWORK_NO_KEY, label: 'No key', system: true },
      ],
      query.keyFilter.values,
    )
  }, [facets?.keys, query.keyFilter.values])
  const portOptions = useMemo<MultiSelectFilterOption[]>(
    () =>
      withSelected(
        (facets?.ports ?? []).map(({ port }) => ({ value: String(port), label: String(port) })),
        query.portFilter.values,
      ),
    [facets?.ports, query.portFilter.values],
  )
  const hostOptions = useMemo<MultiSelectFilterOption[]>(() => {
    const hosts = new Set(facets?.hosts.map(({ host }) => host))
    for (const host of query.hostFilter.values) hosts.add(host)
    return [...hosts].sort().map((host) => ({ value: host, label: host }))
  }, [facets?.hosts, query.hostFilter.values])
  const hostCounts = useMemo(
    () => Object.fromEntries((facets?.hosts ?? []).map(({ host, count }) => [host, count])),
    [facets?.hosts],
  )
  const counts = useMemo(() => {
    const out: Record<string, number> = {}
    for (const key of facets?.keys ?? []) out[key.keyId ?? NETWORK_NO_KEY] = key.count
    for (const outcome of facets?.outcomes ?? []) out[outcome.outcome] = outcome.count
    return out
  }, [facets?.keys, facets?.outcomes])
  const portCounts = useMemo(
    () => Object.fromEntries((facets?.ports ?? []).map(({ port, count }) => [String(port), count])),
    [facets?.ports],
  )

  return (
    <LogFilterSidebar
      label={exact ? 'Exact host filter. Edit to search by substring' : 'Filter by host'}
      placeholder="host contains…"
      hint={exact ? 'exact host' : undefined}
      searchDraft={hostDraft}
      onSearchDraftChange={setHostDraft}
      onClearSearch={() => {
        setHostDraft('')
        onHostChange(undefined)
      }}
      hasFilters={hasFilters || !!hostDraft}
      onClearFilters={() => {
        setHostDraft('')
        onClear()
      }}
    >
      <LogFilterField label="Outcome">
        <MultiSelectFilter
          aria-label="Filter by outcome"
          noun="outcomes"
          options={OUTCOME_OPTIONS}
          counts={counts}
          value={query.outcomeFilter}
          onChange={(filter) => onSetFilterChange('outcome', filter)}
        />
      </LogFilterField>
      <LogFilterField label="Key">
        <MultiSelectFilter
          aria-label="Filter by key"
          noun="keys"
          options={keyOptions}
          counts={counts}
          value={query.keyFilter}
          onChange={(filter) => onSetFilterChange('key', filter)}
        />
      </LogFilterField>
      <LogFilterField label="Port">
        <MultiSelectFilter
          aria-label="Filter by port"
          noun="ports"
          options={portOptions}
          counts={portCounts}
          value={query.portFilter}
          onChange={(filter) => onSetFilterChange('port', filter)}
        />
      </LogFilterField>
      <LogFilterField label="Host">
        <MultiSelectFilter
          aria-label="Filter by hostnames"
          noun="hosts"
          options={hostOptions}
          counts={hostCounts}
          value={query.hostFilter}
          onChange={(filter) => onSetFilterChange('targetHost', filter)}
        />
      </LogFilterField>
      {query.client ? (
        <button
          type="button"
          onClick={onClearClient}
          className="mb-4 inline-flex max-w-full h-7 cursor-pointer items-center gap-1.5 rounded-[2px] border border-border bg-surface-2 px-2 font-mono text-[11px] text-fg"
          aria-label={`Remove client filter ${query.client}`}
        >
          <span className="truncate">client {query.client}</span>
          <X className="size-3 text-fg-muted" aria-hidden="true" />
        </button>
      ) : null}
    </LogFilterSidebar>
  )
}
