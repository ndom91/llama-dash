import { useElapsedMs } from '../../lib/use-elapsed'
import { PlaygroundSpeechCardHeader } from './PlaygroundSpeechCardHeader'
import { PlaygroundSpeechPlaceholderPlayer } from './PlaygroundSpeechPlaceholderPlayer'
import { PlaygroundSpeechProgressLine } from './PlaygroundSpeechProgressLine'
import { formatSpeechClock, formatSpeechClockShort } from './playgroundSpeechUtils'

type Props = {
  input: string
  voice: string
  startedAt: number
  estimatedAudioSec: number
  realtimeFactor: number
  format: string
  onStop: () => void
}

/** Feed placeholder for a text render that has not returned audio yet. */
export function PlaygroundSpeechPendingCard({
  input,
  voice,
  startedAt,
  estimatedAudioSec,
  realtimeFactor,
  format,
  onStop,
}: Props) {
  const elapsedSec = useElapsedMs(startedAt) / 1000
  return (
    <div className="relative flex flex-col gap-3 overflow-hidden rounded border border-border bg-surface-1 p-3.5">
      <PlaygroundSpeechProgressLine progress={estimateRenderProgress(elapsedSec, estimatedAudioSec, realtimeFactor)} />
      <PlaygroundSpeechCardHeader
        label="rendering"
        meta={[`${voice} · ~${formatSpeechClockShort(estimatedAudioSec)}`, `${elapsedSec.toFixed(1)} s elapsed`]}
        action="stop"
        onAction={onStop}
      />
      <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.6] text-fg-dim">{input}</div>
      <PlaygroundSpeechPlaceholderPlayer totalLabel={`~${formatSpeechClock(estimatedAudioSec)}`} format={format} />
    </div>
  )
}

/** Elapsed share of the expected render time, held below 100% until audio arrives. */
export function estimateRenderProgress(elapsedSec: number, estimatedAudioSec: number, realtimeFactor: number) {
  const expectedRenderSec = estimatedAudioSec / Math.max(realtimeFactor, 0.1)
  return expectedRenderSec > 0 ? Math.min(elapsedSec / expectedRenderSec, 0.95) : 0
}
