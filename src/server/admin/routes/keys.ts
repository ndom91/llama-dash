import { CreateApiKeyBodySchema, UpdateApiKeyBodySchema } from '../../../lib/schemas/api-key.ts'
import {
  createApiKey,
  deleteApiKey,
  getApiKeyById,
  getSystemKeyRaw,
  listApiKeys,
  revokeApiKey,
  rotateApiKey,
  updateApiKey,
} from '../api-keys.ts'
import { publishAdminEvent } from '../events.ts'
import { getKeyModelBreakdown, getKeyRequests, getKeyStats } from '../key-detail.ts'
import { error, json, parseBody, type Route, readJsonBody } from './types.ts'

export const keyRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/keys$/,
    handler: async () => json(200, { keys: listApiKeys() }),
  },
  {
    method: 'POST',
    pattern: /^\/api\/keys$/,
    handler: async (request) => {
      const result = await parseBody(request, CreateApiKeyBodySchema, 'Body must have "name" (non-empty string)')
      if (!result.ok) return result.response
      const expiresAt = result.value.expiresAt ? new Date(result.value.expiresAt) : null
      return json(201, createApiKey({ ...result.value, expiresAt }))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/keys\/([a-zA-Z0-9_]+)$/,
    handler: async (_request, match) => {
      const id = match[1]
      const key = getApiKeyById(id)
      if (!key) return error(404, `Key ${id} not found`)
      return json(200, {
        key,
        stats: getKeyStats(id),
        requests: getKeyRequests(id, 20),
        modelBreakdown: getKeyModelBreakdown(id),
      })
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/keys\/([a-zA-Z0-9_]+)$/,
    handler: async (request, match) => {
      const result = await parseBody(
        request,
        UpdateApiKeyBodySchema,
        'Body must have "name" (string) and/or "allowedModels" (string[])',
      )
      if (!result.ok) return result.response
      const body = result.value
      if (
        !body.name &&
        !body.modelAccessMode &&
        !body.allowedModels &&
        !body.allowedMcpRelays &&
        body.systemPrompt === undefined
      ) {
        return error(400, 'At least one field to update is required')
      }
      const ok = updateApiKey(match[1], {
        name: body.name?.trim(),
        modelAccessMode: body.modelAccessMode,
        allowedModels: body.allowedModels,
        allowedMcpRelays: body.allowedMcpRelays,
        systemPrompt: body.systemPrompt,
      })
      if (!ok) return error(404, `Key ${match[1]} not found`)
      if (body.name !== undefined) publishAdminEvent('key.names.changed')
      return json(200, { ok: true })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/keys\/([a-zA-Z0-9_]+)\/rotate$/,
    handler: async (_request, match) => {
      const result = rotateApiKey(match[1])
      if (!result) return error(404, `Key ${match[1]} not found or already revoked`)
      return json(200, result)
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/keys\/([a-zA-Z0-9_]+)\/revoke$/,
    handler: async (_request, match) => {
      const ok = revokeApiKey(match[1])
      if (!ok) return error(404, `Key ${match[1]} not found or already revoked`)
      return json(200, { ok: true })
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/keys\/([a-zA-Z0-9_]+)$/,
    handler: async (_request, match) => {
      const ok = deleteApiKey(match[1])
      if (!ok) return error(404, `Key ${match[1]} not found`)
      publishAdminEvent('key.names.changed')
      return json(200, { ok: true })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/playground-key$/,
    handler: async () => {
      const raw = getSystemKeyRaw()
      if (!raw) return error(500, 'System key not available')
      return Response.json({ key: raw }, { headers: { 'cache-control': 'no-store' } })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/playground\/count-tokens$/,
    handler: async (request) => {
      const parsed = await readJsonBody(request)
      if (!parsed.ok) return error(400, 'Invalid JSON body')
      const text =
        typeof parsed.value === 'object' && parsed.value !== null ? (parsed.value as { text?: unknown }).text : null
      if (typeof text !== 'string') return error(400, 'Body must have "text" (string)')
      const { countTokens } = await import('gpt-tokenizer')
      return json(200, { tokens: countTokens(text) })
    },
  },
]
