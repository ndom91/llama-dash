import * as v from 'valibot'
import type { NetworkQuery } from '../../lib/network-query'
import { DEFAULT_REQUEST_TIMEFRAME } from '../../lib/request-timeframe'
import {
  RequestIntervalsSchema,
  RequestTimeFilterSchema,
  type RequestInterval,
  type RequestTimeFilter,
} from '../../lib/schemas/request-search'
import { asIncludeList, asStringList, setFilterFromLists } from '../../lib/search-set-filter'

export type NetworkSetFilterDimension = 'key' | 'outcome' | 'port' | 'targetHost'

/** Chatty agent backends hidden until the user picks hosts. An explicit `targetHost_not=[]` shows them. */
const DEFAULT_EXCLUDED_HOSTS: readonly string[] = ['api.anthropic.com', 'chatgpt.com']

/** True when the URL has no host selection, so the default exclusions apply. */
export function usesDefaultHostFilter(search: NetworkSearch): boolean {
  return !search.targetHost && !search.targetHost_not && !search.hostExact
}

export type NetworkSearch = RequestTimeFilter & {
  ranges?: RequestInterval[]
  host?: string
  hostExact?: boolean
  targetHost?: string[]
  targetHost_not?: string[]
  /** Exact client address; set by "filter this client" on rows without a key. */
  client?: string
  key?: string[]
  key_not?: string[]
  outcome?: string[]
  outcome_not?: string[]
  port?: string[]
  port_not?: string[]
  /** Open drawer row. */
  net?: string
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** The router parses `?port=443` as a number, so ports accept numbers as well as strings. */
function asPortList(value: unknown, keepEmpty: boolean): string[] | undefined {
  if (keepEmpty && Array.isArray(value) && value.length === 0) return []
  const list = (Array.isArray(value) ? value : [value])
    .filter((x) => (typeof x === 'number' && Number.isInteger(x)) || (typeof x === 'string' && /^\d{1,5}$/.test(x)))
    .map(String)
  return list.length > 0 ? list : undefined
}

export function validateNetworkSearch(search: Record<string, unknown>): NetworkSearch {
  const time = v.safeParse(RequestTimeFilterSchema, {
    timeframe: search.timeframe,
    from: search.from === undefined ? undefined : Number(search.from),
    to: search.to === undefined ? undefined : Number(search.to),
  })
  const ranges = v.safeParse(RequestIntervalsSchema, search.ranges ?? [])
  const net = asString(search.net)
  return {
    ...(time.success ? time.output : {}),
    timeframe: time.success ? (time.output.timeframe ?? DEFAULT_REQUEST_TIMEFRAME) : DEFAULT_REQUEST_TIMEFRAME,
    ranges: ranges.success && ranges.output.length ? ranges.output : undefined,
    host: asString(search.host),
    hostExact: asString(search.host) && (search.hostExact === true || search.hostExact === 'true') ? true : undefined,
    targetHost: asIncludeList(search.targetHost),
    targetHost_not: asIncludeList(search.targetHost_not),
    client: asString(search.client),
    key: asIncludeList(search.key),
    key_not: asStringList(search.key_not),
    outcome: asIncludeList(search.outcome),
    outcome_not: asStringList(search.outcome_not),
    port: asPortList(search.port, true),
    port_not: asPortList(search.port_not, false),
    net: net && /^net_[0-9A-Z]{26}$/.test(net) ? net : undefined,
  }
}

/** The API filters for the list and summary; the open drawer row doesn't affect them. */
export function networkQueryFromSearch(search: NetworkSearch): NetworkQuery {
  return {
    timeframe: search.timeframe,
    from: search.from,
    to: search.to,
    ranges: search.ranges,
    host: search.host,
    hostExact: search.hostExact,
    client: search.client,
    hostFilter: usesDefaultHostFilter(search)
      ? { mode: 'exclude', values: DEFAULT_EXCLUDED_HOSTS }
      : setFilterFromLists(search.targetHost, search.targetHost_not),
    keyFilter: setFilterFromLists(search.key, search.key_not),
    outcomeFilter: setFilterFromLists(search.outcome, search.outcome_not),
    portFilter: setFilterFromLists(search.port, search.port_not),
  }
}
