import { useMemo, useRef } from 'react'

// Longer than the row-enter animation, so the class stays on for the whole animation.
const FRESH_MS = 1500

/**
 * IDs of rows that arrived live. Request IDs are ULIDs, so string
 * order is creation order. The first load, older pages, and the first result after `resetKey`
 * changes are never fresh. A virtual row that remounts on scroll replays only within FRESH_MS.
 */
export function useFreshRowIds(
  rows: ReadonlyArray<{ id: string }>,
  resetKey: unknown,
  startTimeWindow?: 'partial' | 'complete',
): ReadonlySet<string> {
  // Tunnels are ordered by start time but arrive on close. Track the loaded window
  // so an insert between two existing rows flashes, while an older page does not.
  const windowRef = useRef<{ ids: Set<string>; oldest: string | null } | null>(null)
  const newestRef = useRef<string | null>(null)
  const resetKeyRef = useRef(resetKey)
  const freshRef = useRef(new Map<string, number>())

  return useMemo(() => {
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey
      windowRef.current = null
      newestRef.current = null
      freshRef.current.clear()
    }
    const now = Date.now()
    const previousWindow = windowRef.current
    const previousNewest = newestRef.current
    let newest = previousNewest
    for (const row of rows) {
      const inserted =
        previousWindow &&
        (previousWindow.oldest === null || row.id > previousWindow.oldest) &&
        !previousWindow.ids.has(row.id)
      if (inserted || (previousNewest != null && row.id > previousNewest)) freshRef.current.set(row.id, now)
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
  }, [rows, resetKey, startTimeWindow])
}
