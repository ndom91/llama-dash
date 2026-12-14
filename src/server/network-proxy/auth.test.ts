import { describe, expect, it } from 'vitest'
import { proxyAuthorizationToken } from './auth'

const basic = (userinfo: string) => `Basic ${Buffer.from(userinfo).toString('base64')}`

describe('proxyAuthorizationToken', () => {
  it('uses the Basic password as the key and ignores the username', () => {
    expect(proxyAuthorizationToken(basic('agent:sk-abc'))).toBe('sk-abc')
    expect(proxyAuthorizationToken(basic(':sk-abc'))).toBe('sk-abc')
  })

  it('decodes percent-encoded userinfo', () => {
    expect(proxyAuthorizationToken(basic('agent:sk-a%2Fb'))).toBe('sk-a/b')
  })

  it('accepts Bearer tokens and is case-insensitive on the scheme', () => {
    expect(proxyAuthorizationToken('Bearer sk-abc')).toBe('sk-abc')
    expect(proxyAuthorizationToken('bearer sk-abc')).toBe('sk-abc')
    expect(proxyAuthorizationToken(`BASIC ${Buffer.from('u:k').toString('base64')}`)).toBe('k')
  })

  it('rejects missing or malformed credentials', () => {
    expect(proxyAuthorizationToken(undefined)).toBeNull()
    expect(proxyAuthorizationToken('')).toBeNull()
    expect(proxyAuthorizationToken('Digest abc')).toBeNull()
    expect(proxyAuthorizationToken(basic('no-colon'))).toBeNull()
    expect(proxyAuthorizationToken(basic('agent:'))).toBeNull()
    expect(proxyAuthorizationToken('Bearer a b')).toBeNull()
  })
})
