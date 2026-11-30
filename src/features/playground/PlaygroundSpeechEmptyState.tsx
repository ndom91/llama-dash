import { Volume2 } from 'lucide-react'

const SAMPLES = [
  { label: '“The build is green.”', text: 'The build is green.' },
  { label: '“Your meeting starts in five minutes.”', text: 'Your meeting starts in five minutes.' },
  {
    label: 'A 3-sentence paragraph',
    text: 'The weights load at startup, so the health check passes only once the model is actually ready. The first request no longer stalls behind a lazy load. The dashboard shows the model as ready the moment it is serving.',
  },
  {
    label: 'Numbers & dates test',
    text: 'On March 3rd, 2026 at 4:45 PM, invoice #10482 for $1,299.95 was paid; 37.5% of 2,048 requests finished in under 0.8 seconds.',
  },
]

export function PlaygroundSpeechEmptyState({ onSample }: { onSample: (text: string) => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <Volume2 className="size-5 text-fg-faint" strokeWidth={1.5} aria-hidden="true" />
      <div className="text-base font-semibold text-fg">No speech yet</div>
      <p className="font-mono text-[11px] leading-5 text-fg-dim">
        Type below and press ⌘↵, or start from a sample.
        <br />
        Every render appears here with its waveform, duration and real-time factor.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        {SAMPLES.map((sample) => (
          <button
            key={sample.label}
            type="button"
            className="rounded-sm border border-border-strong bg-transparent px-3 py-1.5 font-mono text-[11px] text-fg-muted transition-[background-color,color,border-color] duration-100 hover:border-fg-faint hover:bg-surface-1 hover:text-fg active:scale-[0.98]"
            onClick={() => onSample(sample.text)}
          >
            {sample.label}
          </button>
        ))}
      </div>
    </div>
  )
}
