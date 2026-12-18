import type { InferenceEfficiency } from '../lib/schemas/inference-efficiency'

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })

function Ratio({ label, fraction, detail }: { label: string; fraction: number; detail: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-2 gap-y-1">
      <dt>{label}</dt>
      <dd className="text-fg">{percent.format(fraction)}</dd>
      <dd className="col-span-2">
        <div aria-hidden className="mb-1 h-1 overflow-hidden rounded-sm bg-surface-3">
          <div className="h-full bg-accent" style={{ width: `${fraction * 100}%` }} />
        </div>
        <span className="text-fg-dim">{detail}</span>
      </dd>
    </div>
  )
}

export function EfficiencyMetrics({
  efficiency,
  decodeTokPerSec,
}: {
  efficiency?: InferenceEfficiency
  decodeTokPerSec?: number
}) {
  const { cache, draft } = efficiency ?? {}
  return (
    <dl className="m-0 grid gap-3 font-mono text-[11px] leading-[1.4] wrap-anywhere text-fg-muted tabular-nums">
      {cache && (
        <Ratio
          label="Prompt cache reuse"
          fraction={cache.reused / (cache.reused + cache.fresh)}
          detail={`${cache.reused.toLocaleString()} cached · ${cache.fresh.toLocaleString()} fresh tokens`}
        />
      )}
      {draft && (
        <Ratio
          label="Draft acceptance"
          fraction={draft.accepted / draft.proposed}
          detail={`${draft.accepted.toLocaleString()} of ${draft.proposed.toLocaleString()} draft tokens accepted`}
        />
      )}
      {decodeTokPerSec != null && (
        <div className="flex flex-wrap justify-between gap-2">
          <dt>Decode speed</dt>
          <dd className="text-fg">{decodeTokPerSec.toFixed(1)} tok/s</dd>
        </div>
      )}
    </dl>
  )
}
