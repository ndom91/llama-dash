import { monitorEventLoopDelay } from 'node:perf_hooks'

const histogram = monitorEventLoopDelay({ resolution: 10 })
let lastWindow: ReturnType<typeof snapshot> | undefined

function snapshot() {
  return {
    p50: histogram.count ? histogram.percentile(50) / 1e9 : 0,
    p99: histogram.count ? histogram.percentile(99) / 1e9 : 0,
    max: histogram.max / 1e9,
  }
}

export function startEventLoopMonitor() {
  if (!histogram.enable()) return
  // A scrape must not reset the window for other Prometheus clients.
  setInterval(() => {
    lastWindow = snapshot()
    histogram.reset()
  }, 30_000).unref()
}

export function getEventLoopDelay() {
  return lastWindow ?? snapshot()
}
