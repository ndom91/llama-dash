import { eq, inArray } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { readBodies } from '../payload-codec.ts'
import { getRecentBodies, pairBytes } from '../proxy/recent-bodies.ts'
import { runAnalytics } from './analytics.ts'
import { getApiKeyNameMap } from './api-keys.ts'
import { requestSummaryColumns } from './request-summary-columns.ts'
import { bodyColumns, toRequestRow } from './requests.ts'

const SESSION_PAGE_BYTES = 4 * 1024 * 1024

export async function listRequestSession(
  id: string,
  cursor?: string,
  order: 'asc' | 'desc' = 'asc',
  limit = 20,
  signal?: AbortSignal,
) {
  const match = await runAnalytics('sessionEntries', [id, cursor, order, limit], signal)
  if (!match) return null
  const { sessionId, entries } = match
  // Size the page before reading blobs. Older compressed bodies without an
  // original size get a page to themselves. Always allow one row to advance.
  const fetchedIds: string[] = []
  let remaining = SESSION_PAGE_BYTES
  for (const entry of entries) {
    if (fetchedIds.length === limit && order === 'asc') break
    const recent = getRecentBodies(entry.id)
    const bytes = entry.unknownSize ? SESSION_PAGE_BYTES + 1 : (entry.bytes ?? 0) + (recent ? pairBytes(recent) : 0)
    if (fetchedIds.length && bytes > remaining) break
    fetchedIds.push(entry.id)
    remaining -= bytes
  }
  const page = fetchedIds.slice(0, limit)
  const contextId = fetchedIds[limit]
  const last = entries[page.length - 1]
  const rows =
    fetchedIds.length === 0
      ? []
      : db
          .select({
            ...requestSummaryColumns,
            keyId: schema.requests.keyId,
            ...bodyColumns,
            requestHeaders: schema.requestPayloads.requestHeaders,
          })
          .from(schema.requests)
          .leftJoin(schema.requestPayloads, eq(schema.requestPayloads.requestId, schema.requests.id))
          .where(inArray(schema.requests.id, fetchedIds))
          .all()
  const rowMap = new Map(rows.map((row) => [row.id, row]))
  const bodies = new Map<string, Awaited<ReturnType<typeof readBodies>>>()
  for (const row of rows) {
    signal?.throwIfAborted()
    bodies.set(row.id, await readBodies(row, getRecentBodies(row.id)))
  }
  signal?.throwIfAborted()
  const keyMap = getApiKeyNameMap()
  return {
    sessionId,
    // Retention can run between the worker snapshot and payload lookup.
    requests: page
      .filter((id) => rowMap.has(id))
      .map((id) => {
        const row = rowMap.get(id)!
        let clientUserAgent: string | null = null
        if (row.requestHeaders) {
          try {
            const headers = JSON.parse(row.requestHeaders) as Record<string, unknown>
            if (typeof headers['user-agent'] === 'string') clientUserAgent = headers['user-agent'].slice(0, 256)
          } catch {}
        }
        return {
          ...toRequestRow(row, row.keyId ? (keyMap.get(row.keyId) ?? null) : null),
          clientUserAgent,
          payloads: bodies.get(row.id)!,
        }
      }),
    nextCursor: entries.length > page.length ? `${last.startedAt}:${last.id}` : null,
    olderContext:
      contextId && rowMap.has(contextId)
        ? (() => {
            const row = rowMap.get(contextId)!
            return {
              id: row.id,
              statusCode: row.statusCode,
              model: row.model,
              streamed: row.streamed,
              promptTokens: row.promptTokens,
              endpoint: row.endpoint,
              cacheReadTokens: row.cacheReadTokens,
              cacheCreationTokens: row.cacheCreationTokens,
              payloads: bodies.get(row.id)!,
            }
          })()
        : null,
  }
}
