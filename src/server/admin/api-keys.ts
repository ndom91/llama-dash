import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, getTableColumns, max, sql } from 'drizzle-orm'
import { ulid } from 'ulidx'
import type { ApiKeyItem, ModelAccessMode } from '../../lib/schemas/api-key.ts'
import { db, schema } from '../db/index.ts'

function selectApiKeys() {
  // The key/time index lets SQLite look up the latest request for each key.
  const latest = db
    .select({ startedAt: max(schema.requests.startedAt) })
    .from(schema.requests)
    .where(eq(schema.requests.keyId, schema.apiKeys.id))
  return db
    .select({
      ...getTableColumns(schema.apiKeys),
      lastUsedAt: sql`${latest}`.mapWith(schema.requests.startedAt),
    })
    .from(schema.apiKeys)
}

export function listApiKeys(): Array<ApiKeyItem> {
  const rows = selectApiKeys().where(eq(schema.apiKeys.system, false)).orderBy(desc(schema.apiKeys.createdAt)).all()

  return rows.map(toApiShape)
}

export function getApiKeyById(id: string): ApiKeyItem | null {
  const row = selectApiKeys()
    .where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.system, false)))
    .get()
  return row ? toApiShape(row) : null
}

export function createApiKey(input: {
  name: string
  modelAccessMode?: ModelAccessMode
  allowedModels?: Array<string>
  allowedMcpRelays?: Array<string>
  rateLimitRpm?: number | null
  rateLimitTpm?: number | null
  monthlyTokenQuota?: number | null
  systemPrompt?: string | null
  expiresAt?: Date | null
}): { key: ApiKeyItem; rawKey: string } {
  const { rawKey, keyHash, keyPrefix } = generateKey('sk-', 8)
  const id = `key_${ulid()}`
  const now = new Date()

  const row = {
    id,
    name: input.name,
    keyHash,
    keyPrefix,
    createdAt: now,
    disabledAt: null,
    expiresAt: input.expiresAt ?? null,
    modelAccessMode: input.modelAccessMode ?? (input.allowedModels?.length ? 'restricted' : 'all'),
    allowedModels: JSON.stringify(input.allowedModels ?? []),
    allowedMcpRelays: JSON.stringify(input.allowedMcpRelays ?? []),
    rateLimitRpm: input.rateLimitRpm ?? null,
    rateLimitTpm: input.rateLimitTpm ?? null,
    monthlyTokenQuota: input.monthlyTokenQuota ?? null,
    defaultModel: null,
    systemPrompt: input.systemPrompt ?? null,
    system: false,
  }

  db.insert(schema.apiKeys).values(row).run()
  invalidateKeyCache()

  return { key: toApiShape({ ...row, lastUsedAt: null }), rawKey }
}

export function rotateApiKey(id: string): { key: ApiKeyItem; rawKey: string } | null {
  const existing = selectApiKeys()
    .where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.system, false)))
    .get()
  if (!existing || existing.disabledAt) return null

  const { rawKey, keyHash, keyPrefix } = generateKey('sk-', 8)
  const result = db.update(schema.apiKeys).set({ keyHash, keyPrefix }).where(eq(schema.apiKeys.id, id)).run()
  if (result.changes === 0) return null

  invalidateKeyCache()
  return { key: toApiShape({ ...existing, keyHash, keyPrefix }), rawKey }
}

export function updateApiKey(
  id: string,
  fields: {
    name?: string
    modelAccessMode?: ModelAccessMode
    allowedModels?: Array<string>
    allowedMcpRelays?: Array<string>
    systemPrompt?: string | null
  },
): boolean {
  const set: Record<string, unknown> = {}
  if (fields.name != null) set.name = fields.name
  if (fields.modelAccessMode != null) set.modelAccessMode = fields.modelAccessMode
  if (fields.allowedModels != null) set.allowedModels = JSON.stringify(fields.allowedModels)
  if (fields.allowedMcpRelays != null) set.allowedMcpRelays = JSON.stringify(fields.allowedMcpRelays)
  if (fields.systemPrompt !== undefined) set.systemPrompt = fields.systemPrompt
  if (Object.keys(set).length === 0) return false
  const result = db.update(schema.apiKeys).set(set).where(eq(schema.apiKeys.id, id)).run()
  invalidateKeyCache()
  return result.changes > 0
}

export function revokeApiKey(id: string): boolean {
  const result = db.update(schema.apiKeys).set({ disabledAt: new Date() }).where(eq(schema.apiKeys.id, id)).run()

  invalidateKeyCache()
  return result.changes > 0
}

export function deleteApiKey(id: string): boolean {
  const result = db.delete(schema.apiKeys).where(eq(schema.apiKeys.id, id)).run()
  invalidateKeyCache()
  return result.changes > 0
}

let _keyHashCache: Map<string, schema.ApiKey | undefined> | null = null

export function findKeyByHash(hash: string): schema.ApiKey | undefined {
  if (_keyHashCache != null) return _keyHashCache.get(hash)
  const rows = db.select().from(schema.apiKeys).all()
  _keyHashCache = new Map(rows.map((row) => [row.keyHash, row]))
  return _keyHashCache.get(hash)
}

let _hasUserKeysCache: boolean | null = null
let _keyNameCache: Map<string, string> | null = null

export function hasAnyUserKeys(): boolean {
  if (_hasUserKeysCache != null) return _hasUserKeysCache
  const row = db
    .select({ id: schema.apiKeys.id })
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.system, false))
    .limit(1)
    .get()
  _hasUserKeysCache = row != null
  return _hasUserKeysCache
}

export function invalidateKeyCache() {
  _hasUserKeysCache = null
  _keyNameCache = null
  _keyHashCache = null
}

export function getApiKeyNameMap(): Map<string, string> {
  if (_keyNameCache) return _keyNameCache
  const rows = db.select({ id: schema.apiKeys.id, name: schema.apiKeys.name }).from(schema.apiKeys).all()
  _keyNameCache = new Map(rows.map((row) => [row.id, row.name]))
  return _keyNameCache
}

export function getApiKeyName(id: string): string | null {
  return getApiKeyNameMap().get(id) ?? null
}

let _systemRawKey: string | null = null

export function ensureSystemKey(): void {
  const existing = db
    .select({ id: schema.apiKeys.id, keyHash: schema.apiKeys.keyHash })
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.system, true))
    .get()

  if (existing) {
    _systemRawKey = null
    return
  }

  const { rawKey, keyHash, keyPrefix } = generateKey('sk-sys-', 10)
  const id = `key_${ulid()}`

  db.insert(schema.apiKeys)
    .values({
      id,
      name: 'Playground (system)',
      keyHash,
      keyPrefix,
      createdAt: new Date(),
      disabledAt: null,
      modelAccessMode: 'all',
      allowedModels: '[]',
      allowedMcpRelays: '[]',
      rateLimitRpm: null,
      rateLimitTpm: null,
      monthlyTokenQuota: null,
      system: true,
    })
    .run()

  invalidateKeyCache()
  _systemRawKey = rawKey
}

export function getSystemKeyRaw(): string | null {
  if (_systemRawKey) return _systemRawKey

  const row = db
    .select({ keyHash: schema.apiKeys.keyHash })
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.system, true))
    .get()

  if (!row) return null

  // Can't reverse hash — if key existed before this boot, we need to regenerate
  const { rawKey, keyHash, keyPrefix } = generateKey('sk-sys-', 10)

  db.update(schema.apiKeys).set({ keyHash, keyPrefix }).where(eq(schema.apiKeys.system, true)).run()

  invalidateKeyCache()
  _systemRawKey = rawKey
  return _systemRawKey
}

function generateKey(prefix: string, visiblePrefixLength: number) {
  const rawKey = `${prefix}${randomBytes(32).toString('hex')}`
  const keyHash = createHash('sha256').update(rawKey).digest('hex')
  return { rawKey, keyHash, keyPrefix: rawKey.slice(0, visiblePrefixLength) }
}

function toApiShape(row: schema.ApiKey & { lastUsedAt: Date | null }): ApiKeyItem {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    disabledAt: row.disabledAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    modelAccessMode: row.modelAccessMode,
    allowedModels: JSON.parse(row.allowedModels),
    allowedMcpRelays: JSON.parse(row.allowedMcpRelays),
    rateLimitRpm: row.rateLimitRpm,
    rateLimitTpm: row.rateLimitTpm,
    monthlyTokenQuota: row.monthlyTokenQuota,
    systemPrompt: row.systemPrompt,
  }
}
