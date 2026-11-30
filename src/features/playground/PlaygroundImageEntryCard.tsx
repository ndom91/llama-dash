import { Download } from 'lucide-react'
import { Tooltip } from '../../components/Tooltip'
import type { ImageEntry } from '../../lib/use-playground-image'
import { PlaygroundCardHeader } from './PlaygroundCardHeader'

type Props = {
  entry: ImageEntry
  onDownload: (url: string, index: number) => void
  onRemove: () => void
}

export function PlaygroundImageEntryCard({ entry, onDownload, onRemove }: Props) {
  return (
    <div className="flex flex-col gap-3 rounded border border-border bg-surface-1 p-3.5">
      <PlaygroundCardHeader
        label="prompt"
        meta={[
          `${entry.size.replace('x', '×')} · ${entry.images.length} image${entry.images.length === 1 ? '' : 's'}`,
          `${(entry.renderMs / 1000).toFixed(1)} s render`,
        ]}
        action="remove"
        onAction={onRemove}
      />
      <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.6] text-fg">{entry.prompt}</div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
        {entry.images.map((image, index) => (
          <div key={image.url} className="group relative overflow-hidden rounded border border-border bg-surface-0">
            <img
              src={image.url}
              alt={image.revisedPrompt ?? 'Generated image'}
              className="block aspect-square h-auto w-full object-cover"
            />
            <Tooltip label="Download">
              <button
                type="button"
                className="absolute top-2 right-2 inline-flex h-8 w-8 items-center justify-center rounded bg-surface-0/85 text-fg opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface-0 focus-visible:opacity-100"
                onClick={() => onDownload(image.url, index)}
                aria-label="Download image"
              >
                <Download className="size-3.5 shrink-0" strokeWidth={2} />
              </button>
            </Tooltip>
          </div>
        ))}
      </div>
    </div>
  )
}
