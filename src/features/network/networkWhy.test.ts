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
  statusCode: 200,
  bytesUp: 0,
  bytesDown: 0,
  connectMs: null,
  error: null,
  ...patch,
})
const ctx = { settings: { allowedPorts: [443], idleTimeoutSeconds: 600 }, proxyUrl: 'http://agent:SK_KEY@h:5173' }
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

  it('names the private range and the blocked port together', () => {
    const why = explainConnection(
      row({
        outcome: 'denied',
        statusCode: 403,
        targetHost: '169.254.169.254',
        targetPort: 80,
        resolvedIp: '169.254.169.254',
        error: 'Destination resolves to a private address',
      }),
      ctx,
    )
    expect(why?.headline).toBe('Blocked by the private-destination guard.')
    expect(text(why?.detail ?? [])).toBe(
      '169.254.169.254 is link-local (cloud metadata range). Port 80 is also outside the allow-list [443].',
    )
    expect(why?.link?.hash).toBe('network-proxy')
  })

  it('explains port denials with the allow-list', () => {
    const why = explainConnection(
      row({ outcome: 'denied', statusCode: 403, targetPort: 22, error: 'Port 22 is not allowed' }),
      ctx,
    )
    expect(text(why?.detail ?? [])).toBe('Port 22 is not in the allowed ports [443].')
  })

  it('notes when a port-denied IP literal is also private', () => {
    const why = explainConnection(
      row({
        outcome: 'denied',
        statusCode: 403,
        targetHost: '169.254.169.254',
        targetPort: 80,
        error: 'Port 80 is not allowed',
      }),
      ctx,
    )
    expect(text(why?.detail ?? [])).toBe(
      'Port 80 is not in the allowed ports [443]. 169.254.169.254 is also link-local (cloud metadata range), so the private-destination guard would block it too.',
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

  it('distinguishes refused, timed-out, limit and idle cases', () => {
    expect(explainConnection(row({ outcome: 'connect_failed', statusCode: 502, connectMs: 3 }), ctx)?.headline).toBe(
      'The upstream refused the connection.',
    )
    expect(explainConnection(row({ outcome: 'connect_failed', statusCode: 504 }), ctx)?.headline).toBe(
      'The upstream timed out.',
    )
    expect(explainConnection(row({ outcome: 'denied', statusCode: 503 }), ctx)?.headline).toBe(
      'The proxy was at its tunnel limit.',
    )
    expect(explainConnection(row({ outcome: 'idle_timeout' }), ctx)?.headline).toBe(
      'Closed after 600s with no traffic.',
    )
  })
})
