import { formatBytes } from '../../lib/format'

/** Human byte count; zero is dimmed. */
export function NetworkBytes({ bytes }: { bytes: number }) {
  return <span className={bytes === 0 ? 'text-fg-muted' : undefined}>{formatBytes(bytes)}</span>
}
