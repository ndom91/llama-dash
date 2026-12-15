import { useEffect, useState } from 'react'

export type ProxyOrigin = { host: string; port: string }

const PLACEHOLDER: ProxyOrigin = { host: 'llama-dash', port: '5173' }

/**
 * Host and port agents should use for HTTPS_PROXY: the dashboard's own origin, since CONNECT
 * shares its port. Read after mount so SSR and the first client render agree.
 */
export function useProxyOrigin(): ProxyOrigin {
  const [origin, setOrigin] = useState(PLACEHOLDER)
  useEffect(() => {
    const { hostname, port, protocol } = window.location
    setOrigin({ host: hostname, port: port || (protocol === 'https:' ? '443' : '80') })
  }, [])
  return origin
}

export function proxyUrl({ host, port }: ProxyOrigin): string {
  return `http://agent:SK_KEY@${host}:${port}`
}
