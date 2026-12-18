import { setImmediate } from 'node:timers/promises'
import { createSessionFormatter, sessionExportMime } from '../../features/requests/sessionExport.ts'
import { listRequestSession } from './request-session.ts'
import { error, type Handler } from './routes/types.ts'

export const exportSession: Handler = async (request, match) => {
  const id = match[1]
  const format = new URL(request.url).searchParams.get('format')
  if (format !== 'md' && format !== 'jsonl') return error(400, 'Invalid session export format')

  const cancel = new AbortController()
  const signal = AbortSignal.any([request.signal, cancel.signal])
  let page = await listRequestSession(id, undefined, 'asc', 20, signal)
  if (!page?.sessionId) return error(404, 'Session not found')
  const sessionId = page.sessionId
  const formatRow = createSessionFormatter(format)
  let index = 0

  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        // Yield between captures even if the HTTP client drains immediately.
        await setImmediate()
        signal.throwIfAborted()
        while (page && index === page.requests.length) {
          if (!page.nextCursor) return controller.close()
          page = await listRequestSession(id, page.nextCursor, 'asc', 20, signal)
          if (page?.sessionId !== sessionId) throw new Error('Session expired during export')
          index = 0
        }
        if (page) controller.enqueue(Buffer.from(formatRow(page.requests[index++])))
      },
      cancel() {
        cancel.abort()
      },
    },
    { highWaterMark: 0 },
  )
  return new Response(body, {
    headers: {
      'Content-Type': `${sessionExportMime[format]}; charset=utf-8`,
      'Content-Disposition': `attachment; filename="llama-dash-session-${id}.${format}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
