import * as v from 'valibot'
import {
  NetworkOutcomeSchema,
  NetworkSummaryWindowSchema,
  UpdateNetworkProxySettingsBodySchema,
} from '../../../lib/schemas/network.ts'
import { getNetworkSummary, listNetworkConnections } from '../network-connections.ts'
import { getNetworkProxySettings, setNetworkProxySettings } from '../settings.ts'
import { clamp, error, json, parseBody, type Route } from './types.ts'

const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE = 500

function optionalTimestamp(value: string | null): number | null | Response {
  if (value == null || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : error(400, `Invalid timestamp: ${value}`)
}

export const networkRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/network-connections$/,
    handler: async (request) => {
      const params = new URL(request.url).searchParams
      const from = optionalTimestamp(params.get('from'))
      if (from instanceof Response) return from
      const to = optionalTimestamp(params.get('to'))
      if (to instanceof Response) return to
      const rawOutcome = params.get('outcome')
      const outcome = rawOutcome ? v.safeParse(NetworkOutcomeSchema, rawOutcome) : null
      if (outcome && !outcome.success) return error(400, `Invalid outcome: ${rawOutcome}`)
      const limit = Number(params.get('limit') ?? DEFAULT_PAGE_SIZE)
      return json(
        200,
        listNetworkConnections({
          from,
          to,
          keyId: params.get('key') || null,
          host: params.get('host')?.trim() || null,
          outcome: outcome?.output ?? null,
          cursor: params.get('cursor') || null,
          limit: Number.isInteger(limit) ? clamp(limit, 1, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE,
        }),
      )
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/network-connections\/summary$/,
    handler: async (request) => {
      const raw = new URL(request.url).searchParams.get('window') ?? '24h'
      const window = v.safeParse(NetworkSummaryWindowSchema, raw)
      if (!window.success) return error(400, `Invalid window: ${raw}`)
      return json(200, getNetworkSummary(window.output))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/settings\/network-proxy$/,
    handler: async () => json(200, getNetworkProxySettings()),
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
      return json(200, getNetworkProxySettings())
    },
  },
]
