import { cn } from '../lib/cn'

/** Loading label with the `.t-shimmer` sweep; keeps `data-text` in sync with the visible text. */
export function ShimmerText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn('t-shimmer', className)} data-text={text}>
      {text}
    </span>
  )
}
