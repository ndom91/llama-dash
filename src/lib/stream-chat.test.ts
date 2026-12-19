import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_SAMPLING } from './playground-storage'
import { streamChatCompletion } from './stream-chat'

afterEach(() => vi.unstubAllGlobals())

it.each([
  { levels: undefined, expected: 'off' },
  { levels: [], expected: 'off' },
  { levels: ['none', 'high'], expected: 'none' },
  { levels: ['low', 'off'], expected: 'off' },
  { levels: ['low', 'medium', 'high', 'xhigh'], expected: 'low' },
  { levels: ['minimal', 'low', 'high'], expected: 'minimal' },
])('requests Off or the lowest advertised effort for $levels', async ({ levels, expected }) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(''))
  vi.stubGlobal('fetch', fetch)
  await streamChatCompletion({
    model: 'm',
    messages: [],
    sampling: { ...DEFAULT_SAMPLING, reasoningMode: 'off' },
    reasoningEffortLevels: levels,
  }).next()
  const body = JSON.parse(String(fetch.mock.calls[0][1]?.body))
  expect(body.chat_template_kwargs).toEqual({ enable_thinking: false })
  expect(body.reasoning_effort).toBe(expected)
})

it.each([
  { mode: 'default', effort: null, thinking: undefined },
  { mode: 'on', effort: null, thinking: true },
  { mode: 'on', effort: 'high', thinking: true },
  { mode: 'default', effort: 'none', thinking: undefined },
] as const)('preserves $mode with effort $effort', async ({ mode, effort, thinking }) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(''))
  vi.stubGlobal('fetch', fetch)
  await streamChatCompletion({
    model: 'm',
    messages: [],
    sampling: { ...DEFAULT_SAMPLING, reasoningMode: mode, reasoningEffort: effort },
    reasoningEffortLevels: ['low', 'high'],
  }).next()
  const body = JSON.parse(String(fetch.mock.calls[0][1]?.body))
  expect(body.chat_template_kwargs).toEqual(thinking === undefined ? undefined : { enable_thinking: thinking })
  expect(body.reasoning_effort).toBe(effort ?? undefined)
})

it.each([true, false])('reports timing counters and text in Playground with stream=%s', async (stream) => {
  const timings = { prompt_n: 25, cache_n: 75, draft_n: 5, draft_n_accepted: 4 }
  const message = { content: 'hi' }
  const response = stream
    ? new Response(
        `data: ${JSON.stringify({ choices: [{ delta: message }] })}\n\ndata: ${JSON.stringify({ timings })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } },
      )
    : Response.json({ choices: [{ message }], timings })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
  const onEvent = vi.fn()
  let text = ''
  for await (const chunk of streamChatCompletion({
    model: 'm',
    messages: [],
    sampling: { ...DEFAULT_SAMPLING, stream },
    onEvent,
  })) {
    text += chunk.content
  }
  expect(text).toBe('hi')
  expect(onEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'timings',
      timings: {
        freshPromptTokens: 25,
        reusedPromptTokens: 75,
        draftTokens: 5,
        acceptedDraftTokens: 4,
      },
    }),
  )
  expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'done' }))
  if (!stream) expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'content-start' }))
})
