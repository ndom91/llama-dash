import { getRequestContext } from '../request-context.ts'
import { runAnalytics } from '../analytics.ts'
import { parseRequestSearch } from '../request-search.ts'
import { getAdjacentIds, getRequestMetadataById, getRequestPayloadsById, getRequestStats } from '../requests.ts'
import { exportSession } from '../session-export.ts'
import { listRequestSession } from '../request-session.ts'
import { clamp, error, json, type Route } from './types.ts'

export const requestRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/requests\/([a-zA-Z0-9_]+)\/context$/,
    handler: async (request, match) => {
      const context = await getRequestContext(match[1], request.signal)
      return context ? json(200, context, { noStore: true }) : error(404, `Request ${match[1]} not found`)
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/([a-zA-Z0-9_]+)\/session\/export$/,
    handler: exportSession,
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/count$/,
    handler: async (request) => {
      const filters = parseRequestSearch(new URL(request.url).searchParams)
      if (filters instanceof Response) return filters
      return json(200, { count: await runAnalytics('countMatchingRequests', [filters], request.signal) })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/filter-options$/,
    handler: async (request) => json(200, await runAnalytics('requestFilterOptions', [], request.signal)),
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/filter-counts$/,
    handler: async (request) => {
      const filters = parseRequestSearch(new URL(request.url).searchParams)
      if (filters instanceof Response) return filters
      return json(200, await runAnalytics('requestFilterCounts', [filters], request.signal))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/([a-zA-Z0-9_]+)\/session$/,
    handler: async (request, match) => {
      const params = new URL(request.url).searchParams
      const order = params.get('order') ?? 'asc'
      if (order !== 'asc' && order !== 'desc') return error(400, 'Invalid session order')
      const cursor = params.get('cursor') ?? undefined
      if (
        cursor &&
        (!/^(?:\d{1,16}:)?[a-zA-Z0-9_]+$/.test(cursor) ||
          (cursor.includes(':') && !Number.isSafeInteger(Number(cursor.split(':', 1)[0]))))
      )
        return error(400, 'Invalid session cursor')
      const limit = params.get('limit')
      if (limit !== null && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 20))
        return error(400, 'Invalid session limit')
      const session = await listRequestSession(
        match[1],
        cursor,
        order,
        limit === null ? 20 : Number(limit),
        request.signal,
      )
      if (!session) return error(404, `Request ${match[1]} not found`)
      return json(200, session, { noStore: true })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/([a-zA-Z0-9_]+)\/metadata$/,
    handler: async (_request, match) => {
      const row = getRequestMetadataById(match[1])
      if (!row) return error(404, `Request ${match[1]} not found`)
      return json(200, { request: row, ...getAdjacentIds(match[1]) })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/([a-zA-Z0-9_]+)\/payloads$/,
    handler: async (_request, match) => {
      const payloads = await getRequestPayloadsById(match[1])
      if (!payloads) return error(404, `Request ${match[1]} not found`)
      return json(200, payloads, { noStore: true })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests$/,
    handler: async (request) => {
      const url = new URL(request.url)
      const limit = clamp(parseInt(url.searchParams.get('limit') ?? '50', 10), 1, 500)
      const filters = parseRequestSearch(url.searchParams)
      if (filters instanceof Response) return filters
      return json(
        200,
        await runAnalytics(
          'requestPage',
          [filters, limit, url.searchParams.get('skipMcpCount') === 'true'],
          request.signal,
        ),
      )
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/stats$/,
    handler: async () => json(200, getRequestStats()),
  },
  {
    method: 'GET',
    pattern: /^\/api\/requests\/histogram$/,
    handler: async (request) => {
      const url = new URL(request.url)
      if (url.searchParams.has('timeframe')) {
        const filters = parseRequestSearch(url.searchParams)
        if (filters instanceof Response) return filters
        return json(200, await runAnalytics('getFilteredRequestHistogram', [filters], request.signal))
      }
      const windowMs = clamp(parseInt(url.searchParams.get('window') ?? '3600000', 10), 60_000, 86_400_000)
      const bucketMs = clamp(parseInt(url.searchParams.get('bucket') ?? '60000', 10), 10_000, 600_000)
      return json(200, { buckets: await runAnalytics('getRequestHistogram', [windowMs, bucketMs], request.signal) })
    },
  },
]
