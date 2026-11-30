import { useElapsedMs } from '../../lib/use-elapsed'
import { PlaygroundCardHeader } from './PlaygroundCardHeader'

type Props = {
  prompt: string
  size: string
  startedAt: number
  onStop: () => void
}

/** Feed placeholder while an image is generating. */
export function PlaygroundImagePendingCard({ prompt, size, startedAt, onStop }: Props) {
  const elapsedSec = useElapsedMs(startedAt) / 1000
  return (
    <div className="flex flex-col gap-3 rounded border border-border bg-surface-1 p-3.5">
      <PlaygroundCardHeader
        label="generating"
        meta={[size.replace('x', '×'), `${elapsedSec.toFixed(1)} s elapsed`]}
        action="stop"
        onAction={onStop}
      />
      <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.6] text-fg-dim">{prompt}</div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
        <div className="aspect-square animate-pulse rounded border border-border bg-surface-2" aria-hidden="true" />
      </div>
    </div>
  )
}
