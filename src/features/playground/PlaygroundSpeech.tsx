import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ArticleExtractResponse, api } from '../../lib/api'
import { splitSpeechIntoSegments } from '../../lib/playground-speech-segments'
import { useModels } from '../../lib/queries'
import { useElapsedMs } from '../../lib/use-elapsed'
import { usePlaygroundSpeech } from '../../lib/use-playground-speech'
import { PlaygroundSpeechArticleInput } from './PlaygroundSpeechArticleInput'
import { PlaygroundSpeechComposer, type SpeechMode } from './PlaygroundSpeechComposer'
import { PlaygroundSpeechEmptyState } from './PlaygroundSpeechEmptyState'
import { PlaygroundSpeechEntryCard } from './PlaygroundSpeechEntryCard'
import { estimateRenderProgress, PlaygroundSpeechPendingCard } from './PlaygroundSpeechPendingCard'
import { PlaygroundSpeechTextInput } from './PlaygroundSpeechTextInput'
import { formatAudioEstimate, formatRuntime, measureSpeechRates } from './playgroundSpeechUtils'

// OpenAI's /v1/audio/speech input limit; servers do not report their own.
const MAX_SPEECH_INPUT_CHARS = 4_096

type PendingRender = { input: string; voice: string; startedAt: number }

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
  const { data: models } = useModels()
  const localModels = models?.filter((m) => m.kind === 'local') ?? []
  const peerModels = models?.filter((m) => m.kind === 'peer') ?? []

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
    if (showPending) setPending({ input, voice: speech.voice.trim() || 'default', startedAt: Date.now() })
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

  const { stop } = speech
  useEffect(() => {
    if (!running) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stop()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [running, stop])

  // Keep the newest card (and the pending one) in view.
  const feedSize = speech.entries.length + (pending ? 1 : 0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever a card is added
  useEffect(() => {
    const feed = feedRef.current
    if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' })
  }, [feedSize])

  let meta: string
  let progress: number | null = null
  let hint: string
  if (running && pending) {
    meta = `rendering · ${(elapsedMs / 1000).toFixed(1)}s · ${speech.model}`
    progress = estimateRenderProgress(elapsedMs / 1000, pending.input.length / charsPerSec, realtimeFactor)
    hint = 'text stays editable · esc stops'
  } else if (running) {
    const done = readingEntry?.segments?.length ?? 0
    const total = readingEntry?.totalSegments ?? 1
    meta = `reading · chunk ${Math.min(done + 1, total)} / ${total} · ${formatRuntime(elapsedMs / 1000)}`
    progress = done / total
    hint = 'finished chunks play while the rest render'
  } else if (mode === 'text') {
    meta = overLimit
      ? `${textInput.length.toLocaleString()} / ${MAX_SPEECH_INPUT_CHARS.toLocaleString()} chars`
      : `${textInput.length.toLocaleString()} chars${textInput ? ` · ${formatAudioEstimate(textInput.length / charsPerSec)} audio` : ''}`
    hint = '↵ new line · ⌘↵ speak'
  } else {
    const chars = articleText.trim().length
    meta = article
      ? `${chars.toLocaleString()} chars · ${articleChunks} chunks · ${formatAudioEstimate(chars / charsPerSec)} audio`
      : ''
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
      <div className="flex items-center gap-4 border-b border-border bg-surface-1/70 px-6 py-3">
        <label className="flex min-w-[220px] items-center gap-3">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-fg-faint">model</span>
          <select
            id="pg-speech-model"
            className="select-native min-w-0 border-0 bg-transparent py-0 font-mono text-xs text-fg outline-none"
            value={speech.model}
            onChange={(e) => speech.setModel(e.target.value)}
          >
            <option value="">select…</option>
            {localModels.length > 0 ? (
              <optgroup label="Local">
                {localModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                    {m.running ? ' ●' : ''}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {peerModels.length > 0 ? (
              <optgroup label="Peers">
                {peerModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        {speech.model ? <span className="ml-auto font-mono text-[11px] text-fg-dim">{capabilities}</span> : null}
      </div>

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
          <PlaygroundSpeechEmptyState
            onSample={(text) => {
              setMode('text')
              speech.setText(text)
            }}
          />
        )}
        {speech.error ? (
          <div className="mx-auto mt-4 w-full max-w-[920px] rounded border border-err bg-err-bg px-3.5 py-2.5 font-mono text-xs text-err">
            {speech.error}
          </div>
        ) : null}
      </div>

      <div className="border-t border-border bg-surface-1 px-6 pt-3.5 pb-4">
        <PlaygroundSpeechComposer
          mode={mode}
          onModeChange={setMode}
          voices={speech.voices}
          voice={speech.voice}
          onVoiceChange={speech.setVoice}
          format={speech.format}
          onFormatChange={speech.setFormat}
          meta={meta}
          progress={progress}
          canRun={canRun}
          onRun={() => void run()}
          onStop={speech.stop}
          hint={hint}
          modelHint={speech.model || 'no model selected'}
        >
          {mode === 'text' ? (
            <PlaygroundSpeechTextInput value={speech.text} onChange={speech.setText} running={running} />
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
        </PlaygroundSpeechComposer>
      </div>
    </div>
  )
}
