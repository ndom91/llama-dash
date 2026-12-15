import { useEffect, useId, useState } from 'react'
import { NumberInput } from '../../components/NumberInput'
import { useNetworkProxySettings, useUpdateNetworkProxySettings } from '../../lib/queries'
import { isHostPort } from '../../lib/schemas/network'
import { parsePortList } from '../network/networkFormat'
import { SettingsToggleRow } from './SettingsToggleRow'

const fieldClass = 'flex flex-col gap-1 font-mono text-[11px] text-fg-dim'
const inputClass =
  'h-8 w-full rounded border border-border-strong bg-surface-1 px-2.5 font-mono text-xs text-fg outline-none transition-[border-color,box-shadow] duration-100 focus:border-accent focus:[box-shadow:var(--shadow-focus)] aria-invalid:border-err disabled:opacity-50'

export function NetworkProxySettingsForm() {
  const { data: settings } = useNetworkProxySettings()
  const update = useUpdateNetworkProxySettings()
  const disabled = !settings || update.isPending
  const portsId = useId()
  const [portsDraft, setPortsDraft] = useState('')
  const portsSaved = settings?.allowedPorts.join(', ') ?? ''
  const parsedPorts = parsePortList(portsDraft)

  useEffect(() => setPortsDraft(portsSaved), [portsSaved])

  const addressId = useId()
  const [addressDraft, setAddressDraft] = useState('')
  const addressSaved = settings?.publicAddress ?? ''
  const addressValid = addressDraft.trim() === '' || isHostPort(addressDraft.trim())

  useEffect(() => setAddressDraft(addressSaved), [addressSaved])

  const commitAddress = () => {
    const next = addressDraft.trim()
    if (!addressValid || next === addressSaved) return
    update.mutate({ publicAddress: next })
  }

  const commitPorts = () => {
    if (!parsedPorts || portsDraft === portsSaved) return
    update.mutate({ allowedPorts: parsedPorts })
  }

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <SettingsToggleRow
        title="Network proxy"
        description="Accept HTTPS CONNECT tunnels from agents and log one metadata row per tunnel. Requests get 403 while off."
        enabled={settings?.enabled ?? false}
        disabled={disabled}
        onToggle={() => settings && update.mutate({ enabled: !settings.enabled })}
      />
      <SettingsToggleRow
        title="Private destinations"
        description="Allow tunnels to loopback, LAN, link-local (cloud metadata) and CGNAT addresses. Keep off unless agents need them."
        enabled={settings?.allowPrivateDestinations ?? false}
        disabled={disabled}
        onToggle={() => settings && update.mutate({ allowPrivateDestinations: !settings.allowPrivateDestinations })}
      />
      <div className="grid gap-3 rounded border border-border bg-surface-2 p-3 sm:grid-cols-2 xl:col-span-2 xl:grid-cols-4">
        <label className={fieldClass} htmlFor={portsId}>
          <span className="font-semibold">Allowed ports</span>
          <span className="min-h-8 leading-relaxed text-fg-faint">Comma-separated. Saved on blur or Enter.</span>
          <input
            id={portsId}
            className={inputClass}
            value={portsDraft}
            disabled={disabled}
            aria-invalid={parsedPorts === null}
            onChange={(event) => setPortsDraft(event.target.value)}
            onBlur={commitPorts}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitPorts()
            }}
          />
        </label>
        <label className={fieldClass} htmlFor={addressId}>
          <span className="font-semibold">Proxy address</span>
          <span className="min-h-8 leading-relaxed text-fg-faint">
            host:port agents use, if not this page's host on :{settings?.listenPort ?? 'PORT'}.
          </span>
          <input
            id={addressId}
            className={inputClass}
            value={addressDraft}
            placeholder="auto"
            disabled={disabled}
            aria-invalid={!addressValid}
            onChange={(event) => setAddressDraft(event.target.value)}
            onBlur={commitAddress}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitAddress()
            }}
          />
        </label>
        <label className={fieldClass} htmlFor="network-idle-timeout">
          <span className="font-semibold">Idle timeout</span>
          <span className="min-h-8 leading-relaxed text-fg-faint">
            Close tunnels with no traffic in either direction.
          </span>
          <NumberInput
            id="network-idle-timeout"
            min={10}
            max={86_400}
            step={30}
            suffix="s"
            disabled={disabled}
            value={settings?.idleTimeoutSeconds ?? ''}
            onChange={(event) => {
              const next = Number(event.target.value)
              if (Number.isInteger(next) && next >= 10 && next <= 86_400) update.mutate({ idleTimeoutSeconds: next })
            }}
          />
        </label>
        <label className={fieldClass} htmlFor="network-retention-days">
          <span className="font-semibold">Retention</span>
          <span className="min-h-8 leading-relaxed text-fg-faint">
            Connection rows older than this are pruned hourly.
          </span>
          <NumberInput
            id="network-retention-days"
            min={1}
            max={3650}
            step={1}
            suffix="days"
            disabled={disabled}
            value={settings?.retentionDays ?? ''}
            onChange={(event) => {
              const next = Number(event.target.value)
              if (Number.isInteger(next) && next >= 1 && next <= 3650) update.mutate({ retentionDays: next })
            }}
          />
        </label>
      </div>
    </div>
  )
}
