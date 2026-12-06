import {
  type CapturedRequest,
  diffTranscript,
  parseTranscriptInput,
  parseTranscriptResponse,
  sideRequest,
} from './sessionTranscript'

export type SessionExportFormat = 'jsonl' | 'md'

export const sessionExportMime: Record<SessionExportFormat, string> = {
  jsonl: 'application/x-ndjson',
  md: 'text/markdown',
}

export function formatSessionExport(format: SessionExportFormat, requests: CapturedRequest[]): string {
  if (format === 'jsonl') return `${requests.map((request) => JSON.stringify(request)).join('\n')}\n`
  let previous: ReturnType<typeof parseTranscriptInput> | null = null
  let previousResponse: ReturnType<typeof parseTranscriptResponse> = []
  return requests
    .map((request, index) => {
      const input = parseTranscriptInput(request.payloads.requestBody)
      const side = sideRequest(request, input)
      const delta = side ? diffTranscript(null, input) : diffTranscript(previous, input, previousResponse)
      const response = parseTranscriptResponse(request.payloads.responseBody, request.streamed)
      if (!side) {
        previous = input
        previousResponse = response
      }
      const parts = [...delta.parts, ...response]
      return `## Request ${index + 1} · ${request.id}\n\n${delta.replaced == null ? '' : `> Context reset · ${delta.replaced} messages replaced\n\n`}${parts.map((part) => `### ${part.name ?? part.role}\n\n${part.text}`).join('\n\n')}`
    })
    .join('\n\n')
}

/** Requests whose request body was not retained, so the raw export would be incomplete. */
export function countMissingBodies(requests: CapturedRequest[]): number {
  return requests.filter((request) => !request.payloads.requestBody).length
}
