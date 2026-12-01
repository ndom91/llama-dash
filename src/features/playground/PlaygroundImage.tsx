import { ImageIcon, Trash2 } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Tooltip } from '../../components/Tooltip'
import { useElapsedMs } from '../../lib/use-elapsed'
import { usePlaygroundImage } from '../../lib/use-playground-image'
import { useScrollToBottom } from '../../lib/use-scroll-to-bottom'
import { PlaygroundComposer } from './PlaygroundComposer'
import { chipControlClass, PlaygroundComposerChip } from './PlaygroundComposerChip'
import { PlaygroundEmptyState, type PlaygroundSample } from './PlaygroundEmptyState'
import { PlaygroundImageEntryCard } from './PlaygroundImageEntryCard'
import { PlaygroundImagePendingCard } from './PlaygroundImagePendingCard'
import { PlaygroundModelSelect } from './PlaygroundModelSelect'
import { PlaygroundTextInput } from './PlaygroundTextInput'

const SIZES = ['256x256', '512x512', '1024x1024']

const SAMPLES: PlaygroundSample[] = [
  {
    label: 'A lighthouse at dusk',
    text: 'A lighthouse on a rocky coast at dusk, warm light from the lamp, long exposure sea',
  },
  {
    label: 'Isometric server room',
    text: 'Isometric illustration of a tiny server room, soft pastel colours, clean lines',
  },
  {
    label: 'Macro: frost on a leaf',
    text: 'Macro photograph of frost crystals on a green leaf, shallow depth of field',
  },
]

type PendingImage = { prompt: string; size: string; startedAt: number }

export function PlaygroundImage() {
  const img = usePlaygroundImage()
  const [pending, setPending] = useState<PendingImage | null>(null)
  const feedRef = useRef<HTMLDivElement | null>(null)
  const running = img.loading
  const elapsedMs = useElapsedMs(pending?.startedAt ?? null)
  const prompt = img.prompt.trim()
  const canRun = Boolean(img.model && prompt)

  useScrollToBottom(feedRef, img.entries.length + (pending ? 1 : 0))

  const run = useCallback(async () => {
    if (!canRun || running) return
    setPending({ prompt, size: img.size, startedAt: Date.now() })
    try {
      await img.generate()
    } finally {
      setPending(null)
    }
  }, [canRun, img, prompt, running])

  const downloadImage = useCallback((url: string, index: number) => {
    const link = document.createElement('a')
    link.href = url
    link.download = `generated-${index}.png`
    link.click()
  }, [])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={feedRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface-0 px-6 pt-5 pb-4">
        {img.entries.length > 0 || pending ? (
          <div className="mx-auto mt-auto flex w-full max-w-[920px] flex-col gap-4">
            {img.entries.map((entry) => (
              <PlaygroundImageEntryCard
                key={entry.id}
                entry={entry}
                onDownload={downloadImage}
                onRemove={() => img.removeEntry(entry.id)}
              />
            ))}
            {pending ? (
              <PlaygroundImagePendingCard
                prompt={pending.prompt}
                size={pending.size}
                startedAt={pending.startedAt}
                onStop={img.stop}
              />
            ) : null}
          </div>
        ) : img.error ? null : (
          <PlaygroundEmptyState
            icon={<ImageIcon className="size-5" strokeWidth={1.5} />}
            title="No images yet"
            samples={SAMPLES}
            onSample={img.setPrompt}
          >
            Describe an image below and press ⌘↵, or start from a sample.
          </PlaygroundEmptyState>
        )}
        {img.error ? (
          <div className="mx-auto mt-4 w-full max-w-[920px] rounded border border-err bg-err-bg px-3.5 py-2.5 font-mono text-xs text-err">
            {img.error}
          </div>
        ) : null}
      </div>

      <div className="border-t border-border bg-surface-1 px-6 pt-3.5 pb-4">
        <PlaygroundComposer
          header={
            <>
              <PlaygroundModelSelect id="pg-img-model" type="image" value={img.model} onChange={img.setModel} />
              {img.entries.length > 0 ? (
                <Tooltip label="Clear">
                  <button
                    type="button"
                    className="ml-auto flex h-6 w-6 items-center justify-center rounded-sm bg-transparent text-fg-dim transition-[background-color,color,transform] duration-100 hover:bg-surface-2 hover:text-fg active:scale-[0.96]"
                    onClick={img.clearEntries}
                    aria-label="Clear images"
                  >
                    <Trash2 className="size-3.5 shrink-0" strokeWidth={2} />
                  </button>
                </Tooltip>
              ) : null}
            </>
          }
          toolbar={
            <PlaygroundComposerChip label="size">
              <select
                aria-label="Image size"
                className={`select-native field-sizing-content ${chipControlClass}`}
                value={img.size}
                onChange={(e) => img.setSize(e.target.value)}
              >
                {SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size.replace('x', '×')}
                  </option>
                ))}
              </select>
            </PlaygroundComposerChip>
          }
          meta={
            running
              ? `generating · ${(elapsedMs / 1000).toFixed(1)}s · ${img.model}`
              : `${prompt.length.toLocaleString()} chars`
          }
          running={running}
          canRun={canRun}
          onRun={() => void run()}
          onStop={img.stop}
          runLabel="Generate"
          runIcon={<ImageIcon className="size-3.5" strokeWidth={2} aria-hidden="true" />}
          hint={running ? 'prompt stays editable · esc stops' : '↵ new line · ⌘↵ generate'}
        >
          <PlaygroundTextInput
            id="pg-img-prompt"
            label="Image prompt"
            placeholder="Describe the image…"
            value={img.prompt}
            onChange={img.setPrompt}
            running={running}
          />
        </PlaygroundComposer>
      </div>
    </div>
  )
}
