import { describe, expect, it } from 'vitest'
import { parseConnectTarget } from './target'

describe('parseConnectTarget', () => {
  it('parses hostnames, IPv4 and bracketed IPv6', () => {
    expect(parseConnectTarget('Example.COM:443')).toEqual({ host: 'example.com', port: 443 })
    expect(parseConnectTarget('example.com.:443')).toEqual({ host: 'example.com', port: 443 })
    expect(parseConnectTarget('1.2.3.4:8443')).toEqual({ host: '1.2.3.4', port: 8443 })
    expect(parseConnectTarget('[2606:4700::1]:443')).toEqual({ host: '2606:4700::1', port: 443 })
  })

  it('rejects targets without a valid port or host', () => {
    for (const raw of [
      undefined,
      '',
      'example.com',
      ':443',
      'example.com:0',
      'example.com:65536',
      'example.com:44a',
      '2606:4700::1:443',
      '[not-v6]:443',
      '[::1]443',
      '/path:443',
      'exa mple.com:443',
      'http://example.com:443',
    ]) {
      expect(parseConnectTarget(raw)).toBeNull()
    }
  })
})
