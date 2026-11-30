import { FileAudio, Upload, X } from 'lucide-react'
import { Tooltip } from '../../components/Tooltip'
import { cn } from '../../lib/cn'

type Props = {
  file: File | null
  recording: boolean
  dragging: boolean
  durationLabel: string | null
  onBrowse: () => void
  onClear: () => void
}

/** Transcribe composer body: a drop/browse row, the recording state, or the chosen file. */
export function PlaygroundTranscribeFileInput({ file, recording, dragging, durationLabel, onBrowse, onClear }: Props) {
  if (recording) {
    return (
      <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-2 font-mono text-xs text-fg">
        <span className="size-2 animate-pulse rounded-full bg-err" aria-hidden="true" />
        recording from microphone…
      </div>
    )
  }

  if (file) {
    return (
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-2">
        <FileAudio className="size-4 shrink-0 text-fg-dim" strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 truncate text-[13px] font-medium text-fg">{file.name}</span>
        <span className="shrink-0 font-mono text-[11px] text-fg-dim">
          {[durationLabel, formatFileSize(file.size)].filter(Boolean).join(' · ')}
        </span>
        <button
          type="button"
          className="ml-auto font-mono text-[11px] text-fg-dim transition-colors duration-100 hover:text-fg"
          onClick={onBrowse}
        >
          replace
        </button>
        <Tooltip label="Clear">
          <button
            type="button"
            className="flex size-5 items-center justify-center rounded-sm text-fg-dim transition-[background-color,color] duration-100 hover:bg-surface-2 hover:text-fg"
            onClick={onClear}
            aria-label="Clear file and transcript"
          >
            <X className="size-3" strokeWidth={2} />
          </button>
        </Tooltip>
      </div>
    )
  }

  return (
    <button
      type="button"
      className={cn(
        'mx-2.5 mt-2.5 mb-1 flex w-[calc(100%-1.25rem)] items-center gap-3 rounded border border-dashed border-border-strong px-3.5 py-3 text-left transition-[border-color,background-color] duration-100 hover:border-fg-faint hover:bg-surface-1',
        dragging && 'border-accent bg-surface-1',
      )}
      onClick={onBrowse}
    >
      <Upload className="size-4 shrink-0 text-fg-faint" strokeWidth={1.75} aria-hidden="true" />
      <span className="text-[13px] text-fg-muted">Drop an audio file or browse</span>
      <span className="ml-auto font-mono text-[10px] text-fg-faint">MP3 · WAV · FLAC pass through · max 20 MB</span>
    </button>
  )
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
