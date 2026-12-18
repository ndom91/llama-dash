import { Tooltip } from '../../components/Tooltip'
import { formatBytes, formatCompactNumber } from '../../lib/format'
import { assignSeriesSteps, seriesVar } from '../../lib/series-color'
import { ContextSection } from './ContextSection'
import { type Anatomy, anatomyParts } from './analyzeRequestAnatomy'

const steps = assignSeriesSteps(anatomyParts)
const swatch = (part: string) => ({
  backgroundColor: seriesVar(steps.get(part) ?? 0),
  opacity: part === 'params' ? 0.45 : 1,
})

function sizeLabel(bytes: number, total: number) {
  return total >= 1024 && bytes >= 100 && bytes < 1024 ? `${(bytes / 1024).toFixed(1)} KB` : formatBytes(bytes)
}

function tokenLabel(value: number) {
  if (value < 100) return `≈${Math.max(1, Math.round(value))}`
  if (value < 10000) return `≈${(value / 1000).toFixed(1)}k`
  return `≈${formatCompactNumber(Math.round(value))}`
}

export function RequestAnatomy({ anatomy, promptTokens }: { anatomy: Anatomy; promptTokens: number | null }) {
  const { rows, totalBytes, promptBytes } = anatomy
  const known = promptTokens != null && promptTokens > 0
  const tokensPerByte = known ? promptTokens / promptBytes : 1 / 4
  const explanation = known
    ? 'Estimated from the share of prompt bytes and the reported input token count. Params are excluded.'
    : 'No input token count was reported. Estimates assume four bytes per token and exclude params.'

  return (
    <ContextSection title="Request anatomy" action={formatBytes(totalBytes)}>
      <div className="mb-3 flex h-2.5 gap-px bg-surface-3" aria-hidden>
        {rows.map(({ part, bytes }) => (
          <span key={part} className="min-w-px" style={{ flex: bytes, ...swatch(part) }} />
        ))}
      </div>
      <table className="w-full table-fixed text-left tabular-nums" aria-label="Request anatomy">
        <thead className="text-[9.5px] tracking-[.12em] text-fg-dim uppercase [&_th]:pb-1 [&_th]:font-normal">
          <tr>
            <th scope="col" className="pl-4.5">
              Part
            </th>
            <th scope="col" className="w-[70px]">
              Size
            </th>
            <th scope="col" className="w-[62px]">
              <Tooltip label={explanation} side="top" align="end">
                <button
                  type="button"
                  className="cursor-help tracking-[inherit] uppercase"
                  aria-label="Estimated tokens"
                >
                  ≈tok
                </button>
              </Tooltip>
            </th>
          </tr>
        </thead>
        <tbody className="leading-6">
          {rows.map(({ part, count, bytes }) => (
            <tr key={part}>
              <th scope="row" className="font-normal">
                <span className="mr-2.5 inline-block size-2" style={swatch(part)} aria-hidden />
                <span className="text-fg">{part}</span>
                {count != null && <span className="text-fg-dim"> {count}</span>}
              </th>
              <td>{sizeLabel(bytes, totalBytes)}</td>
              <td>{part !== 'params' && tokenLabel(bytes * tokensPerByte)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ContextSection>
  )
}
