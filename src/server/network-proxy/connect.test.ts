import { createHash } from 'node:crypto'
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http'
import { type AddressInfo, connect, createServer, type Server, type Socket } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_NETWORK_PROXY_SETTINGS, type NetworkProxySettings } from '../../lib/schemas/network'
import type { ApiKey } from '../db/schema'
import type { NetworkLogInput } from './log'
import type { LookupAll } from './ssrf'

const settingsMock = vi.hoisted(() => ({ value: {} as NetworkProxySettings }))
vi.mock('../admin/settings.ts', () => ({ getNetworkProxySettings: () => settingsMock.value }))

const apiKeysMock = vi.hoisted(() => ({
  hasAnyUserKeys: vi.fn(() => false),
  findKeyByHash: vi.fn<(hash: string) => ApiKey | undefined>(() => undefined),
}))
vi.mock('../admin/api-keys.ts', () => apiKeysMock)

const logMock = vi.hoisted(() => ({
  writeNetworkLog: vi.fn<(row: NetworkLogInput) => void>(),
  countNetworkOutcome: vi.fn(),
}))
vi.mock('./log.ts', () => logMock)

import { closeAllTunnels, handleNetworkConnect, openTunnelCount } from './connect'

const RAW_KEY = 'sk-network-test-key'
const KEY: ApiKey = {
  id: 'key_net',
  name: 'Agent',
  keyHash: createHash('sha256').update(RAW_KEY).digest('hex'),
  keyPrefix: RAW_KEY.slice(0, 8),
  createdAt: new Date(0),
  disabledAt: null,
  expiresAt: null,
  modelAccessMode: 'all',
  allowedModels: '[]',
  allowedMcpRelays: '[]',
  rateLimitRpm: null,
  rateLimitTpm: null,
  monthlyTokenQuota: null,
  defaultModel: null,
  systemPrompt: null,
  system: false,
}

let lookup: LookupAll
let connectTimeoutMs: number | undefined
let echo: Server
let echoPort: number
let proxy: HttpServer
let proxyPort: number

beforeAll(async () => {
  echo = createServer((socket) => socket.pipe(socket))
  await new Promise<void>((resolve) => echo.listen(0, '127.0.0.1', resolve))
  echoPort = (echo.address() as AddressInfo).port

  proxy = createHttpServer()
  // `echo.test` only resolves through this lookup, proving the dialer never re-resolves on its own.
  proxy.on('connect', (req, socket, head) =>
    handleNetworkConnect(req, socket, head, { lookup, connectTimeoutMs, maxTunnels: 1 }),
  )
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  proxyPort = (proxy.address() as AddressInfo).port
})

afterAll(async () => {
  closeAllTunnels()
  await new Promise((resolve) => proxy.close(resolve))
  await new Promise((resolve) => echo.close(resolve))
})

beforeEach(() => {
  lookup = async (host) => (host === 'echo.test' ? [{ address: '127.0.0.1', family: 4 }] : [])
  connectTimeoutMs = undefined
  logMock.writeNetworkLog.mockReset()
  logMock.countNetworkOutcome.mockReset()
  apiKeysMock.findKeyByHash.mockImplementation((hash) => (hash === KEY.keyHash ? KEY : undefined))
  settingsMock.value = {
    ...DEFAULT_NETWORK_PROXY_SETTINGS,
    enabled: true,
    allowPrivateDestinations: true,
    allowedPorts: [echoPort],
  }
})

const basicAuth = (key: string) => `Basic ${Buffer.from(`agent:${key}`).toString('base64')}`

/** Sends a CONNECT and resolves with the response status and the socket (still open on 200). */
function sendConnect(target: string, auth?: string): Promise<{ status: number; socket: Socket; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect(proxyPort, '127.0.0.1')
    let buffer = Buffer.alloc(0)
    socket.on('error', reject)
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      const end = buffer.indexOf('\r\n\r\n')
      if (end === -1) return
      socket.off('data', onData)
      const status = Number(buffer.subarray(9, 12).toString())
      const rest = buffer.subarray(end + 4).toString()
      if (status === 200) return resolve({ status, socket, body: rest })
      socket.on('data', (more: Buffer) => {
        buffer = Buffer.concat([buffer, more])
      })
      socket.on('close', () => resolve({ status, socket, body: buffer.subarray(end + 4).toString() }))
    }
    socket.on('data', onData)
    socket.write(
      `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nUser-Agent: test-agent/1.0\r\n` +
        (auth ? `Proxy-Authorization: ${auth}\r\n` : '') +
        '\r\n',
    )
  })
}

async function waitForLog(): Promise<NetworkLogInput> {
  await vi.waitFor(() => expect(logMock.writeNetworkLog).toHaveBeenCalledTimes(1))
  return logMock.writeNetworkLog.mock.calls[0][0]
}

function blockLookup() {
  let release!: () => void
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  const pending = vi.fn(async () => {
    await blocked
    return [{ address: '127.0.0.1', family: 4 }]
  })
  lookup = pending
  return { pending, release }
}

describe('handleNetworkConnect', () => {
  it('tunnels bytes and logs one row with byte counts on close', async () => {
    const { status, socket } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(200)
    const echoed = new Promise<string>((resolve) => socket.once('data', (chunk) => resolve(chunk.toString())))
    socket.write('hello')
    expect(await echoed).toBe('hello')
    expect(openTunnelCount()).toBe(1)
    socket.end()

    const row = await waitForLog()
    expect(row).toMatchObject({
      keyId: 'key_net',
      targetHost: '127.0.0.1',
      targetPort: echoPort,
      resolvedIp: '127.0.0.1',
      outcome: 'ok',
      statusCode: 200,
      bytesUp: 5,
      bytesDown: 5,
      userAgent: 'test-agent/1.0',
      clientHost: '127.0.0.1',
    })
    expect(row.connectMs).not.toBeNull()
    expect(openTunnelCount()).toBe(0)
  })

  it('dials hostnames only through the vetted addresses', async () => {
    const { status, socket } = await sendConnect(`echo.test:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(200)
    socket.end()
    expect(await waitForLog()).toMatchObject({ targetHost: 'echo.test', resolvedIp: '127.0.0.1', outcome: 'ok' })
  })

  it('logs exactly once when the client aborts', async () => {
    const { socket } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    socket.destroy()
    await waitForLog()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(logMock.writeNetworkLog).toHaveBeenCalledTimes(1)
  })

  it('answers the credential-less challenge with 407 without logging a row', async () => {
    const missing = await sendConnect(`127.0.0.1:${echoPort}`)
    expect(missing.status).toBe(407)
    expect(logMock.countNetworkOutcome).toHaveBeenCalledWith('auth_failed')
    expect(logMock.writeNetworkLog).not.toHaveBeenCalled()
  })

  it('requires a valid key even when no user keys exist', async () => {
    const wrong = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth('sk-wrong'))
    expect(wrong.status).toBe(407)
    expect(await waitForLog()).toMatchObject({ outcome: 'auth_failed', keyId: null, error: 'Invalid API key' })
  })

  it('refuses when disabled', async () => {
    settingsMock.value = { ...settingsMock.value, enabled: false }
    const { status } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(403)
    expect((await waitForLog()).outcome).toBe('denied')
  })

  it('refuses ports outside the allow-list', async () => {
    settingsMock.value = { ...settingsMock.value, allowedPorts: [443] }
    const { status } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(403)
    expect(await waitForLog()).toMatchObject({ outcome: 'denied', denialReason: 'port', keyId: 'key_net' })
  })

  it('refuses private destinations unless allowed', async () => {
    settingsMock.value = { ...settingsMock.value, allowPrivateDestinations: false }
    const { status } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(403)
    expect(await waitForLog()).toMatchObject({
      outcome: 'denied',
      denialReason: 'private_address',
      resolvedIp: '127.0.0.1',
      error: 'Destination resolves to a private address',
    })
  })

  it('answers 502 when the upstream refuses the connection', async () => {
    const closed = createServer()
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
    const port = (closed.address() as AddressInfo).port
    await new Promise((resolve) => closed.close(resolve))
    settingsMock.value = { ...settingsMock.value, allowedPorts: [port] }

    const { status } = await sendConnect(`127.0.0.1:${port}`, basicAuth(RAW_KEY))
    expect(status).toBe(502)
    expect(await waitForLog()).toMatchObject({ outcome: 'connect_failed', connectMs: expect.any(Number) })
  })

  it('answers 400 for a malformed target', async () => {
    const { status } = await sendConnect('not-a-target', basicAuth(RAW_KEY))
    expect(status).toBe(400)
    expect((await waitForLog()).outcome).toBe('denied')
  })

  it('closes idle tunnels with an idle_timeout outcome', async () => {
    settingsMock.value = { ...settingsMock.value, idleTimeoutSeconds: 0.05 }
    const { status } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(200)
    expect((await waitForLog()).outcome).toBe('idle_timeout')
  })

  it('reserves the slot during DNS and cannot reopen after shutdown', async () => {
    const { pending, release } = blockLookup()
    const first = sendConnect(`echo.test:${echoPort}`, basicAuth(RAW_KEY))
    await vi.waitFor(() => expect(pending).toHaveBeenCalledOnce())
    expect(openTunnelCount()).toBe(0)
    const second = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    closeAllTunnels()
    release()
    expect(second.status).toBe(503)
    expect((await first).status).toBe(503)
    expect(openTunnelCount()).toBe(0)
    expect(logMock.writeNetworkLog.mock.calls.map(([r]) => r.outcome)).toEqual(['denied', 'error'])
  })

  it('releases pending capacity when the client goes away before DNS returns', async () => {
    const { pending, release } = blockLookup()
    const socket = connect(proxyPort, '127.0.0.1')
    socket.write(
      `CONNECT echo.test:${echoPort} HTTP/1.1\r\nHost: echo.test\r\nProxy-Authorization: ${basicAuth(RAW_KEY)}\r\n\r\n`,
    )
    await vi.waitFor(() => expect(pending).toHaveBeenCalledOnce())
    socket.destroy()
    try {
      expect(await waitForLog()).toMatchObject({ statusCode: 499 })
      const retry = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
      expect(retry.status).toBe(200)
      retry.socket.destroy()
    } finally {
      closeAllTunnels()
      release()
    }
  })

  it('includes DNS in the setup deadline and releases capacity on timeout', async () => {
    lookup = () => new Promise(() => {})
    connectTimeoutMs = 50
    expect((await sendConnect(`echo.test:${echoPort}`, basicAuth(RAW_KEY))).status).toBe(504)
    expect(await waitForLog()).toMatchObject({ outcome: 'dns_failed', connectMs: null })
    const retry = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(retry.status).toBe(200)
    closeAllTunnels()
    retry.socket.destroy()
  })

  it('classifies an upstream reset after CONNECT as an error with the original 200 status', async () => {
    let upstream!: Socket
    const server = createServer((socket) => {
      upstream = socket
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    settingsMock.value.allowedPorts = [port]
    try {
      const { socket } = await sendConnect(`127.0.0.1:${port}`, basicAuth(RAW_KEY))
      upstream.resetAndDestroy()
      expect(await waitForLog()).toMatchObject({ statusCode: 200, outcome: 'error', error: expect.any(String) })
      socket.destroy()
    } finally {
      closeAllTunnels()
      server.close()
    }
  })

  it('closeAllTunnels cuts open tunnels and logs them', async () => {
    const { status } = await sendConnect(`127.0.0.1:${echoPort}`, basicAuth(RAW_KEY))
    expect(status).toBe(200)
    closeAllTunnels()
    expect((await waitForLog()).outcome).toBe('ok')
    expect(openTunnelCount()).toBe(0)
  })
})
