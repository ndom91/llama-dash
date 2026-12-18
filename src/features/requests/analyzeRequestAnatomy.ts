import { jsonChildren } from '../../lib/json-source'

export const anatomyParts = ['tools', 'system', 'messages', 'params'] as const
type Part = (typeof anatomyParts)[number]
type Row = { part: Part; count: number | null; bytes: number }
export type Anatomy = { totalBytes: number; promptBytes: number; rows: Row[] }

const encoder = new TextEncoder()
const bytes = (source: string) => encoder.encode(source).length

export function requestAnatomy(body: string, parsed: Record<string, unknown>, endpoint: string): Anatomy | null {
  const responses = /^\/v1?\/responses(?:[/?]|$)/.test(endpoint)
  const field = responses ? 'input' : 'messages'
  const input = parsed[field]
  if (!Array.isArray(input) && !(responses && typeof input === 'string')) return null

  const fields = new Map(jsonChildren(body))
  const rows: Row[] = []
  if (Array.isArray(parsed.tools) && parsed.tools.length) {
    rows.push({ part: 'tools', count: parsed.tools.length, bytes: bytes(fields.get('tools') ?? '') })
  }

  const system = { part: 'system', count: 0, bytes: 0 } satisfies Row
  const messages = { part: 'messages', count: 0, bytes: 0 } satisfies Row
  for (const key of ['system', 'instructions']) {
    const value = parsed[key]
    const count = Array.isArray(value) ? value.length : typeof value === 'string' && value ? 1 : 0
    if (count) {
      system.count += count
      system.bytes += bytes(fields.get(key) ?? '')
    }
  }

  const source = fields.get(field) ?? ''
  if (typeof input === 'string') {
    messages.count = 1
    messages.bytes = bytes(source)
  } else {
    let index = 0
    for (const [, item] of jsonChildren(source)) {
      const role = input[index++]?.role
      const row = role === 'system' || role === 'developer' ? system : messages
      row.count++
      row.bytes += bytes(item)
    }
  }
  if (system.count) rows.push(system)
  if (messages.count) rows.push(messages)
  if (!rows.length) return null

  // Count every byte once. Outer keys, separators and framing belong to params.
  const totalBytes = bytes(body)
  const promptBytes = rows.reduce((sum, row) => sum + row.bytes, 0)
  rows.push({ part: 'params', count: null, bytes: totalBytes - promptBytes })
  return { totalBytes, promptBytes, rows }
}
