import { describe, expect, it } from 'vitest'
import { TextCapture } from './text-capture'

describe('TextCapture', () => {
  it('captures small bodies for usage parsing', () => {
    const capture = new TextCapture(100)
    capture.append('{"usage":{"total_tokens":3}}')

    expect(capture.text()).toBe('{"usage":{"total_tokens":3}}')
    expect(capture.usageText()).toBe('{"usage":{"total_tokens":3}}')
  })

  it('marks large bodies as truncated and disables usage parsing', () => {
    const capture = new TextCapture(5)
    capture.append('abcdef')

    expect(capture.text()).toContain('[truncated 1 bytes]')
    expect(capture.usageText()).toBeNull()
  })

  it('keeps a contiguous UTF-8 prefix when a partial emoji leaves room for later ASCII', () => {
    const capture = new TextCapture(6)
    capture.append('界🙂')
    capture.append('a')
    expect(capture.text()).toBe('界\n...[truncated 5 bytes]')
  })

  it('retains complete responses by default while keeping JSON usage scans bounded', () => {
    const capture = new TextCapture()
    const body = 'x'.repeat(300_000)
    capture.append(body.slice(0, 200_000))
    capture.append(body.slice(200_000))
    expect(capture.text()).toBe(body)
    expect(capture.usageText()).toBeNull()
  })
})

it('releases oversized chunks and never starts capturing again', () => {
  const capture = new TextCapture()
  const chunk = 'x'.repeat(1024 * 1024)
  for (let i = 0; i < 32; i++) capture.append(chunk)
  expect(capture.overflow).toBe(false)
  capture.append('🌍')
  capture.append('tail')
  expect(capture.overflow).toBe(true)
  expect(capture.text()).toBeNull()
  expect(capture.usageText()).toBeNull()
})
