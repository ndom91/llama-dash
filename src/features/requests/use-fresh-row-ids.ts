import { useMemo, useRef } from 'react'

// Longer than the row-enter animation, so the class stays on for the whole animation.
const FRESH_MS = 1500

/**
 * IDs of rows that arrived live. Request IDs are ULIDs, so string
 * order is creation order. The first load, older pages, and the first result after `resetKey`
 * changes are never fresh. A virtual row that remounts on scroll replays only within FRESH_MS.
 *
 * Pass `refetching` to treat rows from a full refetch as a new baseline. Otherwise a refetch of
 * stale cached rows (remount, cached filter, SSE resync) flashes everything that arrived since.
 */
export function useFreshRowIds(
  rows: ReadonlyArray<{ id: string }>,
  resetKey: unknown,
  startTimeWindow?: 'partial' | 'complete',
  refetching = false,
): ReadonlySet<string> {
  // Tunnels are ordered by start time but arrive on close. Track the loaded window
  // so an insert between two existing rows flashes, while an older page does not.
  const windowRef = useRef<{ ids: Set<string>; oldest: string | null } | null>(null)
  const newestRef = useRef<string | null>(null)
  const resetKeyRef = useRef(resetKey)
  const freshRef = useRef(new Map<string, number>())
  // The render that delivers refetched rows already reports the fetch as finished,
  // so remember that a refetch ran since rows last changed.
  const refetchedRef = useRef(false)
  if (refetching) refetchedRef.current = true

  return useMemo(() => {
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey
      windowRef.current = null
      newestRef.current = null
      freshRef.current.clear()
    }
    const snapshot = refetchedRef.current
    refetchedRef.current = refetching
    const now = Date.now()
    const previousWindow = windowRef.current
    const previousNewest = newestRef.current
    let newest = previousNewest
    for (const row of rows) {
      const inserted =
        previousWindow &&
        (previousWindow.oldest === null || row.id > previousWindow.oldest) &&
        !previousWindow.ids.has(row.id)
      if (!snapshot && (inserted || (previousNewest != null && row.id > previousNewest)))
        freshRef.current.set(row.id, now)
      if (newest == null || row.id > newest) newest = row.id
    }
    if (startTimeWindow && rows.length) {
      // Once all pages are loaded, even the oldest tunnel can be a new completion.
      windowRef.current = {
        ids: new Set(rows.map((row) => row.id)),
        oldest: startTimeWindow === 'partial' ? rows[rows.length - 1].id : null,
      }
    }
    newestRef.current = newest
    for (const [id, seenAt] of freshRef.current) {
      if (now - seenAt > FRESH_MS) freshRef.current.delete(id)
    }
    return new Set(freshRef.current.keys())
  }, [rows, resetKey, startTimeWindow, refetching])
}
