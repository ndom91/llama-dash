import { useElapsedMs } from '../../lib/use-elapsed'
import type { SpeechEntry } from '../../lib/use-playground-speech'
import { PlaygroundCardHeader } from './PlaygroundCardHeader'
import { PlaygroundSpeechPreviewPlayer } from './PlaygroundSpeechPreviewPlayer'
import { PlaygroundSpeechSegmentedPlayer } from './PlaygroundSpeechSegmentedPlayer'
import {
  buildSpeechFilename,
  formatRuntime,
  formatSpeechClock,
  formatSpeechClockShort,
  getUrlHost,
} from './playgroundSpeechUtils'

type Props = {
  entry: SpeechEntry
  charsPerSec: number
  format: string
  onRemove: () => void
  onStop: () => void
}

export function PlaygroundSpeechEntryCard({ entry, charsPerSec, format, onRemove, onStop }: Props) {
  const reading = entry.status === 'generating'
  const elapsedMs = useElapsedMs(reading ? (entry.createdAt ?? null) : null, 1000)
  const article = entry.source?.type === 'article' ? entry.source : null
  const createdAt = entry.createdAt ?? Date.now()
  const modelMeta = entry.model ? [entry.model] : []
  const renderTiming = [
    entry.renderMs != null ? `${(entry.renderMs / 1000).toFixed(1)} s render` : '— render',
    entry.renderMs && entry.audioDurationSec
      ? `${(entry.audioDurationSec / (entry.renderMs / 1000)).toFixed(1)}× real-time`
      : '— real-time',
  ].join(' · ')

  if (entry.totalSegments != null) {
    const segments = entry.segments ?? []
    const complete = entry.status === 'complete' && entry.audioDurationSec != null
    const totalAudioSec = complete ? entry.audioDurationSec : entry.input.length / charsPerSec
    const totalLabel = `${complete ? '' : '~'}${formatSpeechClockShort(totalAudioSec ?? 0)}`
    const chunkLabel = reading
      ? `chunk ${Math.min(segments.length + 1, entry.totalSegments)} / ${entry.totalSegments} · ${formatRuntime(elapsedMs / 1000)} elapsed`
      : `${segments.length} / ${entry.totalSegments} chunks · ${renderTiming}`
    const host = article ? getUrlHost(article.finalUrl) : null

    return (
      <div className="flex flex-col gap-3 rounded border border-border bg-surface-1 p-3.5">
        <PlaygroundCardHeader
          label={
            entry.status && entry.status !== 'complete' ? `article · ${reading ? 'reading' : entry.status}` : 'article'
          }
          meta={[...modelMeta, `${entry.voice} · ${totalLabel}`, chunkLabel]}
          action={reading ? 'stop' : 'remove'}
          onAction={reading ? onStop : onRemove}
        />
        {article ? (
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="truncate text-sm font-semibold text-fg">{article.title ?? host}</span>
            <span className="shrink-0 font-mono text-[11px] text-fg-dim">
              {article.siteName ?? host} · {article.wordCount.toLocaleString()} words
            </span>
          </div>
        ) : null}
        <PlaygroundSpeechSegmentedPlayer
          segments={segments}
          totalSegments={entry.totalSegments}
          status={entry.status ?? 'complete'}
          totalAudioSec={totalAudioSec}
          totalIsEstimate={!complete}
          format={format}
          onDownloadSegment={(segment) => {
            const name = buildSpeechFilename(`chunk ${segment.index + 1} ${segment.input}`, createdAt, segment.audioUrl)
            downloadDataUrl(segment.audioUrl, name)
          }}
        />
      </div>
    )
  }

  const audioUrl = entry.audioUrl
  return (
    <div className="flex flex-col gap-3 rounded border border-border bg-surface-1 p-3.5">
      <PlaygroundCardHeader
        label="preview"
        meta={[
          ...modelMeta,
          `${entry.voice} · ${entry.audioDurationSec != null ? formatSpeechClock(entry.audioDurationSec) : '--:--.-'}`,
          renderTiming,
        ]}
        action="remove"
        onAction={onRemove}
      />
      <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.6] text-fg">{entry.input}</div>
      {audioUrl ? (
        <PlaygroundSpeechPreviewPlayer
          key={audioUrl}
          src={audioUrl}
          durationHint={entry.audioDurationSec}
          onDownload={() => downloadDataUrl(audioUrl, buildSpeechFilename(entry.input, createdAt, audioUrl))}
        />
      ) : null}
    </div>
  )
}

function downloadDataUrl(url: string, filename: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
}
