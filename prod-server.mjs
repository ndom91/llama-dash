import { serve } from 'srvx'
import { staticMiddleware } from 'srvx/static'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const clientDir = join(__dirname, 'dist', 'client')

const serverEntry = await import('./dist/server/server.js')

const staticHandler = staticMiddleware({ dir: clientDir })

const server = serve({
  port: parseInt(process.env.PORT || '3000', 10),
  hostname: process.env.HOST || '0.0.0.0',
  // srvx's own shutdown never exits: background pollers keep Node alive.
  gracefulShutdown: false,
  middleware: [staticHandler],
  async fetch(request) {
    return serverEntry.default.fetch(request)
  },
})

// The fetch handler can't accept WebSockets, so proxied upgrades are
// handed to the hook that the server bundle registers.
server.node?.server?.on('upgrade', (req, socket, head) => {
  if (globalThis.__llamaDashUpgrade?.(req, socket, head)) return
  socket.destroy()
})

// Let in-flight requests finish, write their queued logs, then exit. Open
// streams (dashboard SSE) are cut once the timeout passes. A second signal
// exits at once.
const shutdownTimeoutMs = (Number.parseInt(process.env.SERVER_SHUTDOWN_TIMEOUT || '', 10) || 5) * 1000
let shuttingDown = false

async function shutdown(signal) {
  if (shuttingDown) process.exit(1)
  shuttingDown = true
  console.log(`${signal} received, shutting down`)
  const forceClose = setTimeout(() => server.close(true), shutdownTimeoutMs)
  await server.close()
  clearTimeout(forceClose)
  await globalThis.__llamaDashShutdown?.()
  process.exit(0)
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown)
