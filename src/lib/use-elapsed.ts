import { useEffect, useState } from 'react'

/** Milliseconds since `startedAt`, re-rendering every `intervalMs` while it is set. */
export function useElapsedMs(startedAt: number | null, intervalMs = 100) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt == null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [startedAt, intervalMs])
  return startedAt == null ? 0 : Math.max(0, now - startedAt)
}
