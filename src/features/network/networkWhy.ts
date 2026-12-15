import type { NetworkConnection } from '../../lib/schemas/network'
import { formatTunnelDuration } from './networkFormat'

/** Plain text or an inline code span. */
export type WhyPart = string | { code: string }

export type WhyLink = { label: string; to: '/settings' | '/keys'; hash?: string }

export type NetworkWhy = {
  headline: string
  detail: WhyPart[]
  link?: WhyLink
}

const SETTINGS_LINK: WhyLink = { label: 'Settings › Network proxy', to: '/settings', hash: 'network-proxy' }
const KEYS_LINK: WhyLink = { label: 'API Keys', to: '/keys' }

function ipv4Octets(ip: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!match) return null
  const octets = match.slice(1).map(Number)
  return octets.every((n) => n <= 255) ? octets : null
}

export function isIpLiteral(host: string): boolean {
  return ipv4Octets(host) !== null || host.includes(':')
}

/** Names the reserved range an address falls in, or null for a public address. */
export function addressRangeLabel(ip: string): string | null {
  const v4 = ipv4Octets(ip)
  if (v4) {
    const [a, b] = v4
    if (a === 127) return 'loopback'
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'a private LAN address'
    if (a === 169 && b === 254) return 'link-local (cloud metadata range)'
    if (a === 100 && b >= 64 && b <= 127) return 'carrier-grade NAT'
    if (a === 0) return 'an unspecified address'
    if (a === 192 && b === 0 && v4[2] === 0) return 'IETF reserved'
    if (a === 198 && (b === 18 || b === 19)) return 'a benchmarking range'
    if (a >= 224 && a <= 239) return 'multicast'
    if (a >= 240) return 'reserved'
    return null
  }
  const lower = ip.toLowerCase()
  const mapped = /^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower)
  if (mapped) return addressRangeLabel(mapped[1])
  if (lower === '::1') return 'loopback'
  if (lower === '::') return 'an unspecified address'
  if (/^f[cd][0-9a-f]{0,2}:/.test(lower)) return 'a unique local (ULA) address'
  if (/^fe[89ab][0-9a-f]?:/.test(lower)) return 'link-local'
  if (lower.startsWith('ff')) return 'multicast'
  return null
}

/** The drawer's WHY box for a row that isn't ok; null for ok rows. */
export function explainConnection(row: NetworkConnection, proxyUrl: string): NetworkWhy | null {
  const target = `${row.targetHost}:${row.targetPort}`

  switch (row.outcome) {
    case 'ok':
      return null
    case 'auth_failed':
      return {
        headline: 'The API key on this CONNECT was rejected.',
        detail: [
          `${row.error ?? 'The key was not accepted'}. Put a valid key in the proxy URL: `,
          { code: proxyUrl },
          '.',
        ],
        link: KEYS_LINK,
      }
    case 'dns_failed':
      return {
        headline: "Couldn't resolve the host.",
        detail: [{ code: row.targetHost }, " didn't resolve from the llama-dash host, so no tunnel was opened."],
      }
    case 'connect_failed': {
      const timedOut = row.statusCode === 504
      const at = row.resolvedIp && row.resolvedIp !== row.targetHost ? [' at ', { code: row.resolvedIp }] : []
      return {
        headline: timedOut ? 'The upstream timed out.' : 'The upstream connection failed.',
        detail: [
          { code: target },
          ...at,
          row.connectMs == null
            ? ' could not be reached.'
            : ` could not be reached after ${formatTunnelDuration(row.connectMs)}.`,
        ],
      }
    }
    case 'idle_timeout':
      return {
        headline: 'The idle timeout elapsed.',
        detail: [
          'Nothing went wrong. The tunnel was idle in both directions for the idle timeout, which is normal for keep-alive connections that clients leave open.',
        ],
        link: SETTINGS_LINK,
      }
    case 'error':
      return {
        headline: row.statusCode === 200 ? 'The tunnel was interrupted.' : 'The tunnel could not be opened.',
        detail: [],
      }
    case 'denied':
      return explainDenied(row)
  }
}

function explainDenied(row: NetworkConnection): NetworkWhy {
  if (row.denialReason === 'capacity' || row.statusCode === 503) {
    return {
      headline: 'The proxy was at its tunnel limit.',
      detail: ['All slots were in use by pending or open tunnels.'],
    }
  }
  if (row.denialReason === 'invalid_target' || row.statusCode === 400) {
    return {
      headline: 'Not a valid CONNECT target.',
      detail: ['Expected ', { code: 'host:port' }, ', got ', { code: row.targetHost || '(empty)' }, '.'],
    }
  }
  if (row.denialReason === 'disabled') {
    return {
      headline: 'The network proxy was off.',
      detail: ['CONNECT requests get 403 while the proxy is disabled.'],
      link: SETTINGS_LINK,
    }
  }
  if (row.denialReason === 'private_address') {
    const ip = row.resolvedIp ?? row.targetHost
    const range = addressRangeLabel(ip) ?? 'a private address'
    const via = row.resolvedIp && row.resolvedIp !== row.targetHost ? [{ code: row.targetHost }, ' resolved to '] : []
    return {
      headline: 'Blocked by the private-destination guard.',
      detail: [...via, { code: ip }, ` is ${range}.`],
      link: SETTINGS_LINK,
    }
  }
  if (row.denialReason === 'port') {
    return {
      headline: 'The port was outside the allow-list.',
      detail: ['The proxy did not allow port ', { code: String(row.targetPort) }, ' when this request arrived.'],
      link: SETTINGS_LINK,
    }
  }
  // Older rows have only the raw diagnostic, shown below the explanation.
  return { headline: 'The proxy denied this request.', detail: [] }
}
