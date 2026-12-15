import { Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { MultiSelectFilter, type MultiSelectFilterOption } from '../../components/MultiSelectFilter'
import type { NetworkQuery } from '../../lib/network-query'
import { NETWORK_NO_KEY, NETWORK_OUTCOMES, type NetworkSummary } from '../../lib/schemas/network'
import type { SetFilter } from '../../lib/request-filters'
import type { NetworkSetFilterDimension } from './networkSearch'
import { LINK_BUTTON } from './networkStyles'

type Props = {
  query: NetworkQuery
  facets: NetworkSummary['facets'] | undefined
  total: number | undefined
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

export function NetworkFilterBar({
  query,
  facets,
  total,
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

  const keyOptions = useMemo<MultiSelectFilterOption[]>(() => {
    const keys = (facets?.keys ?? []).filter((key) => key.keyId !== null)
    return [
      ...keys.map((key) => ({ value: key.keyId as string, label: key.keyName ?? (key.keyId as string) })),
      { value: NETWORK_NO_KEY, label: 'No key', system: true },
    ]
  }, [facets?.keys])
  const portOptions = useMemo<MultiSelectFilterOption[]>(
    () => (facets?.ports ?? []).map(({ port }) => ({ value: String(port), label: String(port) })),
    [facets?.ports],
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
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-1 px-4 py-2.5">
      <label className="relative flex h-8 w-[240px] items-center max-sm:w-full">
        <Search className="pointer-events-none absolute left-2.5 size-3.5 text-fg-faint" aria-hidden="true" />
        <input
          type="search"
          aria-label="Filter by host"
          placeholder="host contains…"
          value={hostDraft}
          onChange={(event) => setHostDraft(event.target.value)}
          className="h-8 w-full rounded-[2px] border border-border-strong bg-surface-0 pr-2.5 pl-8 font-mono text-xs text-fg outline-none placeholder:text-fg-faint focus:border-accent"
        />
      </label>
      <div className="w-[150px] max-sm:min-w-[120px] max-sm:flex-1">
        <MultiSelectFilter
          aria-label="Filter by outcome"
          noun="outcomes"
          allLabel="outcome all"
          options={OUTCOME_OPTIONS}
          counts={counts}
          value={query.outcomeFilter}
          onChange={(filter) => onSetFilterChange('outcome', filter)}
        />
      </div>
      <div className="w-[150px] max-sm:min-w-[120px] max-sm:flex-1">
        <MultiSelectFilter
          aria-label="Filter by key"
          noun="keys"
          allLabel="key all"
          options={keyOptions}
          counts={counts}
          value={query.keyFilter}
          onChange={(filter) => onSetFilterChange('key', filter)}
        />
      </div>
      <div className="w-[150px] max-sm:min-w-[120px] max-sm:flex-1">
        <MultiSelectFilter
          aria-label="Filter by port"
          noun="ports"
          allLabel="port all"
          options={portOptions}
          counts={portCounts}
          value={query.portFilter}
          onChange={(filter) => onSetFilterChange('port', filter)}
        />
      </div>
      {query.client ? (
        <button
          type="button"
          onClick={onClearClient}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[2px] border border-border bg-surface-2 px-2 font-mono text-[11px] text-fg"
          aria-label={`Remove client filter ${query.client}`}
        >
          client {query.client}
          <X className="size-3 text-fg-faint" aria-hidden="true" />
        </button>
      ) : null}
      {hasFilters ? (
        <button type="button" className={LINK_BUTTON} onClick={onClear}>
          clear
        </button>
      ) : null}
      <span className="ml-auto font-mono text-[11.5px] text-fg-faint tabular-nums">
        {total === undefined ? '' : `${total.toLocaleString()} tunnels`}
      </span>
    </div>
  )
}
