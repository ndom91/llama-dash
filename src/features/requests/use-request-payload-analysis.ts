import { useMemo } from 'react'
import type { RequestPayloads } from '../../lib/schemas/request'
import {
  analyzeResponse,
  analyzeJsonTiming,
  analyzeTiming,
  parseHeaderMap,
  parseRequestPayload,
  parseSseStream,
} from './requestDetailUtils'

export function useRequestPayloadAnalysis(
  payloads: RequestPayloads | undefined,
  streamed: boolean,
  streamCloseMs: number | null,
  persistedPrefillMs: number | null = null,
  persistedDecodeMs: number | null = null,
  endpoint = '',
) {
  const reqHeaders = useMemo(() => parseHeaderMap(payloads?.requestHeaders ?? null), [payloads?.requestHeaders])
  const resHeaders = useMemo(() => parseHeaderMap(payloads?.responseHeaders ?? null), [payloads?.responseHeaders])
  const requestPayload = useMemo(
    () => parseRequestPayload(payloads?.requestBody ?? null, endpoint),
    [payloads?.requestBody, endpoint],
  )
  const responseAnalysis = useMemo(
    () => analyzeResponse(payloads?.responseBody ?? null, streamed),
    [payloads?.responseBody, streamed],
  )
  const parsedSse = useMemo(
    () => (responseAnalysis.isSse ? parseSseStream(responseAnalysis.displayBody) : null),
    [responseAnalysis],
  )
  const timing = useMemo(() => {
    if (persistedPrefillMs != null && persistedDecodeMs != null) {
      return { prefillMs: persistedPrefillMs, decodeMs: persistedDecodeMs, streamCloseMs }
    }
    const fallback = streamed
      ? analyzeTiming(parsedSse, streamCloseMs)
      : analyzeJsonTiming(payloads?.responseBody ?? null, streamCloseMs)
    return {
      ...fallback,
      prefillMs: persistedPrefillMs ?? fallback.prefillMs,
      decodeMs: persistedDecodeMs ?? fallback.decodeMs,
    }
  }, [parsedSse, payloads?.responseBody, persistedPrefillMs, persistedDecodeMs, streamCloseMs, streamed])
  return { reqHeaders, resHeaders, requestPayload, responseAnalysis, parsedSse, timing }
}
