import { formatGpuPower } from '../../lib/gpu-summary'
import type { ApiSystemStatus, SystemTelemetryLatest } from '../../lib/schemas/system'
import { formatGiB, formatPercent, mibToBytes } from './systemMetrics'

export function SystemGpuDevices({
  status,
  latest,
}: {
  status: ApiSystemStatus
  latest: SystemTelemetryLatest | null
}) {
  const { gpu } = status
  const source = (value: 'backend' | 'local' | undefined) =>
    value === 'backend' ? status.inference.label : value === 'local' ? 'local' : 'waiting'
  const state = gpu.paused ? 'paused until a model loads' : gpu.available ? source(gpu.source) : 'unavailable'
  return (
    <section aria-label="Telemetry sources" className="px-6 pb-4 font-mono text-[11px] text-fg-dim max-md:px-4">
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <span>CPU &amp; RAM · {source(latest?.source)}</span>
        <span>GPU · {state}</span>
        {gpu.gpus.length > 1 && (
          <span className="text-fg-faint">Mean utilization · hottest sensor · total power and memory</span>
        )}
      </div>
      {gpu.gpus.length > 1 && (
        <div className="mt-2 divide-y divide-border border-t border-border tabular-nums">
          {gpu.gpus.map((card, i) => (
            <div
              key={card.id ?? card.index}
              className="grid grid-cols-[1fr_auto_1fr] gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_auto_5rem_4rem_7rem] sm:text-right"
            >
              <span className="min-w-0 text-left break-words text-fg max-sm:col-span-3">
                GPU {i + 1} · {card.name}
              </span>
              <span className="max-sm:col-span-3">
                {card.memoryUsedMiB == null ? '—' : formatGiB(mibToBytes(card.memoryUsedMiB))} /{' '}
                {card.memoryTotalMiB == null ? '—' : formatGiB(mibToBytes(card.memoryTotalMiB))} GiB
              </span>
              <span>{card.utilizationPercent == null ? '—' : formatPercent(card.utilizationPercent)}</span>
              <span>{card.temperatureC == null ? '—' : `${card.temperatureC}°C`}</span>
              <span className="text-right">{formatGpuPower(card)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
