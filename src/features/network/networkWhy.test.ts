import { describe, expect, it } from 'vitest'
import type { NetworkConnection } from '../../lib/schemas/network'
import { addressRangeLabel, explainConnection, type WhyPart } from './networkWhy'

const row = (patch: Partial<NetworkConnection>): NetworkConnection => ({
  id: 'net_01JF8Q4ZK3M9X2T7AAAAAAAAAA',
  startedAt: '2026-12-15T14:39:44.000Z',
  durationMs: 0,
  keyId: 'key_a',
  keyName: 'codex-cli',
  clientHost: '172.17.0.9',
  userAgent: null,
  targetHost: 'example.com',
  targetPort: 443,
  resolvedIp: null,
  outcome: 'ok',
  denialReason: null,
  statusCode: 200,
  bytesUp: 0,
  bytesDown: 0,
  connectMs: null,
  error: null,
  ...patch,
})
const ctx = 'http://agent:SK_KEY@h:5173'
const text = (parts: WhyPart[]) => parts.map((p) => (typeof p === 'string' ? p : p.code)).join('')

describe('addressRangeLabel', () => {
  it.each([
    ['169.254.169.254', 'link-local (cloud metadata range)'],
    ['10.0.4.12', 'a private LAN address'],
    ['127.0.0.1', 'loopback'],
    ['100.64.1.1', 'carrier-grade NAT'],
    ['::1', 'loopback'],
    ['fd00::1', 'a unique local (ULA) address'],
    ['fe80::1', 'link-local'],
    ['::ffff:10.0.0.1', 'a private LAN address'],
  ])('%s is %s', (ip, label) => {
    expect(addressRangeLabel(ip)).toBe(label)
  })

  it('returns null for public addresses', () => {
    expect(addressRangeLabel('140.82.121.6')).toBeNull()
    expect(addressRangeLabel('2606:4700::1')).toBeNull()
  })
})

describe('explainConnection', () => {
  it('has nothing to say about ok rows', () => {
    expect(explainConnection(row({}), ctx)).toBeNull()
  })

  it('uses the recorded denial code even when the diagnostic changes', () => {
    const why = explainConnection(
      row({
        outcome: 'denied',
        statusCode: 403,
        targetHost: '169.254.169.254',
        targetPort: 80,
        resolvedIp: '169.254.169.254',
        denialReason: 'private_address',
        error: 'Private destination',
      }),
      ctx,
    )
    expect(why?.headline).toBe('Blocked by the private-destination guard.')
    expect(text(why?.detail ?? [])).toBe('169.254.169.254 is link-local (cloud metadata range).')
    expect(why?.link?.hash).toBe('network-proxy')
  })

  it('explains historical denials without guessing the settings in effect', () => {
    const why = explainConnection(
      row({ outcome: 'denied', denialReason: 'port', statusCode: 403, targetPort: 22 }),
      ctx,
    )
    expect(text(why?.detail ?? [])).toContain('did not allow port 22')
    expect(
      explainConnection(row({ outcome: 'denied', statusCode: 403, denialReason: 'disabled' }), ctx)?.headline,
    ).toContain('was off')
    expect(explainConnection(row({ outcome: 'denied', statusCode: 403 }), ctx)?.headline).toBe(
      'The proxy denied this request.',
    )
  })

  it('explains rejected keys with the proxy URL shape and links to API Keys', () => {
    const why = explainConnection(
      row({ outcome: 'auth_failed', statusCode: 407, keyId: null, error: 'Invalid API key' }),
      ctx,
    )
    expect(text(why?.detail ?? [])).toBe(
      'Invalid API key. Put a valid key in the proxy URL: http://agent:SK_KEY@h:5173.',
    )
    expect(why?.link?.to).toBe('/keys')
  })

  it('distinguishes failed, timed-out, limit and idle cases', () => {
    expect(explainConnection(row({ outcome: 'connect_failed', statusCode: 502, connectMs: 3 }), ctx)?.headline).toBe(
      'The upstream connection failed.',
    )
    expect(explainConnection(row({ outcome: 'connect_failed', statusCode: 504 }), ctx)?.headline).toBe(
      'The upstream timed out.',
    )
    expect(explainConnection(row({ outcome: 'denied', statusCode: 503 }), ctx)?.headline).toBe(
      'The proxy was at its tunnel limit.',
    )
    expect(explainConnection(row({ outcome: 'idle_timeout' }), ctx)?.headline).toBe('The idle timeout elapsed.')
  })
})
