import { type IncomingMessage, STATUS_CODES } from 'node:http'
import { connect as netConnect, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { NetworkDenialReason, NetworkOutcome } from '../../lib/schemas/network.ts'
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

// Reserve a slot before DNS. Only established tunnels count towards the live gauge.
const slots = new Set<() => void>()
let established = 0

export function openTunnelCount(): number {
  return established
}

/** Cuts pending and open tunnels; each one still writes its log row. Used on shutdown. */
export function closeAllTunnels(): void {
  for (const close of slots) close()
}

type Deps = { lookup?: LookupAll; maxTunnels?: number; connectTimeoutMs?: number }

/**
 * Handles a Node `connect` event: authenticates the agent, checks the
 * destination, opens a raw TCP tunnel, and logs one row when it closes.
 * The tunnel content is never inspected.
 */
export function handleNetworkConnect(req: IncomingMessage, socket: Duplex, head: Buffer, deps: Deps = {}): boolean {
  socket.on('error', () => {})
  void runConnect(req, socket as Socket, head, deps).catch((err) => {
    console.error('[network-proxy] connect failed', err)
    writeProxyResponse(socket as Socket, 500, 'Internal proxy error', 'internal_error')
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

  let upstream: Socket | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let connectStarted: number | undefined
  let connectMs: number | null = null
  let finished = false
  let bytesUp = 0
  let bytesDown = 0

  function shutdown() {
    if (connectMs === null) finish('error', 503, 'Proxy shutting down')
    else finish('ok')
  }

  function finish(
    outcome: NetworkOutcome,
    statusCode = 200,
    message: string | null = null,
    denialReason: NetworkDenialReason | null = null,
  ) {
    if (finished) return
    finished = true
    clearTimeout(timer)
    slots.delete(shutdown)
    if (connectMs !== null) established--
    upstream?.destroy()
    const now = Date.now()
    writeNetworkLog({
      ...base,
      durationMs: now - startedAt,
      outcome,
      denialReason,
      statusCode,
      bytesUp,
      bytesDown,
      connectMs: connectMs ?? (connectStarted === undefined ? null : now - connectStarted),
      error: message,
    })
    if (statusCode === 200) client.destroy()
    else writeProxyResponse(client, statusCode, message ?? '', outcome)
  }

  if (!target) return finish('denied', 400, 'Invalid CONNECT target', 'invalid_target')

  const settings = getNetworkProxySettings()
  if (!settings.enabled) return finish('denied', 403, 'Network proxy is disabled', 'disabled')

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
    return finish('auth_failed', 407, message)
  }
  base.keyId = resolution.keyRow.id

  if (!settings.allowedPorts.includes(target.port)) {
    return finish('denied', 403, `Port ${target.port} is not allowed`, 'port')
  }
  if (slots.size >= (deps.maxTunnels ?? MAX_OPEN_TUNNELS))
    return finish('denied', 503, 'Too many open tunnels', 'capacity')

  slots.add(shutdown)
  timer = setTimeout(() => {
    if (connectStarted === undefined) finish('dns_failed', 504, 'DNS lookup timed out')
    else finish('connect_failed', 504, 'Upstream connect timed out')
  }, deps.connectTimeoutMs ?? CONNECT_TIMEOUT_MS)
  // HTTP CONNECT sockets allow half-close. A client that leaves before the
  // handshake won't emit close until we also close our end.
  const disconnected = () => finish('error', 499, 'Client disconnected before tunnel was established')
  client.once('end', () => {
    if (connectMs === null && !head.length) disconnected()
  })
  client.once('close', () => {
    if (connectMs === null) disconnected()
    else finish('ok')
  })
  client.on('error', (err) => finish('error', connectMs === null ? 499 : 200, errorMessage(err)))

  try {
    const resolved = await resolveTarget(target.host, settings.allowPrivateDestinations, deps.lookup)
    // The OS lookup itself cannot be cancelled. Ignore a late answer after timeout or shutdown.
    if (finished) return
    if (client.destroyed) return disconnected()
    if (!resolved.ok) {
      base.resolvedIp = resolved.address ?? null
      if (resolved.reason === 'denied') return finish('denied', 403, resolved.message, 'private_address')
      return finish('dns_failed', 502, resolved.message)
    }
    const vetted = resolved.addresses
    base.resolvedIp = vetted[0].address
    const dialStart = Date.now()
    connectStarted = dialStart
    // Only the vetted addresses participate in happy-eyeballs.
    const socket = netConnect({
      host: target.host,
      port: target.port,
      autoSelectFamily: true,
      lookup: (_hostname, options, callback) => {
        if (options.all) callback(null, vetted)
        else callback(null, vetted[0].address, vetted[0].family)
      },
    })
    upstream = socket
    socket.on('error', (err) => {
      if (connectMs === null) finish('connect_failed', 502, errorMessage(err))
      else finish('error', 200, errorMessage(err))
    })
    socket.once('close', () => {
      if (connectMs === null) finish('connect_failed', 502, 'Upstream closed before connect')
      else finish('ok')
    })
    socket.once('connect', () => {
      if (finished) return
      if (client.destroyed) return disconnected()
      clearTimeout(timer)
      connectMs = Date.now() - dialStart
      established++
      base.resolvedIp = socket.remoteAddress ?? base.resolvedIp
      bytesUp = head.length
      client.on('data', (chunk: Buffer) => {
        bytesUp += chunk.length
      })
      socket.on('data', (chunk: Buffer) => {
        bytesDown += chunk.length
      })
      // Client socket inactivity covers reads and writes in both directions.
      client.setTimeout(settings.idleTimeoutSeconds * 1000, () => finish('idle_timeout'))
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length > 0) socket.write(head)
      client.pipe(socket)
      socket.pipe(client)
    })
  } catch (err) {
    console.error('[network-proxy] setup failed', err)
    finish('error', 500, 'Internal proxy error')
  }
}

function writeProxyResponse(socket: Socket, status: number, message: string, type: string): void {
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
  socket.destroySoon()
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}
