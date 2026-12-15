const compactNumberFormatter = new Intl.NumberFormat('en', {
  maximumFractionDigits: 0,
  notation: 'compact',
})

export function formatCompactNumber(value: number | null | undefined): string {
  if (value == null) return '—'
  if (value < 1000) return value.toLocaleString()
  return compactNumberFormatter.format(value).toLowerCase()
}

export function formatVersionLabel(value: string | null | undefined): string {
  if (!value) return '—'
  return /^v/i.test(value) ? value : `v${value}`
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)}s`
  const m = Math.floor(s / 60)
  const rem = Math.floor(s % 60)
  return `${m}m ${rem}s`
}

/** Binary byte sizes with one decimal above 1 KB: `0 B`, `812 B`, `148.0 KB`, `2.4 MB`, `2.81 GB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function formatRate(v: number): string {
  if (v === 0) return '0.0'
  if (v < 0.1) return v.toFixed(2)
  return v.toFixed(1)
}
