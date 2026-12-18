// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as utils from './requestDetailUtils'
import { useRequestPayloadAnalysis } from './use-request-payload-analysis'

afterEach(cleanup)

it('shows persisted phase durations before payloads load, including zero', () => {
  const { result } = renderHook(() => useRequestPayloadAnalysis(undefined, false, null, 0, 1847.728))
  expect(result.current.timing).toEqual({ prefillMs: 0, decodeMs: 1847.728, streamCloseMs: null })
})

it('uses captured legacy JSON and SSE when no persisted values are available', () => {
  const body = {
    requestHeaders: null,
    requestBody: null,
    responseHeaders: null,
    responseBody: '{"timings":{"prompt_ms":12.5,"predicted_ms":40}}',
  }
  const json = renderHook(() => useRequestPayloadAnalysis(body, false, null))
  expect(json.result.current.timing).toEqual({ prefillMs: 12.5, decodeMs: 40, streamCloseMs: null })
  const stream = renderHook(() =>
    useRequestPayloadAnalysis({ ...body, responseBody: `data: ${body.responseBody}\n\n` }, true, 3),
  )
  expect(stream.result.current.timing).toEqual({ prefillMs: 12.5, decodeMs: 40, streamCloseMs: 3 })
})

it('prefers persisted measurements to possibly truncated captured stream timings', () => {
  const body = {
    requestHeaders: null,
    requestBody: null,
    responseHeaders: null,
    responseBody: 'data: {"timings":{"prompt_ms":5,"predicted_ms":10}}\n\n',
  }
  const { result } = renderHook(() => useRequestPayloadAnalysis(body, true, null, 5, 100))
  expect(result.current.timing.decodeMs).toBe(100)
})

it('skips timing parsing when both persisted values exist and fills only a missing measurement', () => {
  const parse = vi.spyOn(utils, 'analyzeJsonTiming')
  const body = {
    requestHeaders: null,
    requestBody: null,
    responseHeaders: null,
    responseBody: '{"timings":{"prompt_ms":12.5,"predicted_ms":40}}',
  }
  try {
    const { result, rerender } = renderHook(
      ({ decode }: { decode: number | null }) => useRequestPayloadAnalysis(body, false, 3, 0, decode),
      { initialProps: { decode: 0 as number | null } },
    )
    expect(parse).not.toHaveBeenCalled()
    expect(result.current.timing).toEqual({ prefillMs: 0, decodeMs: 0, streamCloseMs: 3 })
    rerender({ decode: null })
    expect(parse).toHaveBeenCalledOnce()
    expect(result.current.timing).toEqual({ prefillMs: 0, decodeMs: 40, streamCloseMs: 3 })
  } finally {
    parse.mockRestore()
  }
})
