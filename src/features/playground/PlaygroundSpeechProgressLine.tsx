/** 2px progress line pinned to the top edge of a `relative overflow-hidden` card. */
export function PlaygroundSpeechProgressLine({ progress }: { progress: number }) {
  return (
    <div
      className="absolute inset-x-0 top-0 h-0.5"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
    >
      <div
        className="h-full bg-accent transition-[width] duration-300 ease-out"
        style={{ width: `${Math.min(1, Math.max(0, progress)) * 100}%` }}
      />
    </div>
  )
}
