import { Link as LinkIcon, Volume2 } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { type ArticleExtractResponse, api } from '../../lib/api'
import { splitSpeechIntoSegments } from '../../lib/playground-speech-segments'
import { useElapsedMs } from '../../lib/use-elapsed'
import { usePlaygroundSpeech } from '../../lib/use-playground-speech'
import { useScrollToBottom } from '../../lib/use-scroll-to-bottom'
import { PlaygroundSpeechArticleInput } from './PlaygroundSpeechArticleInput'
import { PlaygroundComposer } from './PlaygroundComposer'
import { PlaygroundEmptyState, type PlaygroundSample } from './PlaygroundEmptyState'
import { PlaygroundModelSelect } from './PlaygroundModelSelect'
import { PlaygroundSpeechEntryCard } from './PlaygroundSpeechEntryCard'
import { PlaygroundSpeechPendingCard } from './PlaygroundSpeechPendingCard'
import { type SpeechMode, PlaygroundSpeechToolbar } from './PlaygroundSpeechToolbar'
import { PlaygroundTextInput } from './PlaygroundTextInput'
import { formatAudioEstimate, formatRuntime, measureSpeechRates } from './playgroundSpeechUtils'

// OpenAI's /v1/audio/speech input limit; servers do not report their own.
const MAX_SPEECH_INPUT_CHARS = 4_096

const SAMPLES: PlaygroundSample[] = [
  { label: '“The build is green.”', text: 'The build is green.' },
  { label: '“Your meeting starts in five minutes.”', text: 'Your meeting starts in five minutes.' },
  {
    label: 'A 3-sentence paragraph',
    text: 'The weights load at startup, so the health check passes only once the model is actually ready. The first request no longer stalls behind a lazy load. The dashboard shows the model as ready the moment it is serving.',
  },
  {
    label: 'Numbers & dates test',
    text: 'On March 3rd, 2026 at 4:45 PM, invoice #10482 for $1,299.95 was paid; 37.5% of 2,048 requests finished in under 0.8 seconds.',
  },
]

type PendingRender = { input: string; model: string; voice: string; startedAt: number }

export function PlaygroundSpeech() {
  const speech = usePlaygroundSpeech()
  const [mode, setMode] = useState<SpeechMode>('text')
  const [pending, setPending] = useState<PendingRender | null>(null)
  const [articleUrl, setArticleUrl] = useState('')
  const [article, setArticle] = useState<ArticleExtractResponse | null>(null)
  const [articleText, setArticleText] = useState('')
  const [articleLoading, setArticleLoading] = useState(false)
  const [articleError, setArticleError] = useState<string | null>(null)
  const feedRef = useRef<HTMLDivElement | null>(null)

  const { charsPerSec, realtimeFactor } = useMemo(
    () => measureSpeechRates(speech.entries, speech.model),
    [speech.entries, speech.model],
  )
  const articleChunks = useMemo(() => splitSpeechIntoSegments(articleText).length, [articleText])
  const readingEntry = speech.entries.find((entry) => entry.status === 'generating') ?? null
  const running = speech.loading
  const elapsedMs = useElapsedMs(running ? (pending?.startedAt ?? readingEntry?.createdAt ?? null) : null)
  const formatLabel = speech.format === 'default' ? 'audio' : speech.format

  const textInput = speech.text.trim()
  const overLimit = textInput.length > MAX_SPEECH_INPUT_CHARS
  const canRun =
    Boolean(speech.model) &&
    (mode === 'text' ? Boolean(textInput) && !overLimit : Boolean(article && articleText.trim()))
  // Until an article is extracted, the primary button extracts instead of reading.
  const needsExtract = mode === 'article' && !article
  const canExtract = Boolean(articleUrl.trim()) && !articleLoading && !running
  let runLabel = 'Read aloud'
  if (mode === 'text') runLabel = 'Speak'
  else if (needsExtract) runLabel = articleLoading ? 'Extracting…' : 'Extract'
  const RunIcon = needsExtract ? LinkIcon : Volume2
  const runIcon = <RunIcon className="size-3.5" strokeWidth={2} aria-hidden="true" />

  const extractArticle = useCallback(async () => {
    const url = articleUrl.trim()
    setArticleLoading(true)
    setArticleError(null)
    try {
      const result = await api.extractArticle(url)
      setArticle(result)
      setArticleText(result.text)
    } catch (err) {
      setArticle(null)
      setArticleText('')
      setArticleError(err instanceof Error ? err.message : String(err))
    } finally {
      setArticleLoading(false)
    }
  }, [articleUrl])

  const run = useCallback(async () => {
    if (!canRun || running) return
    const input = mode === 'text' ? textInput : articleText.trim()
    // Multi-chunk articles get their own feed card from the hook straight away.
    const showPending = mode === 'text' || articleChunks <= 1
    if (showPending) {
      setPending({ input, model: speech.model, voice: speech.voice.trim() || 'default', startedAt: Date.now() })
    }
    try {
      if (mode === 'text') await speech.generate({ input })
      else if (article)
        await speech.generateSegments({
          input,
          source: {
            type: 'article',
            url: article.url,
            finalUrl: article.finalUrl,
            title: article.title,
            siteName: article.siteName,
            wordCount: article.wordCount,
            truncated: article.truncated,
          },
        })
    } finally {
      setPending(null)
    }
  }, [article, articleChunks, articleText, canRun, mode, running, speech, textInput])

  // Keep the newest card (and the pending one) in view.
  useScrollToBottom(feedRef, speech.entries.length + (pending ? 1 : 0))

  let meta: string
  let hint: string
  if (running && pending) {
    meta = `rendering · ${(elapsedMs / 1000).toFixed(1)}s · ${pending.model}`
    hint = 'text stays editable · esc stops'
  } else if (running) {
    const done = readingEntry?.segments?.length ?? 0
    const total = readingEntry?.totalSegments ?? 1
    meta = `reading · chunk ${Math.min(done + 1, total)} / ${total} · ${formatRuntime(elapsedMs / 1000)}`
    hint = 'finished chunks play while the rest render'
  } else if (mode === 'text') {
    meta = overLimit
      ? `${textInput.length.toLocaleString()} / ${MAX_SPEECH_INPUT_CHARS.toLocaleString()} chars`
      : `${textInput.length.toLocaleString()} chars${textInput ? ` · ${formatAudioEstimate(textInput.length / charsPerSec)} audio` : ''}`
    hint = '↵ new line · ⌘↵ speak'
  } else {
    const chars = articleText.trim().length
    meta = article ? `${articleChunks} chunks · ${formatAudioEstimate(chars / charsPerSec)} audio` : ''
    hint = article ? 'paste a URL · ↵ extract · edit text before reading' : 'paste a URL · ↵ extract'
  }

  const capabilities = [
    speech.voices ? `${speech.voices.length} voices` : null,
    `max ${MAX_SPEECH_INPUT_CHARS.toLocaleString()} chars per render`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={feedRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface-0 px-6 pt-5 pb-4">
        {speech.entries.length > 0 || pending ? (
          <div className="mx-auto mt-auto flex w-full max-w-[920px] flex-col gap-4">
            {speech.entries
              .slice()
              .reverse()
              .map((entry) => (
                <PlaygroundSpeechEntryCard
                  key={entry.id}
                  entry={entry}
                  charsPerSec={charsPerSec}
                  format={formatLabel}
                  onRemove={() => speech.removeEntry(entry.id)}
                  onStop={speech.stop}
                />
              ))}
            {pending ? (
              <PlaygroundSpeechPendingCard
                input={pending.input}
                model={pending.model}
                voice={pending.voice}
                startedAt={pending.startedAt}
                estimatedAudioSec={pending.input.length / charsPerSec}
                realtimeFactor={realtimeFactor}
                format={formatLabel}
                onStop={speech.stop}
              />
            ) : null}
          </div>
        ) : speech.error ? null : (
          <PlaygroundEmptyState
            icon={<Volume2 className="size-5" strokeWidth={1.5} />}
            title="No speech yet"
            samples={SAMPLES}
            onSample={(text) => {
              setMode('text')
              speech.setText(text)
            }}
          >
            Type below and press ⌘↵, or start from a sample.
            <br />
            Every render appears here with its waveform, duration and real-time factor.
          </PlaygroundEmptyState>
        )}
        {speech.error ? (
          <div className="mx-auto mt-4 w-full max-w-[920px] rounded border border-err bg-err-bg px-3.5 py-2.5 font-mono text-xs text-err">
            {speech.error}
          </div>
        ) : null}
      </div>

      <div className="bg-surface-0 px-6 pb-5">
        <PlaygroundComposer
          header={
            <>
              <PlaygroundModelSelect
                id="pg-speech-model"
                type="speech"
                value={speech.model}
                onChange={speech.setModel}
              />
              {speech.model ? (
                <span className="ml-auto shrink-0 font-mono text-[11px] text-fg-dim">{capabilities}</span>
              ) : null}
            </>
          }
          toolbar={
            <PlaygroundSpeechToolbar
              mode={mode}
              onModeChange={setMode}
              voices={speech.voices}
              voice={speech.voice}
              onVoiceChange={speech.setVoice}
              format={speech.format}
              onFormatChange={speech.setFormat}
            />
          }
          meta={meta}
          running={running}
          canRun={needsExtract ? canExtract : canRun}
          onRun={() => void (needsExtract ? extractArticle() : run())}
          onStop={speech.stop}
          runLabel={runLabel}
          runIcon={runIcon}
          hint={hint}
        >
          {mode === 'text' ? (
            <PlaygroundTextInput
              id="pg-speech-text"
              label="Text to speak"
              placeholder="Type or paste text to speak…"
              value={speech.text}
              onChange={speech.setText}
              running={running}
            />
          ) : (
            <PlaygroundSpeechArticleInput
              url={articleUrl}
              onUrlChange={setArticleUrl}
              onExtract={() => void extractArticle()}
              extracting={articleLoading}
              error={articleError}
              article={article}
              text={articleText}
              onTextChange={setArticleText}
              running={running}
            />
          )}
        </PlaygroundComposer>
      </div>
    </div>
  )
}
