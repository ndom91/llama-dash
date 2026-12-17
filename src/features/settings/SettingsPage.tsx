import { Checkbox } from '../../components/Checkbox'
import { ChartColumnStacked, Database, KeyRound, Monitor, Network, ShieldCheck, Trash2 } from 'lucide-react'
import { useLocation } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { NumberInput } from '../../components/NumberInput'
import { PageHeader } from '../../components/PageHeader'
import { ThemeToggle } from '../../components/ThemeToggle'
import { authClient } from '../../lib/auth-client'
import { cn } from '../../lib/cn'
import {
  useCompactDatabase,
  usePrivacySettings,
  usePruneRequestLogs,
  useUpdatePrivacySettings,
} from '../../lib/queries'
import { useColorTheme } from '../../lib/use-color-theme'
import { NetworkProxySettingsForm } from './NetworkProxySettingsForm'
import { SettingsNumberInput } from './SettingsNumberInput'
import { SettingsToggleRow } from './SettingsToggleRow'
import { UsagePanelSettingsForm } from './UsagePanelSettingsForm'

function SettingsPanel({
  id,
  title,
  subtitle,
  children,
  bodyClassName,
}: {
  id?: string
  title: string
  subtitle: string
  children: React.ReactNode
  bodyClassName?: string
}) {
  return (
    <section id={id} className="panel shrink-0 !rounded-none !border-x-0 border-t-1 first:border-t-0 !bg-surface-1">
      <div className="panel-head bg-transparent px-6 max-md:px-4">
        <span className="panel-title">{title}</span>
        <span className="panel-sub">· {subtitle}</span>
      </div>
      <div className={cn('px-6 py-5 max-md:px-4', bodyClassName)}>{children}</div>
    </section>
  )
}

export function SettingsPage() {
  const colorTheme = useColorTheme()
  const privacySettings = usePrivacySettings()
  const updatePrivacySettings = useUpdatePrivacySettings()
  const pruneRequestLogs = usePruneRequestLogs()
  const compactDatabase = useCompactDatabase()
  const passkeys = authClient.useListPasskeys()
  const [passkeyName, setPasskeyName] = useState('')
  const [passkeyPending, setPasskeyPending] = useState(false)
  const [passkeyError, setPasskeyError] = useState<string | null>(null)
  const activeTheme = colorTheme.themes.find((theme) => theme.id === colorTheme.themeId) ?? colorTheme.themes[0]
  const privacy = privacySettings.data
  const isPrivacyMutating = updatePrivacySettings.isPending
  const isMaintenanceMutating = pruneRequestLogs.isPending || compactDatabase.isPending
  const hash = useLocation({ select: (location) => location.hash })
  const sectionsAboveLoaded = !privacySettings.isPending && !passkeys.isPending

  // The router's hash scroll can run before this page mounts behind the auth shell,
  // so scroll here once the panels above have loaded and their height is final.
  useEffect(() => {
    if (!hash || !sectionsAboveLoaded) return
    document.getElementById(hash)?.scrollIntoView({ block: 'start' })
  }, [hash, sectionsAboveLoaded])

  async function addPasskey() {
    setPasskeyError(null)
    setPasskeyPending(true)
    const result = await authClient.passkey.addPasskey({ name: passkeyName.trim() || undefined })
    setPasskeyPending(false)
    if (result.error) {
      setPasskeyError(result.error.message || 'Failed to add passkey')
      return
    }
    setPasskeyName('')
  }

  async function deletePasskey(id: string) {
    setPasskeyError(null)
    const result = await authClient.$fetch('/passkey/delete-passkey', { method: 'POST', body: { id } })
    if (result.error) setPasskeyError(result.error.message || 'Failed to delete passkey')
  }

  return (
    <div className="content overflow-hidden">
      <div className="page h-full min-h-0 px-0">
        <PageHeader
          kicker="cfg · settings"
          title="Settings"
          subtitle="application preferences and global proxy defaults"
          variant="integrated"
        />

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-16">
          <SettingsPanel title="Appearance" subtitle="theme and display mode">
            <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
              <div className="flex flex-col flex-1 items-stretch">
                <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint">
                  <Monitor className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Active theme
                </div>
                <div className="font-mono text-lg font-semibold text-accent">{activeTheme.name}</div>
                <div className="mt-1 font-mono text-xs text-fg-dim">Accent and semantic status colors.</div>
                <div className="mt-4 space-y-2 flex-1 flex flex-col justify-end">
                  <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-fg-faint">mode</div>
                  <ThemeToggle />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {colorTheme.themes.map((theme) => {
                  const selected = theme.id === colorTheme.themeId
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      className={cn(
                        'group min-h-20 cursor-pointer rounded border border-border bg-surface-2 p-3 text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-border-strong hover:bg-surface-3',
                        selected && 'border-accent shadow-[inset_2px_0_0_var(--accent)]',
                      )}
                      onClick={() => colorTheme.select(theme.id)}
                    >
                      <div className="mb-3 flex items-center gap-1.5">
                        {(['300', '500', '700'] as const).map((step) => (
                          <span
                            key={step}
                            className="size-3 rounded-pill border border-border"
                            style={{ background: theme.accent[step] }}
                          />
                        ))}
                      </div>
                      <div className="font-mono text-xs font-semibold text-fg">{theme.name}</div>
                      <div className="mt-1 font-mono text-[10px] text-fg-faint">
                        {selected ? 'selected' : 'available'}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </SettingsPanel>

          <SettingsPanel title="Security" subtitle="dashboard passkeys" bodyClassName="pb-10">
            <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
              <div>
                <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint">
                  <KeyRound className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Passkeys
                </div>
                <div className="font-mono text-lg font-semibold text-fg">Passwordless sign-in</div>
                <div className="mt-1 font-mono text-xs leading-relaxed text-fg-dim">
                  Register a passkey after signing in, then use biometrics, a device PIN, or a hardware key on the login
                  page.
                </div>
              </div>

              <div className="grid gap-3">
                <div className="rounded border border-border bg-surface-2 p-3">
                  <label className="block font-mono text-xs font-semibold text-fg" htmlFor="passkey-name">
                    New passkey
                  </label>
                  <div className="mt-2 flex gap-2 max-sm:flex-col">
                    <input
                      id="passkey-name"
                      value={passkeyName}
                      onChange={(event) => setPasskeyName(event.currentTarget.value)}
                      placeholder="This device"
                      className="h-9 min-w-0 flex-1 rounded border border-border bg-surface-3 px-3 font-mono text-xs text-fg outline-none transition-colors focus:border-accent"
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={passkeyPending}
                      onClick={addPasskey}
                    >
                      {passkeyPending ? 'Waiting...' : 'Add passkey'}
                    </button>
                  </div>
                  {passkeyError ? <div className="mt-3 err-banner">{passkeyError}</div> : null}
                </div>

                <div className="grid gap-2">
                  {(passkeys.data ?? []).length === 0 ? (
                    <div className="rounded border border-dashed border-border bg-surface-2 p-3 font-mono text-xs text-fg-dim">
                      No passkeys registered.
                    </div>
                  ) : (
                    (passkeys.data ?? []).map((passkey) => (
                      <div
                        key={passkey.id}
                        className="flex items-center gap-3 rounded border border-border bg-surface-2 p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-xs font-semibold text-fg">
                            {passkey.name || 'Unnamed passkey'}
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-fg-dim">
                            {passkey.deviceType} · {passkey.backedUp ? 'synced' : 'device-bound'}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => deletePasskey(passkey.id)}
                          aria-label={`Delete ${passkey.name || 'passkey'}`}
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </SettingsPanel>

          <SettingsPanel title="Logging & Privacy" subtitle="global proxy capture policy">
            <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
              <div>
                <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint">
                  <ShieldCheck className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Capture policy
                </div>
                <div className="font-mono text-lg font-semibold text-fg">Request logs</div>
                <div className="mt-1 font-mono text-xs leading-relaxed text-fg-dim">
                  Controls what prompt and response payloads are retained after proxy requests complete.
                </div>
              </div>

              <div className="grid gap-3 xl:grid-cols-3">
                <SettingsToggleRow
                  title="Request bodies"
                  description="Store forwarded request payloads for request detail inspection. Disable to avoid retaining prompts."
                  enabled={privacy?.captureRequestBodies ?? false}
                  disabled={!privacy || isPrivacyMutating}
                  onToggle={() =>
                    privacy && updatePrivacySettings.mutate({ captureRequestBodies: !privacy.captureRequestBodies })
                  }
                />
                <SettingsToggleRow
                  title="Response bodies"
                  description="Store upstream response payloads for debugging. Token usage scanning continues even when disabled."
                  enabled={privacy?.captureResponseBodies ?? false}
                  disabled={!privacy || isPrivacyMutating}
                  onToggle={() =>
                    privacy && updatePrivacySettings.mutate({ captureResponseBodies: !privacy.captureResponseBodies })
                  }
                />
                <SettingsToggleRow
                  title="MCP success bodies"
                  description="Persist request and response bodies for successful MCP relay calls. Disabled by default to reduce DB growth."
                  enabled={privacy?.mcpRelayPersistSuccessBodies ?? false}
                  disabled={!privacy || isPrivacyMutating}
                  onToggle={() =>
                    privacy &&
                    updatePrivacySettings.mutate({
                      mcpRelayPersistSuccessBodies: !privacy.mcpRelayPersistSuccessBodies,
                    })
                  }
                />
                <div className="flex flex-col gap-2 rounded border border-border bg-surface-2 p-3 xl:col-span-3">
                  <div className="font-mono text-xs font-semibold text-fg">Max stored body bytes</div>
                  <span className="font-mono text-[11px] leading-relaxed text-fg-dim">
                    Full bodies are stored by default. Set a limit to truncate persisted bodies, or 0 to store no body
                    text.
                  </span>
                  <label className="flex items-center gap-2 font-mono text-xs text-fg-dim">
                    <Checkbox
                      checked={privacy?.maxStoredBodyBytes == null}
                      disabled={!privacy || isPrivacyMutating}
                      onChange={(event) =>
                        updatePrivacySettings.mutate({ maxStoredBodyBytes: event.target.checked ? null : 32 * 1024 })
                      }
                    />
                    Store full bodies
                  </label>
                  {privacy?.maxStoredBodyBytes != null ? (
                    <NumberInput
                      id="max-stored-body-bytes"
                      aria-label="Max stored body bytes"
                      min={0}
                      max={1024 * 1024}
                      step={1024}
                      disabled={!privacy || isPrivacyMutating}
                      className="max-w-48"
                      value={privacy.maxStoredBodyBytes}
                      onChange={(event) => {
                        const value = Number(event.target.value)
                        if (!Number.isFinite(value) || value < 0) return
                        updatePrivacySettings.mutate({ maxStoredBodyBytes: value })
                      }}
                    />
                  ) : null}
                </div>
                <div className="grid gap-3 rounded border border-border bg-surface-2 p-3 xl:col-span-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <div className="flex items-center gap-2 font-mono text-xs font-semibold text-fg">
                      <Database className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Retention
                    </div>
                    <div className="mt-1 font-mono text-[11px] leading-relaxed text-fg-dim">
                      Automatic pruning runs hourly. Use the buttons to apply retention immediately or reclaim disk
                      after deletes.
                    </div>
                  </div>
                  <RetentionInput
                    id="full-body-retention-days"
                    label="Full captures"
                    description="After this age, shorten each stored body to the preview size."
                    value={privacy?.fullBodyRetentionDays ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ fullBodyRetentionDays: value })}
                  />
                  <RetentionInput
                    id="preview-size"
                    label="Preview size per body"
                    description="Limit each older request and response separately, before compression."
                    max={1024}
                    suffix="KiB"
                    value={privacy?.previewKiB ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ previewKiB: value })}
                  />
                  <RetentionInput
                    id="body-retention-days"
                    label="Delete bodies and headers"
                    description={
                      privacy && privacy.bodyRetentionDays <= privacy.fullBodyRetentionDays
                        ? 'Previews are off. Set this above Full captures to keep previews.'
                        : 'Total age from request start, including the full capture period.'
                    }
                    value={privacy?.bodyRetentionDays ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ bodyRetentionDays: value })}
                  />
                  <RetentionInput
                    id="request-log-retention-days"
                    label="Inference rows"
                    description="Delete inference details and any remaining captures. Daily usage totals survive."
                    min={2}
                    value={privacy?.requestLogRetentionDays ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ requestLogRetentionDays: value })}
                  />
                  <RetentionInput
                    id="mcp-success-retention-days"
                    label="MCP success rows"
                    description="Delete successful MCP relay rows after this many days."
                    value={privacy?.mcpRelaySuccessRetentionDays ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ mcpRelaySuccessRetentionDays: value })}
                  />
                  <RetentionInput
                    id="mcp-error-retention-days"
                    label="MCP error rows"
                    description="Keep failed MCP relay rows longer for investigation."
                    value={privacy?.mcpRelayErrorRetentionDays ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ mcpRelayErrorRetentionDays: value })}
                  />
                  <RetentionInput
                    id="payload-budget"
                    label="Payload budget"
                    description="Stored headers and bodies after compression. Above this limit, remove oldest successful captures first, then failures. Metadata stays."
                    suffix="GiB"
                    value={privacy?.payloadBudgetGiB ?? ''}
                    disabled={!privacy || isPrivacyMutating}
                    onChange={(value) => updatePrivacySettings.mutate({ payloadBudgetGiB: value })}
                  />
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={isMaintenanceMutating}
                      onClick={() => pruneRequestLogs.mutate()}
                    >
                      Apply retention now
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={isMaintenanceMutating}
                      onClick={compactDatabase.confirmCompact}
                    >
                      Compact database
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </SettingsPanel>

          <SettingsPanel id="network-proxy" title="Network proxy" subtitle="agent HTTPS_PROXY egress logging">
            <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
              <div>
                <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint">
                  <Network className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Forward proxy
                </div>
                <div className="font-mono text-lg font-semibold text-fg">CONNECT tunnels</div>
                <div className="mt-1 font-mono text-xs leading-relaxed text-fg-dim">
                  Metadata only: host, port, key, bytes and timing. Tunnel contents stay encrypted and are never read.
                </div>
              </div>
              <NetworkProxySettingsForm />
            </div>
          </SettingsPanel>

          <SettingsPanel id="usage" title="Usage" subtitle="usage page breakdowns">
            <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
              <div>
                <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-fg-faint">
                  <ChartColumnStacked className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Usage page
                </div>
                <div className="font-mono text-lg font-semibold text-fg">Breakdowns</div>
                <div className="mt-1 font-mono text-xs leading-relaxed text-fg-dim">
                  Pick the dimension each panel under the tokens-per-day chart breaks usage down by.
                </div>
              </div>
              <UsagePanelSettingsForm />
            </div>
          </SettingsPanel>
        </div>
      </div>
    </div>
  )
}

function RetentionInput({
  id,
  label,
  description,
  value,
  disabled,
  min = 1,
  suffix = 'days',
  max = 3650,
  onChange,
}: {
  id: string
  label: string
  description: string
  value: number | ''
  disabled?: boolean
  min?: number
  suffix?: string
  max?: number
  onChange: (value: number) => void
}) {
  return (
    <label className="flex flex-col gap-1 font-mono text-[11px] text-fg-dim" htmlFor={id}>
      <span className="font-semibold text-fg-dim">{label}</span>
      <span className="min-h-8 leading-relaxed text-fg-faint">{description}</span>
      <SettingsNumberInput
        id={id}
        min={min}
        max={max}
        buttonStep={1}
        suffix={suffix}
        disabled={disabled ?? false}
        value={value === '' ? undefined : value}
        onSave={onChange}
      />
    </label>
  )
}
