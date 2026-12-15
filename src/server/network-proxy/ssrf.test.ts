import { describe, expect, it } from 'vitest'
import { isPrivateAddress, type LookupAll, resolveTarget } from './ssrf'

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
  ])('blocks %s', (address) => {
    expect(isPrivateAddress(address)).toBe(true)
  })

  it.each(['1.1.1.1', '172.32.0.1', '8.8.8.8', '2606:4700:4700::1111', '::ffff:1.1.1.1'])('allows %s', (address) => {
    expect(isPrivateAddress(address)).toBe(false)
  })
})

describe('resolveTarget', () => {
  const lookupOf =
    (addresses: Array<{ address: string; family: number }>): LookupAll =>
    async () =>
      addresses

  it('returns every public address to dial', async () => {
    const result = await resolveTarget(
      'example.com',
      false,
      lookupOf([
        { address: '2606:4700::1', family: 6 },
        { address: '93.184.215.14', family: 4 },
      ]),
    )
    expect(result).toEqual({
      ok: true,
      addresses: [
        { address: '2606:4700::1', family: 6 },
        { address: '93.184.215.14', family: 4 },
      ],
    })
  })

  it('refuses a host if any answer is private, even when another is public', async () => {
    const result = await resolveTarget(
      'rebind.example',
      false,
      lookupOf([
        { address: '93.184.215.14', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ]),
    )
    expect(result).toMatchObject({ ok: false, reason: 'denied', address: '127.0.0.1' })
  })

  it('checks IP literals without DNS', async () => {
    const lookup: LookupAll = async () => {
      throw new Error('should not be called')
    }
    expect(await resolveTarget('10.0.0.1', false, lookup)).toMatchObject({ ok: false, reason: 'denied' })
    expect(await resolveTarget('10.0.0.1', true, lookup)).toEqual({
      ok: true,
      addresses: [{ address: '10.0.0.1', family: 4 }],
    })
  })

  it('reports DNS failures', async () => {
    const lookup: LookupAll = async () => {
      throw Object.assign(new Error('nope'), { code: 'ENOTFOUND' })
    }
    expect(await resolveTarget('missing.example', false, lookup)).toEqual({
      ok: false,
      reason: 'dns_failed',
      message: 'DNS lookup failed (ENOTFOUND)',
    })
    expect(await resolveTarget('empty.example', false, lookupOf([]))).toMatchObject({ ok: false, reason: 'dns_failed' })
  })
})
