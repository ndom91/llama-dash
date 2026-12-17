import type { ApiSystemStatus, ModelPricingStatus, SystemTelemetryLatest } from '../../lib/schemas/system'
import { MetaRow } from './MetaRow'
import { SystemPanel } from './SystemPanel'
import { formatBytesShort, formatUptime } from './systemMetrics'

function formatPricingStatus(pricing: ModelPricingStatus): string {
  switch (pricing.status) {
    case 'ready':
      return `ready · ${pricing.count.toLocaleString()} models`
    case 'unavailable':
      return `unavailable · ${pricing.reason}`
    default:
      return pricing.status
  }
}

function UpdateStatus({ update }: { update: ApiSystemStatus['runtime']['update'] }) {
  if (update.status === 'available') {
    const label = update.latest ? `update available · ${update.latest}` : 'update available'
    return update.url ? (
      <a className="text-accent hover:underline" href={update.url} target="_blank" rel="noreferrer">
        {label}
      </a>
    ) : (
      label
    )
  }
  if (update.status === 'current') return <span className="text-ok">current</span>
  if (update.status === 'error') return 'check failed'
  return 'unknown'
}

export function SystemRuntimePanel({
  status,
  latest,
}: {
  status: ApiSystemStatus
  latest: SystemTelemetryLatest | null
}) {
  const { runtime } = status
  return (
    <SystemPanel title="Runtime">
      <dl className="m-0">
        <MetaRow label="uptime" value={formatUptime(runtime.uptimeSec)} />
        <MetaRow label="node · commit" value={`${runtime.nodeVersion} · ${runtime.gitCommit.slice(0, 7)}`} />
        <MetaRow label="updates" value={<UpdateStatus update={runtime.update} />} />
        <MetaRow label="pricing" value={formatPricingStatus(runtime.pricing)} />
        {latest && (
          <MetaRow
            label="llama-dash process"
            value={`${latest.process.cpuPercent.toFixed(1)}% · ${formatBytesShort(latest.process.rssBytes)}`}
          />
        )}
      </dl>
    </SystemPanel>
  )
}
