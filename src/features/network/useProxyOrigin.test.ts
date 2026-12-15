import { describe, expect, it } from 'vitest'
import { resolveProxyOrigin } from './useProxyOrigin'

const httpsPage = { hostname: 'dash.example', port: '', protocol: 'https:' }

describe('resolveProxyOrigin', () => {
  it('uses the listen port, not the reverse proxy port', () => {
    expect(resolveProxyOrigin({ publicAddress: '', listenPort: 3000 }, httpsPage)).toEqual({
      host: 'dash.example',
      port: '3000',
      viaReverseProxy: true,
    })
  })

  it('is not flagged when the page is served on the listen port', () => {
    const origin = resolveProxyOrigin(
      { publicAddress: '', listenPort: 3000 },
      { hostname: 'localhost', port: '3000', protocol: 'http:' },
    )
    expect(origin).toEqual({ host: 'localhost', port: '3000', viaReverseProxy: false })
  })

  it('prefers the configured public address', () => {
    expect(resolveProxyOrigin({ publicAddress: '[::1]:8080', listenPort: 3000 }, httpsPage)).toEqual({
      host: '[::1]',
      port: '8080',
      viaReverseProxy: false,
    })
  })

  it('falls back to the page origin when the server port is unknown', () => {
    expect(resolveProxyOrigin({ publicAddress: '', listenPort: null }, httpsPage)).toEqual({
      host: 'dash.example',
      port: '443',
      viaReverseProxy: false,
    })
  })
})
