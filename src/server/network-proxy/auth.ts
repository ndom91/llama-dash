/**
 * Extracts the llama-dash API key from a `Proxy-Authorization` header.
 *
 * Clients configured with `HTTPS_PROXY=http://<user>:<key>@host` send `Basic`
 * credentials; the username is ignored and the password is the key. `Bearer`
 * is accepted for clients that let you set the header directly.
 */
export function proxyAuthorizationToken(header: string | undefined): string | null {
  if (!header) return null
  const match = /^\s*(basic|bearer)\s+(\S+)\s*$/i.exec(header)
  if (!match) return null
  const [, scheme, value] = match
  if (scheme.toLowerCase() === 'bearer') return value

  let decoded: string
  try {
    decoded = Buffer.from(value, 'base64').toString('utf8')
  } catch {
    return null
  }
  const colon = decoded.indexOf(':')
  if (colon === -1) return null
  // URL userinfo is percent-encoded by some clients before being base64'd.
  const password = safeDecodeURIComponent(decoded.slice(colon + 1))
  return password || null
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
