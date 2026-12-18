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

function captureIssue(body: string | null) {
  if (!body) return 'unavailable'
  if (/\r?\n\.\.\.\[truncated \d+ bytes\]$/.test(body.slice(-64))) return 'truncated'
}

export function sessionCaptureSummary(requests: Pick<CapturedRequest, 'payloads'>[], incomplete: boolean) {
  let missingInputs = 0
  let missingResponses = 0
  let truncatedInputs = 0
  let truncatedResponses = 0
  for (const { payloads } of requests) {
    const input = captureIssue(payloads.requestBody)
    const response = captureIssue(payloads.responseBody)
    if (input === 'unavailable') missingInputs++
    if (input === 'truncated') truncatedInputs++
    if (response === 'unavailable') missingResponses++
    if (response === 'truncated') truncatedResponses++
  }
  const issues = [
    missingInputs && `${missingInputs} input${missingInputs === 1 ? '' : 's'} unavailable`,
    missingResponses && `${missingResponses} response${missingResponses === 1 ? '' : 's'} unavailable`,
    truncatedInputs && `${truncatedInputs} input${truncatedInputs === 1 ? '' : 's'} truncated`,
    truncatedResponses && `${truncatedResponses} response${truncatedResponses === 1 ? '' : 's'} truncated`,
    incomplete && 'Only loaded requests have been checked.',
  ]
  return { rawBlocked: missingInputs > 0, warning: issues.filter(Boolean).join(' · ') }
}

export type SessionCaptureSummary = ReturnType<typeof sessionCaptureSummary>

export function jsonlRow(request: CapturedRequest) {
  const requestBody = captureIssue(request.payloads.requestBody)
  const responseBody = captureIssue(request.payloads.responseBody)
  const row = requestBody || responseBody ? { ...request, captureWarnings: { requestBody, responseBody } } : request
  return `${JSON.stringify(row)}\n`
}

export function createSessionFormatter(format: SessionExportFormat) {
  if (format === 'jsonl') return jsonlRow
  let number = 0
  let previous: ReturnType<typeof parseTranscriptInput> | null = null
  let previousResponse: ReturnType<typeof parseTranscriptResponse> = []
  return (request: CapturedRequest) => {
    const input = parseTranscriptInput(request.payloads.requestBody)
    const side = sideRequest(request, input)
    const delta = side ? diffTranscript(null, input) : diffTranscript(previous, input, previousResponse)
    const response = parseTranscriptResponse(request.payloads.responseBody, request.streamed)
    if (!side) {
      previous = input
      previousResponse = response
    }
    const inputIssue = captureIssue(request.payloads.requestBody) ?? (!input.complete ? 'unreadable' : null)
    const responseIssue =
      captureIssue(request.payloads.responseBody) ?? (!response.length ? 'empty or unreadable' : null)
    const sections = [
      `## Request ${++number} · ${request.id}`,
      inputIssue && `> Input ${inputIssue}.`,
      responseIssue && `> Response ${responseIssue}.`,
      delta.replaced != null && `> Context reset · ${delta.replaced} messages replaced`,
      ...[...delta.parts, ...response].map((part) => `### ${part.name ?? part.role}\n\n${part.text}`),
    ]
    return (number > 1 ? '\n\n' : '') + sections.filter(Boolean).join('\n\n')
  }
}
