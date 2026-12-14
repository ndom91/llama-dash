import { isIP } from 'node:net'

export type ConnectTarget = { host: string; port: number }

/**
 * Parses a CONNECT request target (`host:port` or `[v6]:port`). Hostnames are
 * lowercased so logs and summaries group consistently.
 */
export function parseConnectTarget(raw: string | undefined): ConnectTarget | null {
  if (!raw) return null
  let host: string
  let portText: string
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']')
    if (end === -1 || raw[end + 1] !== ':') return null
    host = raw.slice(1, end)
    portText = raw.slice(end + 2)
    if (isIP(host) !== 6) return null
  } else {
    const colon = raw.lastIndexOf(':')
    if (colon <= 0) return null
    host = raw.slice(0, colon)
    portText = raw.slice(colon + 1)
    if (host.includes(':')) return null
    if (!isIP(host) && !/^[a-z0-9_]([a-z0-9_-]{0,62})(\.[a-z0-9_]([a-z0-9_-]{0,62}))*\.?$/i.test(host)) return null
  }
  if (!/^\d{1,5}$/.test(portText)) return null
  const port = Number(portText)
  if (port < 1 || port > 65535) return null
  return { host: host.toLowerCase().replace(/\.$/, ''), port }
}
