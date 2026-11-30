import { CopyButton } from '../../components/CopyButton'
import { Tooltip } from '../../components/Tooltip'
import type { TranscriptionVerbose } from '../../lib/use-playground-transcribe'

type Props = {
  transcript: string
  segments: NonNullable<TranscriptionVerbose['segments']>
}

/** Transcript card: a timed segment table for verbose output, else the raw text. */
export function PlaygroundTranscribeResult({ transcript, segments }: Props) {
  return (
    <div className="mx-auto mt-auto w-full max-w-[920px] overflow-hidden rounded border border-border bg-surface-1">
      {segments.length > 0 ? (
        segments.map((segment, index) => (
          <div
            key={segment.id != null ? `segment-${segment.id}` : `segment-${index}`}
            className="grid grid-cols-[130px_40px_minmax(0,1fr)] items-center gap-2 border-t border-border px-3 py-1 first:border-t-0"
          >
            <div className="mono text-[11px] whitespace-nowrap text-fg-dim">
              {formatOptionalTime(segment.start)} → {formatOptionalTime(segment.end)}
            </div>
            <div className="mono text-[11px] text-fg-muted">{getSegmentConfidence(segment) ?? '—'}</div>
            <div className="text-sm leading-[1.6] text-fg">{segment.text?.trim() ?? ''}</div>
          </div>
        ))
      ) : (
        <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap px-3 py-3 font-mono text-xs leading-[1.6] text-fg">
          {transcript}
        </pre>
      )}
      <div className="flex justify-end border-t border-border px-3 py-2.5">
        <Tooltip label="Copy">
          <CopyButton text={transcript} variant="icon" ariaLabel="Copy transcript" />
        </Tooltip>
      </div>
    </div>
  )
}

function formatOptionalTime(seconds: number | undefined) {
  return typeof seconds === 'number' ? formatSegmentTime(seconds) : '—'
}

export function formatSegmentTime(seconds: number) {
  const whole = Math.floor(seconds)
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  const hundredths = Math.floor((seconds - whole) * 100)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`
}

function getSegmentConfidence(segment: { avg_logprob?: number; words?: Array<{ probability?: number }> }) {
  if (segment.words && segment.words.length > 0) {
    const probs = segment.words
      .map((word) => word.probability)
      .filter((value): value is number => typeof value === 'number')
    if (probs.length > 0) return `${Math.round((probs.reduce((sum, value) => sum + value, 0) / probs.length) * 100)}%`
  }

  if (typeof segment.avg_logprob === 'number') {
    const approx = Math.exp(segment.avg_logprob)
    return `${Math.round(Math.max(0, Math.min(1, approx)) * 100)}%`
  }

  return null
}
