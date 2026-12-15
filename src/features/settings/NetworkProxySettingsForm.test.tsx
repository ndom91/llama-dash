// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NetworkProxySettingsForm } from './NetworkProxySettingsForm'

const mutate = vi.hoisted(() => vi.fn())
vi.mock('../../lib/queries', () => ({
  useNetworkProxySettings: () => ({
    data: { enabled: true, idleTimeoutSeconds: 600, retentionDays: 14, allowedPorts: [443] },
  }),
  useUpdateNetworkProxySettings: () => ({ isPending: false, mutate }),
}))

it('commits only completed numeric edits, including step buttons', () => {
  const view = render(<NetworkProxySettingsForm />)
  const [timeout, retention] = view.getAllByRole('spinbutton') as HTMLInputElement[]
  expect(timeout.checkValidity()).toBe(true)
  timeout.focus()
  fireEvent.change(timeout, { target: { value: '3' } })
  expect(timeout.value).toBe('3')
  fireEvent.change(timeout, { target: { value: '300' } })
  expect(mutate).not.toHaveBeenCalled()
  fireEvent.keyDown(timeout, { key: 'Enter' })
  expect(mutate.mock.calls).toEqual([[{ idleTimeoutSeconds: 300 }]])

  fireEvent.change(retention, { target: { value: '3' } })
  fireEvent.change(retention, { target: { value: '30' } })
  expect(mutate).toHaveBeenCalledOnce()
  fireEvent.blur(retention)
  expect(mutate).toHaveBeenLastCalledWith({ retentionDays: 30 })

  fireEvent.change(retention, { target: { value: '0' } })
  fireEvent.blur(retention)
  expect(mutate).toHaveBeenCalledTimes(2)
  expect(retention.value).toBe('14')
  fireEvent.click(view.getAllByLabelText('Increment value')[1])
  expect(mutate).toHaveBeenLastCalledWith({ retentionDays: 15 })
  fireEvent.click(view.getAllByLabelText('Increment value')[0])
  expect(mutate).toHaveBeenLastCalledWith({ idleTimeoutSeconds: 630 })
  view.unmount()
})
