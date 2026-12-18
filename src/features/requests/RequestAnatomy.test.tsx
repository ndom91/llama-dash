// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '../../components/Tooltip'
import { RequestAnatomy } from './RequestAnatomy'
import type { Anatomy } from './analyzeRequestAnatomy'

afterEach(cleanup)

it('apportions reported tokens across prompt parts only and falls back to byte estimates', () => {
  const anatomy: Anatomy = {
    totalBytes: 5120,
    promptBytes: 4608,
    rows: [
      { part: 'tools', count: 8, bytes: 4096 },
      { part: 'messages', count: 1, bytes: 512 },
      { part: 'params', count: null, bytes: 512 },
    ],
  }
  const panel = (promptTokens: number | null) => (
    <TooltipProvider>
      <RequestAnatomy anatomy={anatomy} promptTokens={promptTokens} />
    </TooltipProvider>
  )
  const view = render(panel(4500))
  expect(view.getByText('5.0 KB')).toBeTruthy()
  const estimates = () => Array.from(view.container.querySelectorAll('tbody td:last-child'), (cell) => cell.textContent)
  expect(estimates()).toEqual(['≈4.0k', '≈0.5k', ''])
  view.rerender(panel(null))
  expect(estimates()).toEqual(['≈1.0k', '≈0.1k', ''])
})
