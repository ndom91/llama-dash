import { Checkbox } from '../../components/Checkbox'
import { LogFilterSidebar } from '../../components/LogFilterSidebar'
import { MultiSelectFilter, type MultiSelectFilterOption } from '../../components/MultiSelectFilter'
import { Select, type SelectOption } from '../../components/Select'
import type { AttributionSettings } from '../../lib/api'
import type { RequestFilterCounts } from '../../lib/schemas/request'
import { RequestsAttributionFilterInput } from './RequestsAttributionFilterInput'
import { LogFilterField } from '../../components/LogFilterField'
import type { RequestListFilters, StatusFilter } from './requestsListUtils'
import { type RequestsSearch, setFilterSearchPatch } from './requestsSearch'

type Props = {
  searchDraft: string
  onSearchDraftChange: (value: string) => void
  filters: RequestListFilters
  showMcpRelays: boolean
  filterOptionsStatus: { failed: boolean; cached: boolean; pending: boolean; onRetry: () => void }
  modelOptions: readonly MultiSelectFilterOption[]
  keyOptions: readonly MultiSelectFilterOption[]
  hostOptions: readonly MultiSelectFilterOption[]
  counts: RequestFilterCounts | undefined
  attribution: AttributionSettings | undefined
  updateSearch: (patch: Partial<RequestsSearch>) => void
  hasFilters: boolean
  onClearFilters: () => void
}

export function RequestsFilterSidebar({
  searchDraft,
  onSearchDraftChange,
  filters,
  showMcpRelays,
  filterOptionsStatus,
  modelOptions,
  keyOptions,
  hostOptions,
  counts,
  attribution,
  updateSearch,
  hasFilters,
  onClearFilters,
}: Props) {
  return (
    <LogFilterSidebar
      label="Search requests"
      placeholder="endpoint, model, status"
      searchDraft={searchDraft}
      onSearchDraftChange={onSearchDraftChange}
      onClearSearch={() => {
        onSearchDraftChange('')
        updateSearch({ q: undefined })
      }}
      hasFilters={hasFilters}
      onClearFilters={onClearFilters}
    >
      {filterOptionsStatus.failed ? (
        <div
          role="status"
          className="mb-4 rounded border border-border-strong bg-surface-2 p-2.5 text-xs text-fg-muted"
        >
          <p className="m-0 mb-2">
            {filterOptionsStatus.cached
              ? 'Could not refresh filter choices. Showing previous choices.'
              : 'Could not load model, key, and host choices.'}
          </p>
          <button
            type="button"
            className="btn btn-xs"
            disabled={filterOptionsStatus.pending}
            onClick={filterOptionsStatus.onRetry}
          >
            Retry choices
          </button>
        </div>
      ) : null}
      <LogFilterField label="Status">
        <Select
          aria-label="Status"
          value={filters.statusFilter}
          onValueChange={(v) => updateSearch({ status: v as StatusFilter })}
          options={STATUS_OPTIONS}
        />
      </LogFilterField>

      <LogFilterField label="Model">
        <MultiSelectFilter
          aria-label="Model"
          noun="models"
          value={filters.modelFilter}
          onChange={(v) => updateSearch(setFilterSearchPatch('model', v))}
          options={modelOptions}
          counts={counts?.models}
        />
      </LogFilterField>

      <LogFilterField label="Key">
        <MultiSelectFilter
          aria-label="Key"
          noun="keys"
          value={filters.keyFilter}
          onChange={(v) => updateSearch(setFilterSearchPatch('key', v))}
          options={keyOptions}
          counts={counts?.keys}
        />
      </LogFilterField>

      <LogFilterField label="Routing">
        <MultiSelectFilter
          aria-label="Routing"
          noun="routing"
          allLabel="All requests"
          value={filters.routingFilter}
          onChange={(v) => updateSearch(setFilterSearchPatch('routing', v))}
          options={ROUTING_OPTIONS}
          counts={counts?.routing}
        />
      </LogFilterField>

      <label className="mb-4 flex cursor-pointer items-center gap-2 rounded border border-border bg-surface-2 px-2.5 py-2 text-fg-dim transition-colors hover:border-border-strong hover:text-fg">
        <Checkbox
          checked={showMcpRelays}
          onChange={(e) => updateSearch({ mcp: e.target.checked ? true : undefined })}
        />
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2 text-fg">
          <span className="truncate">Show MCP reqs</span>
        </span>
      </label>

      <LogFilterField label="Host">
        <MultiSelectFilter
          aria-label="Host"
          noun="hosts"
          value={filters.hostFilter}
          onChange={(v) => updateSearch(setFilterSearchPatch('host', v))}
          options={hostOptions}
          counts={counts?.hosts}
        />
      </LogFilterField>

      <RequestsAttributionFilterInput
        label="Client"
        header={attribution?.clientNameHeader ?? 'x-client-name'}
        value={filters.clientFilter}
        placeholder="claude-code"
        onChange={(client) => updateSearch({ client })}
      />
      <RequestsAttributionFilterInput
        label="End user"
        header={attribution?.endUserIdHeader ?? 'x-end-user-id'}
        value={filters.endUserFilter}
        placeholder="alice"
        onChange={(endUser) => updateSearch({ endUser })}
      />
      <RequestsAttributionFilterInput
        label="Session"
        header={attribution?.sessionIdHeader ?? 'x-session-id'}
        value={filters.sessionFilter}
        placeholder="sess_123"
        onChange={(session) => updateSearch({ session })}
      />
    </LogFilterSidebar>
  )
}

const STATUS_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All status' },
  { value: 'ok', label: 'Success' },
  { value: 'err', label: 'Errors' },
]

const ROUTING_OPTIONS: readonly MultiSelectFilterOption[] = [
  { value: 'routed', label: 'Routed' },
  { value: 'unrouted', label: 'Unrouted' },
]
