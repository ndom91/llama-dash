import { useCallback, useEffect, useState } from 'react'
import { cn } from '../../lib/cn'
import type { SpeechSegment } from '../../lib/use-playground-speech'
import { PlaygroundSpeechPlaceholderPlayer } from './PlaygroundSpeechPlaceholderPlayer'
import { PlaygroundSpeechPreviewPlayer } from './PlaygroundSpeechPreviewPlayer'
import { formatSpeechClock } from './playgroundSpeechUtils'

type Props = {
  segments: SpeechSegment[]
  totalSegments: number
  status: 'generating' | 'complete' | 'cancelled' | 'error'
  /** Exact once every chunk has a measured duration, else an estimate. */
  totalAudioSec: number | null
  totalIsEstimate: boolean
  format: string
  onDownloadSegment: (segment: SpeechSegment) => void
}

/** Chunk bar plus a player that walks the rendered chunks in order. */
export function PlaygroundSpeechSegmentedPlayer({
  segments,
  totalSegments,
  status,
  totalAudioSec,
  totalIsEstimate,
  format,
  onDownloadSegment,
}: Props) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [autoPlay, setAutoPlay] = useState(() => status === 'generating')
  const [waitingForNext, setWaitingForNext] = useState(false)
  const activeSegment = segments.find((segment) => segment.index === activeIndex) ?? null

  useEffect(() => {
    if (segments.length === 0) setActiveIndex(0)
    else if (!segments.some((segment) => segment.index === activeIndex))
      setActiveIndex(segments[segments.length - 1].index)
  }, [activeIndex, segments])

  useEffect(() => {
    if (!waitingForNext || activeIndex + 1 >= segments.length) return
    setWaitingForNext(false)
    setAutoPlay(true)
    setActiveIndex(activeIndex + 1)
  }, [activeIndex, segments.length, waitingForNext])

  const advance = useCallback(() => {
    setActiveIndex((current) => {
      const next = current + 1
      if (next >= segments.length) {
        if (status === 'generating') setWaitingForNext(true)
        setAutoPlay(false)
        return current
      }
      setWaitingForNext(false)
      setAutoPlay(true)
      return next
    })
  }, [segments.length, status])

  const selectSegment = useCallback((index: number) => {
    setWaitingForNext(false)
    setAutoPlay(true)
    setActiveIndex(index)
  }, [])

  const totalLabel =
    totalAudioSec == null ? '--:--' : `${totalIsEstimate ? '~' : ''}${formatSpeechClock(totalAudioSec)}`
  // shortcut: chunks without a measured duration count as 0s in the offset, so the clock can lag until metadata loads.
  const clockOffsetSec = segments
    .filter((segment) => segment.index < activeIndex)
    .reduce((total, segment) => total + (segment.audioDurationSec ?? 0), 0)

  return (
    <div className="flex flex-col gap-2.5">
      <fieldset className="m-0 flex min-w-0 gap-[3px] border-0 p-0" aria-label="Article chunks">
        {Array.from({ length: totalSegments }, (_, index) => {
          const ready = index < segments.length
          const rendering = index === segments.length && status === 'generating'
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: chunks are fixed positional slots
              key={index}
              type="button"
              className="group flex h-3 min-w-0 flex-1 items-center disabled:cursor-default"
              disabled={!ready}
              onClick={() => selectSegment(index)}
              aria-label={chunkLabel(index, ready, rendering)}
              aria-current={ready && index === activeIndex ? 'true' : undefined}
            >
              <span
                className={cn(
                  'h-[3px] w-full rounded-sm transition-[background-color,height] duration-100',
                  ready && 'bg-accent group-hover:h-[5px]',
                  ready && index !== activeIndex && 'opacity-70',
                  rendering && 'bg-[repeating-linear-gradient(135deg,var(--accent)_0_3px,transparent_3px_6px)]',
                  !ready && !rendering && 'bg-surface-3',
                )}
              />
            </button>
          )
        })}
      </fieldset>

      {activeSegment ? (
        <PlaygroundSpeechPreviewPlayer
          key={activeSegment.audioUrl}
          src={activeSegment.audioUrl}
          durationHint={activeSegment.audioDurationSec}
          autoPlay={autoPlay}
          onEnded={advance}
          onDownload={() => onDownloadSegment(activeSegment)}
          clockOffsetSec={clockOffsetSec}
          totalLabel={totalLabel}
        />
      ) : (
        <PlaygroundSpeechPlaceholderPlayer totalLabel={totalLabel} format={format} />
      )}
    </div>
  )
}

function chunkLabel(index: number, ready: boolean, rendering: boolean) {
  if (ready) return `Play chunk ${index + 1}`
  if (rendering) return `Chunk ${index + 1} rendering`
  return `Chunk ${index + 1}`
}
