import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { NETWORK_PAGE_SIZE, type NetworkQuery } from './network-query'
import { qk } from './query-keys'
import { setFilterIncludes, setFilterMatches } from './request-filters'
import { requestMatchesIntervals, requestMatchesTimeframe } from './request-timeframe'
import { NETWORK_NO_KEY, type NetworkConnection, type NetworkConnectionsPage } from './schemas/network'

function matches(row: NetworkConnection, filters: NetworkQuery, now: number) {
  const host = filters.host?.trim().toLowerCase()
  const target = row.targetHost.toLowerCase()
  const client = filters.client?.trim()
  return (
    (!host || (filters.hostExact ? target === host : target.includes(host))) &&
    setFilterIncludes(filters.hostFilter, row.targetHost) &&
    (!client || row.clientHost === client) &&
    setFilterIncludes(filters.keyFilter, row.keyId ?? NETWORK_NO_KEY) &&
    setFilterIncludes(filters.outcomeFilter, row.outcome) &&
    setFilterMatches(filters.portFilter, (port) => Number(port) === row.targetPort) &&
    requestMatchesTimeframe(row.startedAt, filters, now) &&
    requestMatchesIntervals(Date.parse(row.startedAt), filters.ranges)
  )
}

// Tunnels close out of order. Merge one burst into the loaded window and rebuild
// its cursors, including the boundary where a displaced row becomes the next page.
export function updateNetworkLists(client: QueryClient, batch: NetworkConnection[]) {
  void client.invalidateQueries({ queryKey: qk.networkList, type: 'inactive', refetchType: 'none' })
  for (const query of client.getQueryCache().findAll({ queryKey: qk.networkList, type: 'active' })) {
    const filters = query.queryKey[2] as NetworkQuery
    const apply = () =>
      client.setQueryData<InfiniteData<NetworkConnectionsPage>>(query.queryKey, (old) => {
        if (!old?.pages.length || query.state.status === 'error' || !query.isActive()) return
        const now = Date.now()
        const incoming = batch.filter((row) => matches(row, filters, now))
        if (!incoming.length) return
        const rows = new Map(old.pages.flatMap((page) => page.items).map((row) => [row.id, row]))
        for (const row of incoming) if (!rows.has(row.id)) rows.set(row.id, row)
        const ordered = [...rows.values()]
          .filter((row) => requestMatchesTimeframe(row.startedAt, filters, now))
          .sort((a, b) => (a.id > b.id ? -1 : a.id < b.id ? 1 : 0))
        const pages = old.pages.slice(0, Math.max(1, Math.ceil(ordered.length / NETWORK_PAGE_SIZE))).map((_, index) => {
          const offset = index * NETWORK_PAGE_SIZE
          const items = ordered.slice(offset, offset + NETWORK_PAGE_SIZE)
          const more = ordered.length > offset + NETWORK_PAGE_SIZE || old.pages.at(-1)?.nextCursor
          return { items, nextCursor: more ? (items.at(-1)?.id ?? null) : null }
        })
        return { pages, pageParams: pages.map((_, index) => (index ? pages[index - 1].nextCursor : undefined)) }
      })
    // An in-flight page fetch would overwrite a synchronous cache edit.
    if (query.state.fetchStatus === 'fetching' && query.promise) void query.promise.then(apply, apply)
    else apply()
  }
}
