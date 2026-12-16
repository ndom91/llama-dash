import { NETWORK_NO_KEY, type NetworkConnection } from '../../lib/schemas/network'
import { networkQueryFromSearch, type NetworkSearch } from './networkSearch'

export type RelatedBy = 'host' | 'key' | 'client' | 'denials'

export function relatedOptions(row: NetworkConnection): { value: RelatedBy; label: string }[] {
  const options: { value: RelatedBy; label: string }[] = []
  if (row.targetHost) options.push({ value: 'host', label: 'Host' })
  options.push({ value: 'key', label: row.keyId ? 'Key' : 'No key' })
  if (row.clientHost) options.push({ value: 'client', label: 'Client' })
  if (row.outcome === 'denied') options.push({ value: 'denials', label: 'Denials' })
  return options
}

export function defaultRelation(row: NetworkConnection): RelatedBy {
  if (row.outcome === 'denied') return 'denials'
  if (row.outcome === 'auth_failed' && row.clientHost) return 'client'
  return row.targetHost ? 'host' : 'key'
}

/** Related rows and "View all" share a time window and histogram selection, independent of other filters. */
export function relatedSpec(row: NetworkConnection, by: RelatedBy, { timeframe, from, to, ranges }: NetworkSearch) {
  const search: NetworkSearch = { timeframe, from, to, ranges, targetHost_not: [] }
  if (by === 'host') {
    search.host = row.targetHost
    search.hostExact = true
  } else if (by === 'client') {
    search.client = row.clientHost ?? undefined
  } else {
    search.key = [row.keyId ?? NETWORK_NO_KEY]
    if (by === 'denials') search.outcome = ['denied']
  }
  return { search, query: networkQueryFromSearch(search) }
}
