import { FileAudio, Mic, Square } from 'lucide-react'
import { type DragEvent, useCallback, useRef, useState } from 'react'
import { useElapsedMs } from '../../lib/use-elapsed'
import { usePlaygroundTranscribe } from '../../lib/use-playground-transcribe'
import { PlaygroundComposer } from './PlaygroundComposer'
import { chipControlClass, PlaygroundComposerChip } from './PlaygroundComposerChip'
import { PlaygroundEmptyState } from './PlaygroundEmptyState'
import { PlaygroundModelSelect } from './PlaygroundModelSelect'
import { formatSegmentTime, PlaygroundTranscribeResult } from './PlaygroundTranscribeResult'
import { formatFileSize, PlaygroundTranscribeFileInput } from './PlaygroundTranscribeFileInput'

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
                  aria-label="Language"
                  className={`w-14 ${chipControlClass}`}
                  value={tx.language}
                  onChange={(e) => tx.setLanguage(e.target.value)}
                />
              </PlaygroundComposerChip>
              <PlaygroundComposerChip label="output">
                <input
                  aria-label="Response format"
                  className={`w-24 ${chipControlClass}`}
                  value={tx.responseFormat}
                  onChange={(e) => tx.setResponseFormat(e.target.value)}
                />
              </PlaygroundComposerChip>
              <span className="h-4 w-px bg-border" aria-hidden="true" />
              <button
                type="button"
                className="flex h-7 items-center gap-1.5 rounded-sm bg-surface-2 px-2.5 font-mono text-[11px] text-fg-muted transition-[background-color,color,transform] duration-100 hover:bg-surface-3 hover:text-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={tx.recording ? tx.stopRecording : tx.startRecording}
                disabled={tx.loading}
                aria-pressed={tx.recording}
              >
                {tx.recording ? (
                  <Square className="size-2.5 fill-current" strokeWidth={0} aria-hidden="true" />
                ) : (
                  <Mic className="size-3" strokeWidth={2} aria-hidden="true" />
                )}
                {tx.recording ? 'Stop recording' : 'Record'}
              </button>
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
          />
        </PlaygroundComposer>
      </div>
    </div>
  )
}
