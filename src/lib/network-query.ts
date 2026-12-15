import { ALL_SET_FILTER, type SetFilter } from './request-filters'
import type { RequestInterval, RequestTimeFilter } from './schemas/request-search'

export const NETWORK_PAGE_SIZE = 100

/** Filters shared by the Network list, summary, and drawer related-rows queries. */
export type NetworkQuery = RequestTimeFilter & {
  ranges?: readonly RequestInterval[]
  host?: string
  hostExact?: boolean
  hostFilter: SetFilter
  client?: string
  keyFilter: SetFilter
  outcomeFilter: SetFilter
  portFilter: SetFilter
}

export const EMPTY_NETWORK_QUERY: NetworkQuery = {
  timeframe: '1h',
  hostFilter: ALL_SET_FILTER,
  keyFilter: ALL_SET_FILTER,
  outcomeFilter: ALL_SET_FILTER,
  portFilter: ALL_SET_FILTER,
}
