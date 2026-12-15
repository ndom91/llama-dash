import { NETWORK_WARN_OUTCOMES, type NetworkConnection, type NetworkOutcome } from '../../lib/schemas/network'

export type OutcomeTone = 'ok' | 'warn' | 'err'

/** State colour for an outcome: ok, warning (client-side or informational), or failure. */
export function outcomeTone(outcome: NetworkOutcome): OutcomeTone {
  if (outcome === 'ok') return 'ok'
  return NETWORK_WARN_OUTCOMES.has(outcome) ? 'warn' : 'err'
}

/** Whether a tunnel was opened at all; rejected CONNECTs have no timing or bytes. */
export function tunnelOpened(row: Pick<NetworkConnection, 'statusCode'>): boolean {
  return row.statusCode === 200
}

/** `812ms`, `3.1s`, `1m 45s`, `10m 00s`. */
export function formatTunnelDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const totalSeconds = Math.round(ms / 1000)
  return `${Math.floor(totalSeconds / 60)}m ${String(totalSeconds % 60).padStart(2, '0')}s`
}

/** `14:39:58` in the browser's zone. */
export function formatClock(iso: string | number): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

/** Parses `443, 8443` into sorted unique ports; null when any entry is not a port. */
export function parsePortList(text: string): number[] | null {
  const parts = text
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const ports = parts.map(Number)
  if (ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)) return null
  return [...new Set(ports)].sort((a, b) => a - b)
}
