import { type IncomingMessage, STATUS_CODES } from 'node:http'
import { connect as netConnect, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { NetworkOutcome } from '../../lib/schemas/network.ts'
import { getNetworkProxySettings } from '../admin/settings.ts'
import { errorMessage } from '../error-message.ts'
import { resolveApiKeyToken } from '../proxy/auth.ts'
import { proxyAuthorizationToken } from './auth.ts'
import { countNetworkOutcome, writeNetworkLog } from './log.ts'
import { type LookupAll, resolveTarget } from './ssrf.ts'
import { parseConnectTarget } from './target.ts'

const CONNECT_TIMEOUT_MS = 10_000
const MAX_OPEN_TUNNELS = 512
const MAX_USER_AGENT_LENGTH = 512

/** Close callbacks for open tunnels. */
const openTunnels = new Set<() => void>()

export function openTunnelCount(): number {
  return openTunnels.size
}

/** Cuts every open tunnel; each one still writes its log row. Used on shutdown. */
export function closeAllTunnels(): void {
  for (const close of openTunnels) close()
}

type Deps = { lookup?: LookupAll }

/**
 * Handles a Node `connect` event: authenticates the agent, checks the
 * destination, opens a raw TCP tunnel, and logs one row when it closes.
 * The tunnel content is never inspected.
 */
export function handleNetworkConnect(req: IncomingMessage, socket: Duplex, head: Buffer, deps: Deps = {}): boolean {
  socket.on('error', () => {})
  void runConnect(req, socket as Socket, head, deps).catch((err) => {
    console.error('[network-proxy] connect failed', err)
    writeProxyResponse(socket, 500, 'Internal proxy error', 'internal_error')
  })
  return true
}

async function runConnect(req: IncomingMessage, client: Socket, head: Buffer, deps: Deps): Promise<void> {
  const startedAt = Date.now()
  const userAgent = headerValue(req.headers['user-agent'])?.slice(0, MAX_USER_AGENT_LENGTH) ?? null
  // Reverse proxies don't forward CONNECT, so the socket peer is the agent. X-Forwarded-For would be spoofable.
  const clientHost = client.remoteAddress ?? null
  const target = parseConnectTarget(req.url)

  const base = {
    startedAt,
    keyId: null as string | null,
    clientHost,
    userAgent,
    targetHost: target?.host ?? (req.url ?? '').slice(0, 255),
    targetPort: target?.port ?? 0,
    resolvedIp: null as string | null,
  }

  const reject = (outcome: NetworkOutcome, statusCode: number, message: string) => {
    writeNetworkLog({
      ...base,
      durationMs: Date.now() - startedAt,
      outcome,
      statusCode,
      bytesUp: 0,
      bytesDown: 0,
      connectMs: null,
      error: message,
    })
    writeProxyResponse(client, statusCode, message, outcome)
  }

  if (!target) return reject('denied', 400, 'Invalid CONNECT target')

  const settings = getNetworkProxySettings()
  if (!settings.enabled) return reject('denied', 403, 'Network proxy is disabled')

  const authHeader = headerValue(req.headers['proxy-authorization'])
  if (!authHeader) {
    // The normal challenge: clients like git send CONNECT without credentials first and
    // retry after the 407. Logging it would add a failure row to every connection.
    countNetworkOutcome('auth_failed')
    return writeProxyResponse(client, 407, 'Proxy authentication required', 'auth_failed')
  }
  const resolution = resolveApiKeyToken(proxyAuthorizationToken(authHeader))
  if (resolution.status !== 'valid') {
    const message = resolution.status === 'invalid' ? resolution.reason : 'Malformed Proxy-Authorization header'
    return reject('auth_failed', 407, message)
  }
  base.keyId = resolution.keyRow.id

  if (!settings.allowedPorts.includes(target.port)) {
    return reject('denied', 403, `Port ${target.port} is not allowed`)
  }
  if (openTunnels.size >= MAX_OPEN_TUNNELS) return reject('denied', 503, 'Too many open tunnels')

  const resolved = await resolveTarget(target.host, settings.allowPrivateDestinations, deps.lookup)
  if (!resolved.ok) {
    base.resolvedIp = resolved.address ?? null
    return reject(resolved.reason, resolved.reason === 'denied' ? 403 : 502, resolved.message)
  }
  const vetted = resolved.addresses
  base.resolvedIp = vetted[0].address
  if (client.destroyed) return reject('error', 499, 'Client disconnected before connect')

  const connectStarted = Date.now()
  // Hand Node only the vetted addresses so happy-eyeballs can race IPv4/IPv6
  // without a second, unchecked DNS lookup.
  const upstream = netConnect({
    host: target.host,
    port: target.port,
    autoSelectFamily: true,
    lookup: (_hostname, options, callback) => {
      if (options.all) callback(null, vetted)
      else callback(null, vetted[0].address, vetted[0].family)
    },
  })
  upstream.on('error', () => {})

  const connected = await waitForConnect(upstream)
  const connectMs = Date.now() - connectStarted
  base.resolvedIp = upstream.remoteAddress ?? base.resolvedIp
  if (!connected.ok) {
    upstream.destroy()
    return reject('connect_failed', connected.timeout ? 504 : 502, connected.message)
  }
  if (client.destroyed) {
    upstream.destroy()
    return reject('error', 499, 'Client disconnected before tunnel was established')
  }

  pipeTunnel(client, upstream, head, settings.idleTimeoutSeconds * 1000, (result) => {
    writeNetworkLog({ ...base, durationMs: Date.now() - startedAt, statusCode: 200, connectMs, ...result })
  })
}

type ConnectResult = { ok: true } | { ok: false; timeout: boolean; message: string }

function waitForConnect(upstream: Socket): Promise<ConnectResult> {
  return new Promise((resolve) => {
    const timer = setTimeout(
      () => resolve({ ok: false, timeout: true, message: 'Upstream connect timed out' }),
      CONNECT_TIMEOUT_MS,
    )
    upstream.once('connect', () => {
      clearTimeout(timer)
      resolve({ ok: true })
    })
    upstream.once('error', (err) => {
      clearTimeout(timer)
      resolve({ ok: false, timeout: false, message: errorMessage(err) })
    })
  })
}

function pipeTunnel(
  client: Socket,
  upstream: Socket,
  head: Buffer,
  idleTimeoutMs: number,
  onClose: (result: { outcome: NetworkOutcome; bytesUp: number; bytesDown: number; error: string | null }) => void,
): void {
  let bytesUp = head.length
  let bytesDown = 0
  let outcome: NetworkOutcome = 'ok'
  let error: string | null = null
  let finished = false

  openTunnels.add(finish)

  function finish() {
    if (finished) return
    finished = true
    openTunnels.delete(finish)
    client.destroy()
    upstream.destroy()
    onClose({ outcome, bytesUp, bytesDown, error })
  }

  client.on('data', (chunk: Buffer) => {
    bytesUp += chunk.length
  })
  upstream.on('data', (chunk: Buffer) => {
    bytesDown += chunk.length
  })
  // Socket inactivity counts reads and writes, so the client socket sees traffic in both directions.
  client.setTimeout(idleTimeoutMs, () => {
    outcome = 'idle_timeout'
    finish()
  })
  const recordError = (err: Error) => {
    error ??= errorMessage(err)
  }
  client.on('error', recordError)
  upstream.on('error', recordError)
  client.on('close', finish)
  upstream.on('close', finish)

  client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  if (head.length > 0) upstream.write(head)
  client.pipe(upstream)
  upstream.pipe(client)
}

function writeProxyResponse(socket: Duplex, status: number, message: string, type: string): void {
  if (socket.destroyed) return
  // 499 is our log-only "client went away" code; nobody is listening for a response.
  if (status === 499) return void socket.destroy()
  const body = JSON.stringify({ error: { message, type } })
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? 'Error'}\r\n` +
      (status === 407 ? 'Proxy-Authenticate: Basic realm="llama-dash"\r\n' : '') +
      'Content-Type: application/json\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n\r\n' +
      body,
  )
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}
