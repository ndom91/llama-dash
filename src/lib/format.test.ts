import { describe, expect, it } from 'vitest'
import { formatBytes, formatVersionLabel } from './format'

describe('formatVersionLabel', () => {
  it('adds a v prefix to bare version numbers', () => {
    expect(formatVersionLabel('243')).toBe('v243')
  })

  it('does not duplicate an existing v prefix', () => {
    expect(formatVersionLabel('v243')).toBe('v243')
    expect(formatVersionLabel('V243')).toBe('V243')
  })

  it('falls back for missing versions', () => {
    expect(formatVersionLabel(null)).toBe('—')
    expect(formatVersionLabel(undefined)).toBe('—')
  })
})

describe('formatBytes', () => {
  it('scales binary units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1023)).toBe('1023 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(2.4 * 1024 ** 2)).toBe('2.4 MB')
    expect(formatBytes(2.81 * 1024 ** 3)).toBe('2.81 GB')
  })
})
