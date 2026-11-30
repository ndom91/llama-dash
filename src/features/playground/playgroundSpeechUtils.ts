export function formatSpeechClock(seconds: number) {
  const whole = Math.floor(seconds)
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  const tenths = Math.floor((seconds - whole) * 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`
}

/** `mm:ss` without tenths, for totals and estimates. */
export function formatSpeechClockShort(seconds: number) {
  return formatSpeechClock(seconds).slice(0, -2)
}

export function buildSpeechFilename(input: string, createdAt: number, audioUrl = '') {
  const base =
    input
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 5)
      .join('-') || 'speech'

  const date = new Date(Number.isFinite(createdAt) ? createdAt : Date.now())
  const stamp = Number.isFinite(date.getTime())
    ? date.toISOString().replace(/[-:]/g, '').slice(0, 15)
    : new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)

  const format = audioFormatFromUrl(audioUrl)
  return `${base}_${stamp}.${format === 'audio' ? 'mp3' : format}`
}

export function audioFormatFromUrl(audioUrl: string) {
  const mime = /^data:audio\/([\w.+-]+)/.exec(audioUrl)?.[1] ?? ''
  if (mime === 'mpeg' || mime === 'mp3') return 'mp3'
  if (mime === 'wav' || mime === 'x-wav' || mime === 'wave') return 'wav'
  if (mime === 'ogg' || mime === 'opus') return 'opus'
  if (mime === 'flac' || mime === 'x-flac') return 'flac'
  return mime ? 'audio' : 'mp3'
}

/** `1m 52s` style runtime for article totals and elapsed render time. */
export function formatRuntime(seconds: number) {
  const totalSeconds = Math.max(0, Math.round(seconds))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remainingSeconds = totalSeconds % 60
  if (hours > 0) return `${hours}h ${minutes}m ${remainingSeconds}s`
  if (minutes > 0) return `${minutes}m ${remainingSeconds}s`
  return `${remainingSeconds}s`
}

/** `~8s` under a minute, `~13m` above it. */
export function formatAudioEstimate(seconds: number) {
  return seconds < 60 ? `~${Math.max(1, Math.round(seconds))}s` : `~${Math.round(seconds / 60)}m`
}

export const FALLBACK_CHARS_PER_SEC = 15

type MeasuredEntry = {
  input: string
  model?: string
  renderMs: number | null
  audioDurationSec: number | null
  totalSegments?: number
}

/** Chars of input per second of audio, and audio seconds per render second, from finished renders of `model`. */
export function measureSpeechRates(entries: MeasuredEntry[], model: string) {
  let chars = 0
  let audioSec = 0
  let renderSec = 0
  for (const entry of entries) {
    if (entry.model !== model || entry.totalSegments != null) continue
    if (!entry.audioDurationSec || !entry.renderMs) continue
    chars += entry.input.length
    audioSec += entry.audioDurationSec
    renderSec += entry.renderMs / 1000
  }
  return {
    charsPerSec: audioSec > 0 ? chars / audioSec : FALLBACK_CHARS_PER_SEC,
    realtimeFactor: renderSec > 0 ? audioSec / renderSec : 1,
  }
}

export function buildWaveformPeaks(buffer: AudioBuffer, bars: number) {
  const channel = buffer.getChannelData(0)
  const blockSize = Math.floor(channel.length / bars)
  const peaks: Array<number> = []
  let max = 0

  for (let i = 0; i < bars; i++) {
    let sum = 0
    const start = i * blockSize
    const end = Math.min(start + blockSize, channel.length)
    for (let j = start; j < end; j++) sum = Math.max(sum, Math.abs(channel[j]))
    peaks.push(sum)
    max = Math.max(max, sum)
  }

  const normalized = max > 0 ? peaks.map((value) => value / max) : peaks.map(() => 0.1)
  return normalized.map((value, index) => ({
    id: `peak-${index}-${Math.round(value * 1000)}`,
    index,
    value,
  }))
}

export function getUrlHost(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, '')
  } catch {
    return 'article'
  }
}
