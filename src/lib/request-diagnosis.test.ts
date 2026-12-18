import { expect, it } from 'vitest'
import { diagnoseRequest } from './request-diagnosis'

it('requires a valid upstream overrun and measures tool share in UTF-8 bytes', () => {
  const data = { statusCode: 400, durationMs: 500 }
  const error = { type: 'exceed_context_size_error', n_ctx: 100, n_prompt_tokens: 201 }
  const responseBody = JSON.stringify({ error })
  const requestBody = JSON.stringify({ content: 'a'.repeat(100), tools: [{ description: '界'.repeat(45) }] })
  expect(diagnoseRequest({ ...data, responseBody, requestBody })).toMatchObject({ tools: { count: 1 } })
  expect(diagnoseRequest({ ...data, responseBody, requestBody: requestBody.slice(0, -2) })).toMatchObject({
    tools: undefined,
  })
  for (const invalid of ['{', '{}', JSON.stringify({ ...error, n_ctx: 0 }), JSON.stringify({ ...error, n_ctx: 202 })]) {
    expect(diagnoseRequest({ ...data, responseBody: invalid })).toBeUndefined()
  }
})
it('only diagnoses a cold start above half of a successful request', () => {
  const load = { model: 'test', start: 100, ready: 600 }
  expect(diagnoseRequest({ statusCode: 200, durationMs: 1000, load })).toBeUndefined()
  expect(diagnoseRequest({ statusCode: 504, durationMs: 900, load })).toBeUndefined()
  expect(diagnoseRequest({ statusCode: 200, durationMs: 999, load })).toMatchObject({ kind: 'cold_start', waitMs: 500 })
})

it('counts the original array bytes, including whitespace, and ignores nested tools', () => {
  const responseBody = JSON.stringify({ error: { type: 'exceed_context_size_error', n_ctx: 64, n_prompt_tokens: 90 } })
  const source = `[${' '.repeat(130)}{"description":"[]"}]`
  const requestBody = `{"nested":{"tools":[]},"tools":${source}}`
  expect(diagnoseRequest({ statusCode: 400, durationMs: 3, requestBody, responseBody })).toMatchObject({
    tools: { count: 1, percent: Math.round((100 * source.length) / requestBody.length) },
  })
})
