import { Plus, RotateCcw, Square } from 'lucide-react'
import { NumberInput } from '../../components/NumberInput'
import { Tooltip } from '../../components/Tooltip'
import type { SamplingParams } from '../../lib/schemas/playground'
import { PlaygroundKVRow } from './PlaygroundKVRow'
import { PlaygroundReasoning } from './PlaygroundReasoning'
import { PlaygroundSessionSection } from './PlaygroundSessionSection'
import { PlaygroundSlider } from './PlaygroundSlider'
import { PlaygroundToggle } from './PlaygroundToggle'

type Props = {
  model: string
  setModel: (v: string) => void
  models: Array<{ id: string; kind: 'local' | 'peer' | 'selector'; running: boolean; contextLength: number | null }>
  systemPrompt: string
  setSystemPrompt: (v: string) => void
  sampling: SamplingParams
  setSampling: (p: Partial<SamplingParams>) => void
  resetSampling: () => void
  isStreaming: boolean
  hasMessages: boolean
  onStop: () => void
  onClear: () => void
}

export function PlaygroundSession({
  model,
  setModel,
  models,
  systemPrompt,
  setSystemPrompt,
  sampling,
  setSampling,
  resetSampling,
  isStreaming,
  hasMessages,
  onStop,
  onClear,
}: Props) {
  const localModels = models.filter((m) => m.kind === 'local')
  const peerModels = models.filter((m) => m.kind === 'peer')
  const selectors = models.filter((m) => m.kind === 'selector')
  const activeModel = models.find((m) => m.id === model)

  return (
    <aside className="pg-session-shell flex min-h-0 flex-col gap-2 overflow-y-auto border-r border-border bg-surface-1 px-4 pt-3.5 pb-5 shadow-[inset_-1px_0_0_rgba(255,255,255,0.02)]">
      <PlaygroundSessionSection label="session">
        {isStreaming ? (
          <button
            type="button"
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-sm border border-err bg-err-bg px-2.5 text-xs text-err transition-colors hover:border-err hover:bg-err-bg disabled:cursor-not-allowed disabled:opacity-40"
            onClick={onStop}
          >
            <Square className="size-3 shrink-0" strokeWidth={2} />
            stop
          </button>
        ) : (
          <button
            type="button"
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface-2 px-2.5 text-xs text-fg transition-colors hover:border-border-strong hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={onClear}
            disabled={!hasMessages}
          >
            <Plus className="size-3 shrink-0" strokeWidth={2} />
            new chat
          </button>
        )}
      </PlaygroundSessionSection>

      <PlaygroundSessionSection label="model">
        <select
          className="select-native w-full rounded-sm border border-border bg-surface-2 px-2 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
          value={model}
          onChange={(e) => setModel(e.target.value)}
        >
          <option value="">select…</option>
          {localModels.length > 0 ? (
            <optgroup label="Local">
              {localModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                  {m.running ? ' ●' : ''}
                </option>
              ))}
            </optgroup>
          ) : null}
          {peerModels.length > 0 ? (
            <optgroup label="Peers">
              {peerModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
            </optgroup>
          ) : null}
          {selectors.length > 0 ? (
            <optgroup label="Selectors">
              {selectors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                  {m.running ? ' ●' : ''}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </PlaygroundSessionSection>

      <PlaygroundReasoning
        model={model}
        running={activeModel?.running ?? false}
        supportsMode={activeModel?.kind === 'local'}
        mode={sampling.reasoningMode}
        effort={sampling.reasoningEffort}
        onChange={setSampling}
      />

      <PlaygroundSessionSection label="system prompt">
        <textarea
          className="w-full resize-y rounded-sm border border-border bg-surface-2 px-2.5 py-2 font-mono text-[11px] leading-[1.55] text-fg focus:border-accent focus:outline-none"
          placeholder="You are a terse technical assistant…"
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          rows={4}
          spellCheck={false}
        />
      </PlaygroundSessionSection>

      <PlaygroundSessionSection
        label="sampling"
        action={
          <Tooltip label="Restore sampling defaults">
            <button
              type="button"
              className="inline-flex h-6 w-6 items-center justify-center rounded-sm bg-transparent text-fg-dim transition-[background-color,color,transform] duration-100 hover:bg-surface-1 hover:text-fg active:scale-[0.96]"
              onClick={resetSampling}
              aria-label="Restore sampling defaults"
            >
              <RotateCcw className="size-3 shrink-0" strokeWidth={2} />
            </button>
          </Tooltip>
        }
      >
        <PlaygroundSlider
          label="temperature"
          value={sampling.temperature}
          min={Math.min(0, sampling.temperature)}
          max={Math.max(2, sampling.temperature)}
          step={0.01}
          decimals={2}
          onChange={(v) => setSampling({ temperature: v })}
        />
        <PlaygroundSlider
          label="top_p"
          value={sampling.topP}
          min={0}
          max={1}
          step={0.01}
          decimals={2}
          onChange={(v) => setSampling({ topP: v })}
        />
        <PlaygroundSlider
          label="top_k"
          value={sampling.topK}
          min={Math.min(0, sampling.topK)}
          max={Math.max(100, sampling.topK)}
          step={1}
          decimals={0}
          onChange={(v) => setSampling({ topK: Math.round(v) })}
        />
        <PlaygroundSlider
          label="min_p"
          value={sampling.minP}
          min={0}
          max={1}
          step={0.01}
          decimals={2}
          onChange={(v) => setSampling({ minP: v })}
        />
        <PlaygroundSlider
          label="max_tokens"
          value={sampling.maxTokens ?? undefined}
          min={1}
          max={Math.max(8192, sampling.maxTokens ?? 0)}
          step={1}
          decimals={0}
          onChange={(v) => setSampling({ maxTokens: Math.round(v) })}
          format={(v) => v.toLocaleString()}
        />
        <PlaygroundSlider
          label="frequency"
          value={sampling.frequencyPenalty}
          min={Math.min(-2, sampling.frequencyPenalty)}
          max={Math.max(2, sampling.frequencyPenalty)}
          step={0.01}
          decimals={2}
          onChange={(v) => setSampling({ frequencyPenalty: v })}
        />
        <PlaygroundSlider
          label="presence"
          value={sampling.presencePenalty}
          min={Math.min(-2, sampling.presencePenalty)}
          max={Math.max(2, sampling.presencePenalty)}
          step={0.01}
          decimals={2}
          onChange={(v) => setSampling({ presencePenalty: v })}
        />
      </PlaygroundSessionSection>

      <PlaygroundSessionSection label="seed & output">
        <PlaygroundKVRow
          k="seed"
          v={
            <input
              className="w-[76px] rounded-[3px] border border-border bg-surface-2 px-1.5 py-0.5 text-right font-mono text-[11px] text-fg outline-none focus:border-accent"
              type="text"
              inputMode="numeric"
              placeholder="auto"
              value={sampling.seed ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim()
                if (!raw) return setSampling({ seed: null })
                const next = Number(raw)
                if (Number.isFinite(next)) setSampling({ seed: Math.floor(next) })
              }}
            />
          }
        />
        <PlaygroundKVRow
          k="n (choices)"
          v={
            <NumberInput
              inputSize="s"
              className="w-[76px] bg-surface-2"
              inputClassName="text-right"
              min={1}
              max={8}
              value={sampling.n}
              onChange={(e) => setSampling({ n: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })}
            />
          }
        />
        <PlaygroundKVRow
          k="stream"
          v={
            <PlaygroundToggle
              value={sampling.stream}
              onChange={(v) => setSampling({ stream: v })}
              labels={['off', 'on']}
            />
          }
        />
        <PlaygroundKVRow
          k="logprobs"
          v={
            <PlaygroundToggle
              value={sampling.logprobs}
              onChange={(v) => setSampling({ logprobs: v })}
              labels={['off', 'on']}
            />
          }
        />
      </PlaygroundSessionSection>
    </aside>
  )
}
