import { MAX_LOG_QUEUE_BYTES } from './log-limits.ts'
export const MAX_USAGE_SCAN_BYTES = 256 * 1024

const encoder = new TextEncoder()

// encodeInto stops before a code point that won't fit, including a surrogate pair.
export function utf8Prefix(text: string, maxBytes: number) {
  const { read, written } = encoder.encodeInto(text, new Uint8Array(maxBytes))
  return { text: text.slice(0, read), bytes: written }
}

export class TextCapture {
  private chunks: string[] = []
  private bytes = 0
  overflow = false
  private truncatedBytes = 0

  constructor(private readonly maxBytes: number | null = null) {}

  append(text: string) {
    if (!text || this.overflow) return
    const incomingBytes = Buffer.byteLength(text, 'utf8')
    if (this.maxBytes == null) {
      if (this.bytes + incomingBytes > MAX_LOG_QUEUE_BYTES) {
        this.chunks = []
        this.overflow = true
        return
      }
      this.chunks.push(text)
      this.bytes += incomingBytes
      return
    }
    const remaining = this.maxBytes - this.bytes
    if (this.truncatedBytes || remaining <= 0) {
      this.truncatedBytes += incomingBytes
      return
    }
    if (incomingBytes <= remaining) {
      this.chunks.push(text)
      this.bytes += incomingBytes
      return
    }

    const prefix = utf8Prefix(text, remaining)
    this.chunks.push(prefix.text)
    this.bytes += prefix.bytes
    this.truncatedBytes += incomingBytes - prefix.bytes
  }

  text(): string | null {
    if (this.chunks.length === 0 && this.truncatedBytes === 0) return null
    const body = this.chunks.join('')
    this.chunks = [body]
    if (this.truncatedBytes === 0) return body
    return `${body}\n...[truncated ${this.truncatedBytes} bytes]`
  }

  usageText(): string | null {
    return this.truncatedBytes === 0 && this.bytes <= MAX_USAGE_SCAN_BYTES ? this.text() : null
  }
}

export function truncateBody(body: string | null, maxBytes: number | null): string | null {
  if (body == null) return null
  if (maxBytes == null) return body
  if (maxBytes <= 0) return null
  const fullBytes = Buffer.byteLength(body, 'utf8')
  if (fullBytes <= maxBytes) return body
  const marker = (bytes: number) => `\n...[truncated ${bytes} bytes]`
  const reserve = marker(fullBytes).length
  if (maxBytes < reserve) return utf8Prefix(body, maxBytes).text
  const prefix = utf8Prefix(body, maxBytes - reserve)
  return prefix.text + marker(fullBytes - prefix.bytes)
}
