// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '../../lib/api'
import type { ApiModel } from '../../lib/schemas/model'
import { PlaygroundReasoning } from './PlaygroundReasoning'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const model: ApiModel = {
  id: 'reasoner',
  name: 'reasoner',
  kind: 'local',
  running: false,
  state: 'stopped',
  ttl: null,
  contextLength: null,
  selector: null,
  peerId: null,
  peerHost: null,
  capabilities: { inputModalities: [], outputModalities: [], flags: [], supportedParameters: [] },
}

function picker() {
  const client = new QueryClient()
  const onChange = vi.fn()
  const view = (active: ApiModel) => (
    <QueryClientProvider client={client}>
      <PlaygroundReasoning model={active} mode="default" effort={null} onChange={onChange} />
    </QueryClientProvider>
  )
  const { rerender } = render(view(model))
  return { onChange, update: (active: ApiModel) => rerender(view(active)) }
}

it('offers local and peer catalog efforts before load without a template request', () => {
  const read = vi.spyOn(api, 'getModelReasoningEffort')
  const { update, onChange } = picker()
  const capabilities = { ...model.capabilities, reasoningEffortLevels: ['none', 'custom'] }
  update({ ...model, capabilities })
  const select = screen.getByLabelText('Reasoning')
  fireEvent.change(select, { target: { value: 'effort:custom' } })
  expect(onChange).toHaveBeenLastCalledWith({ reasoningMode: 'on', reasoningEffort: 'custom' })
  update({ ...model, kind: 'peer', capabilities })
  fireEvent.change(screen.getByLabelText('Reasoning effort'), { target: { value: 'effort:none' } })
  expect(onChange).toHaveBeenLastCalledWith({ reasoningMode: 'default', reasoningEffort: 'none' })
  expect(read).not.toHaveBeenCalled()
})

it('waits for readiness on legacy hosts and prefers refreshed catalog levels over cached props', async () => {
  const read = vi.spyOn(api, 'getModelReasoningEffort').mockResolvedValue({ levels: ['low'] })
  const { update } = picker()
  update({ ...model, state: 'starting', running: true })
  expect(read).not.toHaveBeenCalled()
  const ready = { ...model, state: 'ready', running: true }
  update(ready)
  await screen.findByText('On · Low')
  update({ ...ready, capabilities: { ...model.capabilities, reasoningEffortLevels: ['high'] } })
  expect(screen.queryByText('On · Low')).toBeNull()
  expect(screen.getByText('On · High')).toBeDefined()
  expect(read).toHaveBeenCalledTimes(1)
})
