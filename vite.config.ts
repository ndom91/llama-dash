/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process'
import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'

const gitCommit = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
})()

// The dev server only routes fetch requests into src/server.ts. This forwards
// /v1/realtime and /comfyui/* WebSocket upgrades, plus every CONNECT (forward proxy
// tunnels), to the hooks it registers, and leaves every other upgrade (Vite HMR) alone.
function proxyUpgradeDevPlugin(): Plugin {
  return {
    name: 'llama-dash-proxy-upgrade',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const address = server.httpServer?.address()
        if (address && typeof address === 'object') globalThis.__llamaDashListenPort = address.port
      })
      server.httpServer?.on('upgrade', (req, socket, head) => {
        // Same paths as isProxyUpgradePath in src/server/proxy/upgrade.ts.
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
        if (pathname !== '/v1/realtime' && !pathname.startsWith('/comfyui/')) return
        void forwardDevSocket(server, '__llamaDashUpgrade', req, socket, head)
      })
      server.httpServer?.on('connect', (req, socket, head) => {
        void forwardDevSocket(server, '__llamaDashConnect', req, socket, head)
      })
    },
  }
}

async function forwardDevSocket(
  server: ViteDevServer,
  hook: '__llamaDashUpgrade' | '__llamaDashConnect',
  ...args: Parameters<NonNullable<typeof globalThis.__llamaDashUpgrade>>
) {
  // The server entry loads on its first HTTP request, which registers the hooks.
  if (!globalThis[hook]) {
    const address = server.httpServer?.address()
    if (address && typeof address === 'object') {
      const host = address.family === 'IPv6' ? `[${address.address}]` : address.address
      await fetch(`http://${host}:${address.port}/api/login-meta`).catch(() => null)
    }
  }
  if (!globalThis[hook]?.(...args)) args[1].destroy()
}

const config = defineConfig({
  define: {
    __GIT_COMMIT__: JSON.stringify(gitCommit),
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools({
      // Piping echoes server logs to the browser and back in a loop, starving browser connections.
      consolePiping: { enabled: false },
      editor: {
        name: 'macOS open',
        open: async (path) => {
          const { spawn } = await import('node:child_process')

          spawn('open', [path], {
            detached: true,
            stdio: 'ignore',
          }).unref()
        },
      },
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    proxyUpgradeDevPlugin(),
  ],
  test: {
    // Node 25+ defines its own localStorage, undefined without --localstorage-file; it hides jsdom's.
    execArgv: ['--no-experimental-webstorage'],
  },
})

export default config
