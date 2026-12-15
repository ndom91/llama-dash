import { lookup as dnsLookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'

// Destinations an agent must not reach through the proxy unless explicitly
// allowed: the llama-dash host itself, the LAN, link-local/cloud metadata,
// CGNAT, and non-unicast ranges.
const blocked = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4')
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6')
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return blocked.check(address, 'ipv4')
  if (family !== 6) return true
  // IPv4-mapped (::ffff:10.0.0.1) and IPv4-compatible forms reach the v4 address.
  const mapped = /^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)
  if (mapped) return blocked.check(mapped[1], 'ipv4')
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address)
  if (hexMapped) {
    const hi = Number.parseInt(hexMapped[1], 16)
    const lo = Number.parseInt(hexMapped[2], 16)
    return blocked.check(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`, 'ipv4')
  }
  return blocked.check(address, 'ipv6')
}

export type LookupAll = (host: string) => Promise<Array<{ address: string; family: number }>>

const defaultLookup: LookupAll = (host) => dnsLookup(host, { all: true, verbatim: true })

export type VettedAddress = { address: string; family: 4 | 6 }

export type ResolvedTarget =
  | { ok: true; addresses: Array<VettedAddress> }
  /** `address` is the first private answer on a denial, so the log can name the range. */
  | { ok: false; reason: 'dns_failed' | 'denied'; message: string; address?: string }

/**
 * Resolves `host` once and returns the addresses that may be dialled. The caller
 * must connect only to these, never re-resolve the hostname, so a second DNS
 * answer can't swap in a private address after the check.
 *
 * Any private answer refuses the whole host: a name that resolves to both a
 * public and a private address is treated as a rebinding attempt.
 */
export async function resolveTarget(
  host: string,
  allowPrivate: boolean,
  lookup: LookupAll = defaultLookup,
): Promise<ResolvedTarget> {
  let addresses: Array<{ address: string; family: number }>
  if (isIP(host)) {
    addresses = [{ address: host, family: isIP(host) }]
  } else {
    try {
      addresses = await lookup(host)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      return { ok: false, reason: 'dns_failed', message: code ? `DNS lookup failed (${code})` : 'DNS lookup failed' }
    }
  }
  if (addresses.length === 0) return { ok: false, reason: 'dns_failed', message: 'DNS lookup returned no addresses' }
  const privateAnswer = allowPrivate ? undefined : addresses.find((entry) => isPrivateAddress(entry.address))
  if (privateAnswer) {
    return {
      ok: false,
      reason: 'denied',
      message: 'Destination resolves to a private address',
      address: privateAnswer.address,
    }
  }
  return {
    ok: true,
    addresses: addresses.map((entry) => ({ address: entry.address, family: entry.family === 6 ? 6 : 4 })),
  }
}
