import type { NetworkConnection, NetworkProxySettings } from '../../lib/schemas/network'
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

// Must match the messages written by src/server/network-proxy/connect.ts and ssrf.ts.
const DISABLED_ERROR = 'Network proxy is disabled'
const PRIVATE_ERROR = 'Destination resolves to a private address'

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

type Context = {
  settings: Pick<NetworkProxySettings, 'allowedPorts' | 'idleTimeoutSeconds'> | undefined
  /** Example proxy URL for the auth explanation, e.g. `http://agent:SK_KEY@llama-dash.lan:5173`. */
  proxyUrl: string
}

function portList(settings: Context['settings']): string {
  return `[${settings?.allowedPorts.join(', ') ?? ''}]`
}

/** The drawer's WHY box for a row that isn't ok; null for ok rows. */
export function explainConnection(row: NetworkConnection, { settings, proxyUrl }: Context): NetworkWhy | null {
  const target = `${row.targetHost}:${row.targetPort}`
  const portBlocked = settings ? !settings.allowedPorts.includes(row.targetPort) : false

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
        headline: timedOut ? 'The upstream timed out.' : 'The upstream refused the connection.',
        detail: [
          { code: target },
          ...at,
          timedOut
            ? ` didn't accept the connection within ${formatTunnelDuration(row.connectMs ?? 10_000)}.`
            : ` refused the connection${row.connectMs != null ? ` after ${formatTunnelDuration(row.connectMs)}` : ''}.`,
        ],
      }
    }
    case 'idle_timeout':
      return {
        headline: `Closed after ${settings?.idleTimeoutSeconds ?? '?'}s with no traffic.`,
        detail: [
          'Nothing went wrong. The tunnel was idle in both directions for the idle timeout, which is normal for keep-alive connections that clients leave open.',
        ],
        link: SETTINGS_LINK,
      }
    case 'error':
      return {
        headline: 'The tunnel ended with a proxy error.',
        detail: [row.error ?? 'No error message was recorded.'],
      }
    case 'denied':
      return explainDenied(row, settings, portBlocked)
  }
}

function explainDenied(row: NetworkConnection, settings: Context['settings'], portBlocked: boolean): NetworkWhy {
  if (row.statusCode === 503) {
    return {
      headline: 'The proxy was at its tunnel limit.',
      detail: ['512 tunnels were already open. New ones are refused until some close.'],
    }
  }
  if (row.statusCode === 400) {
    return {
      headline: 'Not a valid CONNECT target.',
      detail: ['Expected ', { code: 'host:port' }, ', got ', { code: row.targetHost || '(empty)' }, '.'],
    }
  }
  if (row.error === DISABLED_ERROR) {
    return {
      headline: 'The network proxy was off.',
      detail: ['CONNECT requests get 403 while the proxy is disabled.'],
      link: SETTINGS_LINK,
    }
  }
  if (row.error === PRIVATE_ERROR) {
    const ip = row.resolvedIp ?? row.targetHost
    const range = addressRangeLabel(ip) ?? 'a private address'
    const via = row.resolvedIp && row.resolvedIp !== row.targetHost ? [{ code: row.targetHost }, ' resolved to '] : []
    const portNote: WhyPart[] = portBlocked
      ? [
          ' Port ',
          { code: String(row.targetPort) },
          ' is also outside the allow-list ',
          { code: portList(settings) },
          '.',
        ]
      : []
    return {
      headline: 'Blocked by the private-destination guard.',
      detail: [...via, { code: ip }, ` is ${range}.`, ...portNote],
      link: SETTINGS_LINK,
    }
  }
  // The port is checked before DNS, so only an IP-literal target tells us the guard would also apply.
  const literalRange = isIpLiteral(row.targetHost) ? addressRangeLabel(row.targetHost) : null
  const guardNote: WhyPart[] = literalRange
    ? [' ', { code: row.targetHost }, ` is also ${literalRange}, so the private-destination guard would block it too.`]
    : []
  return {
    headline: 'The port is outside the allow-list.',
    detail: [
      'Port ',
      { code: String(row.targetPort) },
      ' is not in the allowed ports ',
      { code: portList(settings) },
      '.',
      ...guardNote,
    ],
    link: SETTINGS_LINK,
  }
}
