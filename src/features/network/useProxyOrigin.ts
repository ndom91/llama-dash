import { useEffect, useState } from 'react'
import type { NetworkProxySettingsResponse } from '../../lib/schemas/network'

export type ProxyOrigin = {
  host: string
  port: string
  /** The page is served on a different port than llama-dash listens on, e.g. a TLS reverse proxy. */
  viaReverseProxy: boolean
}

type BrowserLocation = { hostname: string; port: string; protocol: string }

type AddressSettings = Pick<NetworkProxySettingsResponse, 'publicAddress' | 'listenPort'>

const PLACEHOLDER: ProxyOrigin = { host: 'llama-dash', port: '3000', viaReverseProxy: false }

/**
 * Host and port agents should put in HTTPS_PROXY. CONNECT shares llama-dash's own port, which
 * the browser can't see from behind a reverse proxy, so the server reports it; an explicit
 * `publicAddress` setting wins for port mappings and split DNS.
 */
export function resolveProxyOrigin(settings: AddressSettings | undefined, location: BrowserLocation): ProxyOrigin {
  if (settings?.publicAddress) {
    const split = settings.publicAddress.lastIndexOf(':')
    return {
      host: settings.publicAddress.slice(0, split),
      port: settings.publicAddress.slice(split + 1),
      viaReverseProxy: false,
    }
  }
  const browserPort = location.port || (location.protocol === 'https:' ? '443' : '80')
  const listenPort = settings?.listenPort == null ? null : String(settings.listenPort)
  return {
    host: location.hostname,
    port: listenPort ?? browserPort,
    viaReverseProxy: listenPort != null && listenPort !== browserPort,
  }
}

/** Read after mount so SSR and the first client render agree. */
export function useProxyOrigin(settings: AddressSettings | undefined): ProxyOrigin {
  const [location, setLocation] = useState<BrowserLocation | null>(null)
  useEffect(() => {
    const { hostname, port, protocol } = window.location
    setLocation({ hostname, port, protocol })
  }, [])
  return location ? resolveProxyOrigin(settings, location) : PLACEHOLDER
}

export function proxyUrl({ host, port }: ProxyOrigin): string {
  return `http://agent:SK_KEY@${host}:${port}`
}
