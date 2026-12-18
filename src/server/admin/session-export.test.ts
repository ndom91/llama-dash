import { beforeEach, expect, it, vi } from 'vitest'
import { listRequestSession } from './request-session'
import { exportSession } from './session-export'

vi.mock('./request-session', () => ({ listRequestSession: vi.fn() }))
const read = vi.mocked(listRequestSession)
type Page = NonNullable<Awaited<ReturnType<typeof listRequestSession>>>
function page(id: string, messages: string[], nextCursor: string | null, side = false): Page {
  const request = {
    id,
    endpoint: side ? '/v1/messages/count_tokens' : '/v1/messages',
    statusCode: 200,
    streamed: false,
    payloads: {
      requestBody: JSON.stringify({ messages: messages.map((content) => ({ role: 'user', content })) }),
      responseBody: '{"content":"answer"}',
    },
  } as Page['requests'][number]
  return { sessionId: 'session', requests: [request], nextCursor, olderContext: null }
}

function download(format: string, signal?: AbortSignal) {
  const path = '/api/requests/req_1/session/export'
  return exportSession(new Request(`http://test${path}?format=${format}`, { signal }), path.match(/requests\/(\w+)/)!)
}

beforeEach(() => {
  read.mockReset()
})

it('validates the format and session before sending download headers', async () => {
  expect((await download('bad')).status).toBe(400)
  expect(read).not.toHaveBeenCalled()
  read.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...page('a', [], null), sessionId: null })
  expect((await download('jsonl')).status).toBe(404)
  expect((await download('md')).status).toBe(404)
})

it('streams JSONL on demand and follows cursors even across empty pages', async () => {
  const first = page('a', ['hello'], '1:a')
  const last = page('c', ['world'], null)
  read
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce({ ...first, requests: [], nextCursor: '2:b' })
    .mockResolvedValueOnce(last)
  const response = await download('jsonl')
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(response.headers.get('content-disposition')).toBe('attachment; filename="llama-dash-session-req_1.jsonl"')
  expect(response.headers.get('content-type')).toContain('application/x-ndjson')
  const reader = response.body!.getReader()
  const line = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value))
  expect(await line()).toEqual(first.requests[0])
  expect(read).toHaveBeenCalledTimes(1)
  expect(await line()).toEqual(last.requests[0])
  expect((await reader.read()).done).toBe(true)
  expect(read.mock.calls.map((args) => args[1])).toEqual([undefined, '1:a', '2:b'])
})

it('keeps main conversation context and numbering across Markdown pages and side requests', async () => {
  read
    .mockResolvedValueOnce(page('a', ['hello'], '1:a'))
    .mockResolvedValueOnce(page('b', ['side'], '2:b', true))
    .mockResolvedValueOnce(page('c', ['hello', 'world'], null))
  const response = await download('md')
  expect(response.headers.get('content-type')).toContain('text/markdown')
  const text = await response.text()
  expect(text.match(/hello/g)).toHaveLength(1)
  expect(text).toContain('## Request 3 · c')
  expect(text).toContain('world')
  expect(text).toContain('side')
})

it('aborts page reads when the download is cancelled or the request disconnects', async () => {
  read.mockResolvedValue(page('a', ['hello'], '1:a'))
  const reader = (await download('jsonl')).body!.getReader()
  await reader.read()
  await reader.cancel()
  expect(read.mock.calls[0][4]?.aborted).toBe(true)
  const controller = new AbortController()
  const response = await download('md', controller.signal)
  controller.abort()
  await expect(response.text()).rejects.toMatchObject({ name: 'AbortError' })
  expect(read).toHaveBeenCalledTimes(2)
})

it('flags missing and truncated captures on later pages without adding synthetic JSONL rows', async () => {
  const partial = page('b', [], null)
  partial.requests[0].payloads = { requestBody: null, responseBody: 'partial\r\n...[truncated 123 bytes]' }
  for (const format of ['jsonl', 'md']) {
    read.mockResolvedValueOnce(page('a', ['hello'], '1:a')).mockResolvedValueOnce(partial)
    const text = await (await download(format)).text()
    if (format === 'jsonl') {
      const rows = text
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      expect(rows).toHaveLength(2)
      expect(rows[0]).not.toHaveProperty('captureWarnings')
      expect(rows[1]).toMatchObject({
        id: 'b',
        captureWarnings: { requestBody: 'unavailable', responseBody: 'truncated' },
        payloads: partial.requests[0].payloads,
      })
    } else {
      expect(text).toContain('> Input unavailable.')
      expect(text).toContain('> Response truncated.')
    }
  }
})
