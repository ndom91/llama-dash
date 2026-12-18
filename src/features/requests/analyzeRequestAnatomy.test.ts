import { expect, it } from 'vitest'
import { parseRequestPayload } from './requestDetailUtils'

it('accounts for the captured UTF-8 bytes once, including escapes, nested fields and JSON framing', () => {
  const tools = String.raw`[  {"name":"\u00e9","description":"[},\":]"} ]`
  const system = '{"role": "system", "content":"世界"}'
  const developer = '{"role":"developer","content":"rules"}'
  const user = '{"role":"user","content":[{"type":"text","text":"hi"}]}'
  const body = ` { "nested":{"tools":[]}, "to\\u006fls":${tools}, "messages": [ ${system}, ${user}, ${developer} ], "stream":true }\n`
  const summary = parseRequestPayload(body)
  expect(summary.messagesCount).toBe(3)
  const promptBytes = Buffer.byteLength(tools + system + developer + user)
  expect(summary.anatomy).toEqual({
    totalBytes: Buffer.byteLength(body),
    promptBytes,
    rows: [
      { part: 'tools', count: 1, bytes: Buffer.byteLength(tools) },
      { part: 'system', count: 2, bytes: Buffer.byteLength(system + developer) },
      { part: 'messages', count: 1, bytes: Buffer.byteLength(user) },
      { part: 'params', count: null, bytes: Buffer.byteLength(body) - promptBytes },
    ],
  })
})

it('counts Anthropic system strings and blocks separately from conversation turns', () => {
  for (const system of ['rules', [{ text: 'one' }, { text: 'two' }]]) {
    const body = JSON.stringify({ system, messages: [{ role: 'user' }, { role: 'assistant' }], tools: [] })
    expect(parseRequestPayload(body).anatomy?.rows).toMatchObject([
      { part: 'system', count: typeof system === 'string' ? 1 : 2, bytes: JSON.stringify(system).length },
      { part: 'messages', count: 2 },
      { part: 'params', count: null },
    ])
  }
})

it('handles Responses instructions and string or list inputs without counting embeddings as chat', () => {
  for (const input of ['hello', [{ role: 'user', content: 'hello' }]]) {
    const body = JSON.stringify({ instructions: 'rules', input })
    expect(parseRequestPayload(body, '/v1/responses').anatomy?.rows).toMatchObject([
      { part: 'system', count: 1 },
      { part: 'messages', count: 1 },
      { part: 'params' },
    ])
    expect(parseRequestPayload(body, '/v1/embeddings').anatomy).toBeNull()
  }
})

it('omits anatomy for missing, incomplete and unrelated captures', () => {
  for (const body of [
    null,
    '',
    '{',
    '{"messages":[{}]}\n...[truncated 23 bytes]',
    '{"events":{"start":1}}',
    '{"messages":[]}',
  ]) {
    expect(parseRequestPayload(body).anatomy).toBeNull()
  }
})
