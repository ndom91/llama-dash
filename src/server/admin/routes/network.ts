import * as v from 'valibot'
import { requestTimeBounds } from '../../../lib/request-timeframe.ts'
import {
  NETWORK_OUTCOMES,
  type NetworkProxySettingsResponse,
  UpdateNetworkProxySettingsBodySchema,
} from '../../../lib/schemas/network.ts'
import { RequestIntervalsSchema, RequestTimeFilterSchema } from '../../../lib/schemas/request-search.ts'
import { getNetworkConnection, type NetworkConnectionFilters } from '../network-connections.ts'
import { runAnalytics } from '../analytics.ts'
import { openTunnelCount } from '../../network-proxy/connect.ts'
import { parseSetFilter } from '../request-search.ts'
import { getNetworkProxySettings, setNetworkProxySettings } from '../settings.ts'
import { clamp, error, json, parseBody, type Route } from './types.ts'

const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE = 500
const MAX_TEXT_FILTER = 255

/** Same time params as /api/requests (`timeframe`, `from`, `to`, `ranges`) plus the network filters. */
export function parseNetworkFilters(params: URLSearchParams, now = Date.now()): NetworkConnectionFilters | Response {
  const time = v.safeParse(RequestTimeFilterSchema, {
    timeframe: params.get('timeframe') ?? undefined,
    from: params.has('from') ? Number(params.get('from')) : undefined,
    to: params.has('to') ? Number(params.get('to')) : undefined,
  })
  if (!time.success) return error(400, 'Invalid time range')
  const ranges = v.safeParse(v.pipe(v.string(), v.parseJson(), RequestIntervalsSchema), params.get('ranges') ?? '[]')
  if (!ranges.success) return error(400, 'Invalid time intervals')

  const keys = parseSetFilter(params, 'key')
  const outcomes = parseSetFilter(params, 'outcome')
  const ports = parseSetFilter(params, 'port')
  const hosts = parseSetFilter(params, 'targetHost')
  if (!keys || !outcomes || !ports || !hosts) return error(400, 'Invalid network filter')
  if (outcomes.values.some((value) => !(NETWORK_OUTCOMES as readonly string[]).includes(value))) {
    return error(400, 'Invalid outcome filter')
  }
  if (ports.values.some((value) => !/^\d{1,5}$/.test(value))) return error(400, 'Invalid port filter')

  const host = params.get('host')?.trim() || null
  const client = params.get('client')?.trim() || null
  if ((host?.length ?? 0) > MAX_TEXT_FILTER || (client?.length ?? 0) > MAX_TEXT_FILTER) {
    return error(400, 'Invalid network filter')
  }

  const bounds = requestTimeBounds(time.output, now)
  return {
    ...bounds,
    ranges: ranges.output,
    host,
    hostExact: params.get('hostExact') === 'true',
    client,
    keys,
    outcomes,
    ports,
    hosts,
  }
}

export const networkRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/network-connections$/,
    handler: async (request) => {
      const params = new URL(request.url).searchParams
      const filters = parseNetworkFilters(params)
      if (filters instanceof Response) return filters
      const cursor = params.get('cursor') || null
      if (cursor && !/^net_[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(cursor)) return error(400, 'Invalid cursor')
      const limit = Number(params.get('limit') ?? DEFAULT_PAGE_SIZE)
      return json(
        200,
        await runAnalytics(
          'listNetworkConnections',
          [
            {
              ...filters,
              cursor,
              includeTotal: params.get('includeTotal') !== 'false',
              limit: Number.isInteger(limit) ? clamp(limit, 1, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE,
            },
          ],
          request.signal,
        ),
      )
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/network-connections\/summary$/,
    handler: async (request) => {
      const filters = parseNetworkFilters(new URL(request.url).searchParams)
      if (filters instanceof Response) return filters
      return json(200, {
        ...(await runAnalytics('getNetworkSummary', [filters], request.signal)),
        openTunnels: openTunnelCount(),
      })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/network-connections\/(net_[0-9A-Z]{26})$/,
    handler: async (_request, match) => {
      const row = getNetworkConnection(match[1])
      return row ? json(200, row) : error(404, 'Network connection not found')
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/settings\/network-proxy$/,
    handler: async () => json(200, networkProxySettingsResponse()),
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/settings\/network-proxy$/,
    handler: async (request) => {
      const result = await parseBody(
        request,
        UpdateNetworkProxySettingsBodySchema,
        'Invalid network proxy settings body',
      )
      if (!result.ok) return result.response
      setNetworkProxySettings(result.value)
      return json(200, networkProxySettingsResponse())
    },
  },
]

function networkProxySettingsResponse(): NetworkProxySettingsResponse {
  return { ...getNetworkProxySettings(), listenPort: globalThis.__llamaDashListenPort ?? null }
}
