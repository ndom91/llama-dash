// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sessionCaptureSummary } from './sessionExport'
import { SessionExportMenu } from './SessionExportMenu'

const writeText = vi.fn(async (_text: string) => {})

beforeEach(() => {
  writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function setup(props: Partial<React.ComponentProps<typeof SessionExportMenu>> = {}) {
  const onDownload = vi.fn()
  const onCopyJsonl = vi.fn(async () => true)
  render(
    <div>
      <button type="button">outside</button>
      <SessionExportMenu
        sessionId="session-1"
        requestCount={11}
        incomplete={false}
        captures={{ rawBlocked: false, warning: '' }}
        busy={false}
        focusRing=""
        onDownload={onDownload}
        onCopyJsonl={onCopyJsonl}
        {...props}
      />
    </div>,
  )
  return { onDownload, onCopyJsonl, trigger: screen.getByRole('button', { name: 'Export' }) }
}

it('opens on click, lists both groups and closes on Escape with focus on the trigger', () => {
  const { trigger } = setup()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('menu')).toBeTruthy()
  expect(screen.getByRole('group', { name: 'Download' })).toBeTruthy()
  expect(screen.getByRole('group', { name: 'Copy' })).toBeTruthy()
  expect(screen.getByRole('menuitem', { name: /raw jsonl/i }).textContent).toContain('11 requests, as captured')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /raw jsonl/i }))
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

it('opens with ArrowDown and moves the highlight with the arrow keys', () => {
  const { trigger } = setup()
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const menu = screen.getByRole('menu')
  const items = screen.getAllByRole('menuitem')
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(menu, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[1])
  fireEvent.keyDown(menu, { key: 'ArrowUp' })
  fireEvent.keyDown(menu, { key: 'ArrowUp' })
  expect(document.activeElement).toBe(items[3])
})

it('downloads with the j and m shortcuts and closes immediately', () => {
  const { trigger, onDownload } = setup()
  fireEvent.click(trigger)
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'j' })
  expect(onDownload).toHaveBeenCalledWith('jsonl')
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitem', { name: /markdown/i }))
  expect(onDownload).toHaveBeenLastCalledWith('md')
  expect(screen.queryByRole('menu')).toBeNull()
})

it('closes on an outside click', () => {
  const { trigger } = setup()
  fireEvent.click(trigger)
  fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }))
  expect(screen.queryByRole('menu')).toBeNull()
})

it('disables raw exports when bodies are missing and skips them with the arrow keys', () => {
  const { trigger, onDownload } = setup({ captures: { rawBlocked: true, warning: '2 inputs unavailable' } })
  fireEvent.click(trigger)
  const raw = screen.getByRole('menuitem', { name: /raw jsonl/i })
  const jsonlCopy = screen.getByRole('menuitem', { name: /jsonl to clipboard/i })
  expect(raw.getAttribute('aria-disabled')).toBe('true')
  expect(jsonlCopy.getAttribute('aria-disabled')).toBe('true')
  expect(screen.getByRole('note').textContent).toContain('2 inputs unavailable')
  expect(screen.getByRole('note').classList.contains('text-warn')).toBe(true)
  // First enabled item is Markdown; ArrowDown goes Markdown -> Session ID -> Markdown (wraps past disabled items).
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /markdown/i }))
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' })
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /session id/i }))
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' })
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /markdown/i }))
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'j' })
  fireEvent.click(raw)
  expect(onDownload).not.toHaveBeenCalled()
  expect(screen.getByRole('menu')).toBeTruthy()
})

it('copies the session ID, confirms for 1.2s, then closes', async () => {
  vi.useFakeTimers()
  const { trigger } = setup()
  fireEvent.click(trigger)
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: /session id/i }))
  })
  expect(writeText).toHaveBeenCalledWith('session-1')
  expect(screen.getByRole('menuitem', { name: /copied session id/i })).toBeTruthy()
  act(() => {
    vi.advanceTimersByTime(1100)
  })
  expect(screen.getByRole('menu')).toBeTruthy()
  act(() => {
    vi.advanceTimersByTime(100)
  })
  expect(screen.queryByRole('menu')).toBeNull()
})

it('shows copied JSONL only after the clipboard write resolves true', async () => {
  vi.useFakeTimers()
  const { trigger, onCopyJsonl } = setup()
  onCopyJsonl.mockResolvedValueOnce(false)
  fireEvent.click(trigger)
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: /jsonl to clipboard/i }))
  })
  expect(screen.queryByRole('menuitem', { name: /copied jsonl/i })).toBeNull()
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: /jsonl to clipboard/i }))
  })
  expect(screen.getByRole('menuitem', { name: /copied jsonl/i })).toBeTruthy()
})

it('reports unchecked pages and partial responses while keeping captured input downloadable', () => {
  const captures = sessionCaptureSummary(
    [
      { payloads: { requestBody: '{}', responseBody: 'text\n...[truncated 100 bytes]' } },
      { payloads: { requestBody: '{}', responseBody: null } },
    ],
    true,
  )
  const { trigger, onDownload } = setup({ captures, incomplete: true })
  fireEvent.click(trigger)
  const warning = screen.getByRole('note').textContent
  expect(warning).toContain('1 response truncated')
  expect(warning).toContain('1 response unavailable')
  expect(warning).toContain('Only loaded requests have been checked')
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'j' })
  expect(onDownload).toHaveBeenCalledWith('jsonl')
})
