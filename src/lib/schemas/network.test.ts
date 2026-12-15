import * as v from 'valibot'
import { describe, expect, it } from 'vitest'
import { isHostPort, parseNetworkProxySetting, UpdateNetworkProxySettingsBodySchema } from './network'

describe('isHostPort', () => {
  it('accepts hostnames, IPv4 and bracketed IPv6 with a port', () => {
    for (const value of ['dash.example:3000', '10.0.0.5:8080', '[::1]:3000']) expect(isHostPort(value)).toBe(true)
  })

  it('rejects missing or out-of-range ports and URLs', () => {
    for (const value of ['dash.example', 'dash.example:0', 'dash.example:70000', 'http://dash.example:3000']) {
      expect(isHostPort(value)).toBe(false)
    }
  })
})

describe('network proxy settings', () => {
  it('defaults publicAddress for settings stored before it existed', () => {
    expect(parseNetworkProxySetting('{"enabled":true}')).toMatchObject({ enabled: true, publicAddress: '' })
  })

  it('trims publicAddress and rejects invalid values', () => {
    expect(v.parse(UpdateNetworkProxySettingsBodySchema, { publicAddress: ' dash.example:3000 ' })).toEqual({
      publicAddress: 'dash.example:3000',
    })
    expect(v.safeParse(UpdateNetworkProxySettingsBodySchema, { publicAddress: 'dash.example' }).success).toBe(false)
  })
})
