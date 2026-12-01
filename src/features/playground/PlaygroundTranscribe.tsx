import { FileAudio } from 'lucide-react'
import { type DragEvent, useCallback, useRef, useState } from 'react'
import { useElapsedMs } from '../../lib/use-elapsed'
import { usePlaygroundTranscribe } from '../../lib/use-playground-transcribe'
import { PlaygroundComposer } from './PlaygroundComposer'
import { chipControlClass, PlaygroundComposerChip } from './PlaygroundComposerChip'
import { PlaygroundEmptyState } from './PlaygroundEmptyState'
import { PlaygroundModelSelect } from './PlaygroundModelSelect'
import { formatSegmentTime, PlaygroundTranscribeResult } from './PlaygroundTranscribeResult'
import { formatFileSize, PlaygroundTranscribeFileInput } from './PlaygroundTranscribeFileInput'

const RESPONSE_FORMATS = ['json', 'verbose_json', 'text', 'srt', 'vtt']

export function PlaygroundTranscribe() {
  const tx = usePlaygroundTranscribe()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const elapsedMs = useElapsedMs(tx.loading ? startedAt : null)
  const canRun = Boolean(tx.model && tx.file && !tx.recording)
  const handleDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault()
      setDragging(false)
      const file = e.dataTransfer.files[0]
      if (file) tx.setFile(file)
    },
    [tx.setFile],
  )

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) tx.setFile(file)
      e.target.value = ''
    },
    [tx.setFile],
  )

  const run = useCallback(() => {
    if (!canRun || tx.loading) return
    setStartedAt(Date.now())
    void tx.transcribe()
  }, [canRun, tx.loading, tx.transcribe])

  let meta = 'no file'
  if (tx.loading) meta = `transcribing · ${(elapsedMs / 1000).toFixed(1)}s · ${tx.model}`
  else if (tx.recording) meta = 'recording'
  else if (tx.file) meta = `${tx.file.name} · ${formatFileSize(tx.file.size)}`

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the whole tab is an audio drop target
    <div
      className="flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={handleDrop}
    >
      <div className="flex items-center gap-4 border-b border-border bg-surface-1/70 px-6 py-3">
        <PlaygroundModelSelect id="pg-tx-model" value={tx.model} onChange={tx.setModel} />
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/ogg,audio/wav,audio/x-wav,audio/flac,audio/mp4,audio/m4a,audio/webm"
        onChange={handleFileInput}
        hidden
      />

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-surface-0 px-6 pt-5 pb-4">
        {tx.transcript != null ? (
          <PlaygroundTranscribeResult transcript={tx.transcript} segments={tx.transcriptData?.segments ?? []} />
        ) : tx.error ? null : (
          <PlaygroundEmptyState icon={<FileAudio className="size-5" strokeWidth={1.5} />} title="No transcript yet">
            Drop an audio file anywhere on this tab, browse for one, or record from the microphone.
            <br />
            Segments appear here with timestamps and confidence.
          </PlaygroundEmptyState>
        )}
        {tx.error ? (
          <div className="mx-auto w-full max-w-[920px] rounded border border-err bg-err-bg px-3.5 py-2.5 font-mono text-xs text-err">
            {tx.error}
          </div>
        ) : null}
      </div>

      <div className="border-t border-border bg-surface-1 px-6 pt-3.5 pb-4">
        <PlaygroundComposer
          toolbar={
            <>
              <PlaygroundComposerChip label="lang" filled>
                <input
                  aria-label="Language (blank auto-detects)"
                  className={`w-9 ${chipControlClass}`}
                  placeholder="auto"
                  maxLength={8}
                  value={tx.language}
                  onChange={(e) => tx.setLanguage(e.target.value)}
                />
              </PlaygroundComposerChip>
              <PlaygroundComposerChip label="output">
                <select
                  aria-label="Response format"
                  className={`select-native field-sizing-content ${chipControlClass}`}
                  value={tx.responseFormat}
                  onChange={(e) => tx.setResponseFormat(e.target.value)}
                >
                  {RESPONSE_FORMATS.map((format) => (
                    <option key={format} value={format}>
                      {format}
                    </option>
                  ))}
                </select>
              </PlaygroundComposerChip>
            </>
          }
          meta={meta}
          running={tx.loading}
          canRun={canRun}
          onRun={run}
          onStop={tx.stop}
          runLabel="Transcribe"
          runIcon={<FileAudio className="size-3.5" strokeWidth={2} aria-hidden="true" />}
          hint={tx.loading ? 'esc stops' : 'drop a file anywhere · ⌘↵ transcribe'}
          modelHint={tx.model || 'no model selected'}
        >
          <PlaygroundTranscribeFileInput
            file={tx.file}
            recording={tx.recording}
            dragging={dragging}
            durationLabel={tx.transcriptData?.duration != null ? formatSegmentTime(tx.transcriptData.duration) : null}
            onBrowse={() => fileInputRef.current?.click()}
            onClear={tx.clear}
            onRecord={tx.startRecording}
            onStopRecording={tx.stopRecording}
            recordDisabled={tx.loading}
          />
        </PlaygroundComposer>
      </div>
    </div>
  )
}
