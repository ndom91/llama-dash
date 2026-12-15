import { EMPTY_NETWORK_QUERY, type NetworkQuery } from '../../lib/network-query'
import { NETWORK_NO_KEY, type NetworkConnection } from '../../lib/schemas/network'
import type { NetworkSearch } from './networkSearch'

export type RelatedSpec = {
  label: string
  /** What each related row shows after the time and dot. */
  show: 'key' | 'host'
  query: NetworkQuery
  /** Applied to the page URL by "all N →"; replaces the current filters. */
  search: Partial<NetworkSearch>
}

/** Same host for normal tunnels, same key's denials for denied rows, same client for rejected keys. */
export function relatedSpec(row: NetworkConnection): RelatedSpec {
  if (row.outcome === 'auth_failed' && row.clientHost) {
    return {
      label: 'Same client · last 1h',
      show: 'host',
      query: { ...EMPTY_NETWORK_QUERY, client: row.clientHost },
      search: { client: row.clientHost },
    }
  }
  if (row.outcome === 'denied') {
    const key = row.keyId ?? NETWORK_NO_KEY
    return {
      label: 'Same key · denied · last 1h',
      show: 'host',
      query: {
        ...EMPTY_NETWORK_QUERY,
        keyFilter: { mode: 'include', values: [key] },
        outcomeFilter: { mode: 'include', values: ['denied'] },
      },
      search: { key: [key], outcome: ['denied'] },
    }
  }
  return {
    label: 'Same host · last 1h',
    show: 'key',
    query: { ...EMPTY_NETWORK_QUERY, host: row.targetHost },
    search: { host: row.targetHost },
  }
}
