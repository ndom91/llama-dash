import { Download, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Tooltip } from '../../components/Tooltip'
import { cn } from '../../lib/cn'
import { audioFormatFromUrl, buildWaveformPeaks, formatSpeechClock } from './playgroundSpeechUtils'

const WAVEFORM_BAR_WIDTH = 4
const WAVEFORM_BAR_GAP = 3
const WAVEFORM_SIDE_PADDING = 16

type Props = {
  src: string
  durationHint: number | null
  onDownload: () => void
  autoPlay?: boolean
  onEnded?: () => void
  /** Article chunks show the clock across the whole article, not the chunk. */
  clockOffsetSec?: number
  totalLabel?: string
  /** Overrides the format read from a data: URL (blob: URLs carry none). */
  format?: string
  /** Wall-clock ms when this audio started playing elsewhere (realtime Web Audio); the player mirrors that playback. */
  liveStartedAt?: number | null
  /** Stops the external playback; called when the user takes over the player. */
  onStopLive?: () => void
  /** More audio is still arriving, so reaching the current end does not end live playback. */
  streaming?: boolean
}

export function PlaygroundSpeechPreviewPlayer({
  src,
  durationHint,
  onDownload,
  autoPlay = false,
  onEnded,
  clockOffsetSec = 0,
  totalLabel,
  format: formatOverride,
  liveStartedAt = null,
  onStopLive,
  streaming = false,
}: Props) {
  const format = formatOverride ?? audioFormatFromUrl(src)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const waveformRef = useRef<HTMLDivElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const onEndedRef = useRef(onEnded)
  const [duration, setDuration] = useState(durationHint ?? 0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null)
  const [waveformWidth, setWaveformWidth] = useState(0)
  const [liveDone, setLiveDone] = useState(false)
  const live = liveStartedAt != null && !liveDone
  const showPlaying = isPlaying || live

  // The hint often arrives after autoplay has started (duration is measured
  // asynchronously), so only adopt it; playback state is owned by the <audio>
  // events. Callers remount the player per src, except a streaming realtime reply whose src grows in place.
  useEffect(() => {
    if (durationHint != null) setDuration(durationHint)
  }, [durationHint])

  useEffect(() => {
    const node = waveformRef.current
    if (!node) return

    const updateWidth = () => setWaveformWidth(node.clientWidth)
    updateWidth()

    const observer = new ResizeObserver(updateWidth)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let cancelled = false

    async function decodeWaveform() {
      let ctx: AudioContext | null = null
      try {
        const res = await fetch(src)
        const buffer = await res.arrayBuffer()
        const AudioCtx =
          window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!AudioCtx) return
        ctx = new AudioCtx()
        const decoded = await ctx.decodeAudioData(buffer.slice(0))
        if (cancelled) return
        setBuffer(decoded)
        if (!durationHint && Number.isFinite(decoded.duration)) setDuration(decoded.duration)
      } catch {
        if (!cancelled) setBuffer(null)
      } finally {
        void ctx?.close()
      }
    }

    void decodeWaveform()
    return () => {
      cancelled = true
    }
  }, [src, durationHint])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const sync = () => setCurrentTime(audio.currentTime)
    const onLoaded = () => {
      if (Number.isFinite(audio.duration)) setDuration(audio.duration)
    }
    const onPlay = () => setIsPlaying(true)
    const onPause = () => setIsPlaying(false)
    const onEnded = () => {
      setIsPlaying(false)
      setCurrentTime(audio.duration || 0)
      onEndedRef.current?.()
    }

    audio.addEventListener('loadedmetadata', onLoaded)
    audio.addEventListener('timeupdate', sync)
    audio.addEventListener('play', onPlay)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)

    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('timeupdate', sync)
      audio.removeEventListener('play', onPlay)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
    }
  }, [])

  useEffect(() => {
    onEndedRef.current = onEnded
  }, [onEnded])

  // biome-ignore lint/correctness/useExhaustiveDependencies: autoplay again whenever a new src loads
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !autoPlay) return
    audio.play().catch(() => {})
  }, [autoPlay, src])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !isPlaying) return

    const tick = () => {
      setCurrentTime(audio.currentTime)
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)

    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
    }
  }, [isPlaying])

  // shortcut: progress follows wall-clock time, so a playback underrun makes it run slightly ahead of the audio.
  useEffect(() => {
    if (!live || liveStartedAt == null) return
    let raf = 0
    const tick = () => {
      const elapsed = Math.max(0, (Date.now() - liveStartedAt) / 1000)
      if (streaming) {
        setCurrentTime(duration > 0 ? Math.min(elapsed, duration) : elapsed)
        raf = requestAnimationFrame(tick)
        return
      }
      if (duration > 0 && elapsed >= duration) {
        setCurrentTime(duration)
        setLiveDone(true)
        return
      }
      setCurrentTime(elapsed)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [live, liveStartedAt, duration, streaming])

  // Taking over the player stops the mirrored playback so the two never overlap.
  const takeOver = useCallback(() => {
    if (!live) return false
    setLiveDone(true)
    onStopLive?.()
    return true
  }, [live, onStopLive])

  const barCount = waveformBarCount(waveformWidth)

  const peaks = useMemo(() => {
    if (!buffer) return []
    return buildWaveformPeaks(buffer, barCount)
  }, [buffer, barCount])

  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0
  const activeBars = Math.round(progress * peaks.length)

  const seekToClientX = useCallback(
    (clientX: number) => {
      const audio = audioRef.current
      const node = waveformRef.current
      if (!audio || !node || duration <= 0) return
      takeOver()
      const rect = node.getBoundingClientRect()
      const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1)
      audio.currentTime = ratio * duration
      setCurrentTime(audio.currentTime)
    },
    [duration, takeOver],
  )

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      seekToClientX(e.clientX)
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    [seekToClientX],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.buttons & 1) !== 1) return
      seekToClientX(e.clientX)
    },
    [seekToClientX],
  )

  const togglePlayback = useCallback(async () => {
    const audio = audioRef.current
    if (!audio || takeOver()) return
    if (audio.paused) await audio.play()
    else audio.pause()
  }, [takeOver])

  return (
    <div className="rounded border border-border bg-surface-1 p-2.5">
      {/* biome-ignore lint/a11y/useMediaCaption: generated speech preview has no caption source */}
      <audio ref={audioRef} src={src} preload="metadata" className="sr-only" />
      <div className="flex flex-row items-center gap-3">
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-on shadow-[0_0_18px_color-mix(in_srgb,var(--accent)_20%,transparent)] transition-[opacity,transform] duration-100 hover:opacity-90 active:scale-[0.96]"
          onClick={togglePlayback}
          aria-label={showPlaying ? 'Pause' : 'Play'}
        >
          {showPlaying ? (
            <Pause className="size-3.5 shrink-0" strokeWidth={2.5} />
          ) : (
            <Play className="size-3.5 shrink-0" strokeWidth={2.5} />
          )}
        </button>

        <span className="mono min-w-[6.5rem] text-[11px] text-fg-dim">
          {formatSpeechClock(clockOffsetSec + currentTime)} / {totalLabel ?? formatSpeechClock(duration || 0)}
        </span>

        <div
          ref={waveformRef}
          className="relative grid h-16 min-w-0 flex-1 cursor-pointer items-center gap-[3px] overflow-hidden rounded border border-border bg-surface-0 px-2 py-2 outline-none transition-[border-color,background-color] duration-100 hover:border-accent/60 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
          style={{ gridTemplateColumns: peaks.length > 0 ? `repeat(${peaks.length}, minmax(0, 1fr))` : undefined }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          role="slider"
          tabIndex={0}
          aria-label="Audio timeline"
          aria-valuemin={0}
          aria-valuemax={duration || 0}
          aria-valuenow={currentTime}
          onKeyDown={(e) => {
            const audio = audioRef.current
            if (!audio || duration <= 0) return
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') takeOver()
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              audio.currentTime = Math.max(0, audio.currentTime - 2)
              setCurrentTime(audio.currentTime)
            }
            if (e.key === 'ArrowRight') {
              e.preventDefault()
              audio.currentTime = Math.min(duration, audio.currentTime + 2)
              setCurrentTime(audio.currentTime)
            }
          }}
        >
          {peaks.map((peak) => (
            <span
              key={peak.id}
              className={cn('justify-self-center', peak.index < activeBars ? 'bg-accent' : 'bg-fg-faint/35')}
              style={{ height: `${Math.max(8, peak.value * 48)}px`, width: '4px', borderRadius: '9999px' }}
            />
          ))}
          <span
            className="pointer-events-none absolute top-1.5 bottom-1.5 w-px bg-white/80 shadow-[0_0_8px_rgba(255,255,255,0.55)]"
            style={{ left: `${progress * 100}%` }}
          />
        </div>

        <Tooltip label="Download">
          <button
            type="button"
            className="flex h-7 shrink-0 items-center gap-1 rounded-sm bg-surface-2 px-2 font-mono text-[10px] text-fg-dim transition-[background-color,color,transform] duration-100 hover:bg-surface-3 hover:text-fg active:scale-[0.96]"
            onClick={onDownload}
            aria-label="Download audio"
          >
            {format}
            <Download className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}

function waveformBarCount(waveformWidth: number): number {
  const usableWidth = Math.max(waveformWidth - WAVEFORM_SIDE_PADDING, 0)
  const barSpan = WAVEFORM_BAR_WIDTH + WAVEFORM_BAR_GAP
  if (usableWidth <= 0) return 48
  return Math.max(1, Math.floor((usableWidth + WAVEFORM_BAR_GAP) / barSpan))
}
