import { LINK_BUTTON } from './networkStyles'

export function NetworkQueryError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 px-4 py-3 font-mono text-xs text-err">
      {message}
      <button className={LINK_BUTTON} type="button" onClick={onRetry}>
        Retry
      </button>
    </div>
  )
}
