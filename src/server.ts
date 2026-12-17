import { createStartHandler, defaultStreamHandler } from '@tanstack/react-start/server'
import { createServerEntry } from '@tanstack/react-start/server-entry'
import { MCP_RELAY_ENDPOINT_PREFIX } from './lib/mcp-relays.ts'
import { startAnalytics, stopAnalytics } from './server/admin/analytics.ts'
import { config } from './server/config.ts'
import { startEventLoopMonitor } from './server/event-loop-delay.ts'
import { isInferenceProxyPath } from './server/proxy-path.ts'
import { withDashboardSessionScope } from './server/session-scope.ts'

if (config.inferenceInsecure) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
}

startEventLoopMonitor()

const { runMigrations } = await import('./server/db/migrate.ts')
runMigrations()
const { databasePathInfo, sqliteDb } = await import('./server/db/index.ts')
startAnalytics(databasePathInfo.filename)
const { seedRequestStats } = await import('./server/request-stats.ts')
seedRequestStats(sqliteDb)

const { auth, getDashboardSessionForHeaders } = await import('./server/auth.ts')

const { ensureSystemKey } = await import('./server/admin/api-keys.ts')
ensureSystemKey()

const { initializeModelPricing } = await import('./server/pricing.ts')
void initializeModelPricing()

const { startModelWatcher } = await import('./server/model-watcher.ts')
startModelWatcher()

const { startGpuPoller } = await import('./server/gpu-poller.ts')
startGpuPoller()

const { startSystemTelemetry } = await import('./server/system-telemetry.ts')
startSystemTelemetry(typeof __GIT_COMMIT__ === 'string' ? __GIT_COMMIT__ : 'unknown')

const { startRequestLogMaintenance } = await import('./server/request-log-maintenance.ts')
const { getRequestLogQueueStats, flushRequestLogQueue } = await import('./server/proxy/log.ts')
const { hasActiveUpstreamRequests, waitForStreamLogs } = await import('./server/proxy/forward.ts')
startRequestLogMaintenance(() => hasActiveUpstreamRequests() || getRequestLogQueueStats().queued > 0)

const { startInferencePauseWatcher } = await import('./server/inference/pause.ts')
startInferencePauseWatcher()

// srvx and Vite only pass fetch requests into this entry. Their Node servers call
// this hook for WebSocket upgrades (see prod-server.mjs and vite.config.ts).
const { handleProxyUpgrade } = await import('./server/proxy/upgrade.ts')
globalThis.__llamaDashUpgrade = handleProxyUpgrade

// Same for CONNECT: agents using llama-dash as HTTPS_PROXY open tunnels here.
const { handleNetworkConnect, closeAllTunnels } = await import('./server/network-proxy/connect.ts')
globalThis.__llamaDashConnect = handleNetworkConnect
globalThis.__llamaDashCloseTunnels = closeAllTunnels

// prod-server.mjs calls this after the HTTP server closes, right before exiting.
const { flushNetworkLogQueue } = await import('./server/network-proxy/log.ts')
globalThis.__llamaDashShutdown = async () => {
  closeAllTunnels()
  await waitForStreamLogs(1000)
  flushRequestLogQueue()
  flushNetworkLogQueue()
  await stopAnalytics()
}

const ssrHandler = createStartHandler(defaultStreamHandler)

export default createServerEntry({
  fetch(request, ...args) {
    return withDashboardSessionScope(async () => {
      const url = new URL(request.url)

      if (url.pathname.startsWith('/api/auth/')) {
        return auth.handler(request)
      }

      if (isInferenceProxyPath(url.pathname)) {
        const { handleProxyRequest } = await import('./server/proxy/handler.ts')
        return handleProxyRequest(request)
      }

      if (url.pathname.startsWith(MCP_RELAY_ENDPOINT_PREFIX)) {
        const { handleMcpRelayRequest } = await import('./server/mcp-relay/handler.ts')
        return handleMcpRelayRequest(request)
      }

      // /api/gpu is public so Home Assistant can poll it without a session. It only exposes cached hardware stats.
      if (url.pathname === '/api/login-meta' || url.pathname === '/api/gpu') {
        const { handleAdminRequest } = await import('./server/admin/handler.ts')
        return handleAdminRequest(request)
      }

      if (url.pathname.startsWith('/api/')) {
        const session = await getDashboardSessionForHeaders(request.headers)
        if (!session) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          })
        }
        const { handleAdminRequest } = await import('./server/admin/handler.ts')
        return handleAdminRequest(request)
      }

      if (url.pathname === '/metrics') {
        if (config.metricsToken) {
          const auth = request.headers.get('authorization')
          if (auth !== `Bearer ${config.metricsToken}`) {
            return new Response('Unauthorized', { status: 401 })
          }
        }
        const { renderPrometheusMetrics } = await import('./server/metrics.ts')
        return new Response(await renderPrometheusMetrics(request.signal), {
          headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
        })
      }

      if (url.pathname !== '/login') {
        const session = await getDashboardSessionForHeaders(request.headers)
        if (!session) {
          const redirectTo = new URL('/login', url)
          redirectTo.searchParams.set('redirect', `${url.pathname}${url.search}`)
          return Response.redirect(redirectTo, 302)
        }
      }

      return ssrHandler(request, ...args)
    })
  },
})
