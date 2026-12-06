import { MessageSquare, Send } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PlaygroundComposer } from './PlaygroundComposer'
import { PlaygroundInspector } from './PlaygroundInspector'
import { PlaygroundMessage } from './PlaygroundMessage'
import { PlaygroundSession } from './PlaygroundSession'
import { PlaygroundTextInput } from './PlaygroundTextInput'
import { StatusDot } from '../../components/StatusDot'
import { useModels } from '../../lib/queries'
import { useElapsedMs } from '../../lib/use-elapsed'
import type { usePlaygroundChat } from '../../lib/use-playground-chat'
import { formatContextLength } from '../models/modelUtils'
import { playgroundModels } from './playgroundModelFilter'

type Props = {
  chat: ReturnType<typeof usePlaygroundChat>
}

export function PlaygroundChatTab({ chat }: Props) {
  const { data: models } = useModels()
  const scrollRef = useRef<HTMLDivElement>(null)
  const userScrolledUp = useRef(false)
  const [draft, setDraft] = useState('')
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const elapsedMs = useElapsedMs(chat.isStreaming ? startedAt : null)

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'instant') => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior })
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on new messages/tokens
  useEffect(() => {
    if (!userScrolledUp.current) scrollToBottom()
  }, [chat.messages, scrollToBottom])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    userScrolledUp.current = el.scrollHeight - el.scrollTop - el.clientHeight > 40
  }, [])

  const handleSubmit = useCallback(() => {
    const value = draft.trim()
    if (!value || chat.isStreaming) return
    chat.sendMessage(value)
    setDraft('')
    setStartedAt(Date.now())
    userScrolledUp.current = false
  }, [draft, chat.sendMessage, chat.isStreaming])

  const activeModel = models?.find((m) => m.id === chat.model)
  const lastAssistant = [...chat.messages].reverse().find((m) => m.role === 'assistant')
  const contextLabel = formatContextLength(activeModel?.contextLength)

  return (
    <div className="pg-chat-grid grid min-h-0 flex-1 items-stretch gap-0">
      <PlaygroundSession
        model={chat.model}
        setModel={chat.setModel}
        models={playgroundModels(models ?? [], 'text', chat.model)}
        systemPrompt={chat.systemPrompt}
        setSystemPrompt={chat.setSystemPrompt}
        sampling={chat.sampling}
        setSampling={chat.setSampling}
        resetSampling={chat.resetSampling}
        isStreaming={chat.isStreaming}
        hasMessages={chat.messages.length > 0}
        onStop={chat.stopStreaming}
        onClear={chat.clearChat}
      />

      <section className="panel !rounded-none !border-t-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden !border-b-0 !border-l-0 !border-r border-r-border !bg-surface-0">
        <div className="h-10 flex items-center justify-between gap-4 border-b border-border bg-surface-1 px-4 py-2 text-[11px] font-mono text-fg-dim">
          <div className="flex min-w-0 items-center gap-1.5">
            <StatusDot tone={activeModel?.running ? 'ok' : 'idle'} live={activeModel?.running ?? false} />
            <span className="truncate text-fg" translate="no">
              {activeModel?.id ?? chat.model ?? '—'}
            </span>
            {activeModel ? (
              <>
                <span>·</span>
                <span className="uppercase tracking-[0.06em]">{activeModel.kind}</span>
              </>
            ) : null}
            {contextLabel ? (
              <>
                <span>·</span>
                <span>ctx {contextLabel}</span>
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5">
            {lastAssistant?.metrics ? (
              <>
                {lastAssistant.metrics.ttftMs != null ? (
                  <span>ttft {Math.round(lastAssistant.metrics.ttftMs)}ms</span>
                ) : null}
                {lastAssistant.metrics.tokPerSec != null ? (
                  <>
                    <span>·</span>
                    <span>{lastAssistant.metrics.tokPerSec.toFixed(1)} tok/s</span>
                  </>
                ) : null}
                {lastAssistant.metrics.tokOut != null ? (
                  <>
                    <span>·</span>
                    <span>{lastAssistant.metrics.tokOut} tok</span>
                  </>
                ) : null}
              </>
            ) : (
              <span className="dim">idle</span>
            )}
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex flex-1 flex-col gap-3 overflow-y-auto bg-surface-0 px-3 pt-5 pb-3.5"
          onScroll={onScroll}
        >
          {chat.messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[13px] text-fg-faint">
              <MessageSquare className="h-10 w-10 opacity-30" strokeWidth={1.25} />
              <span>Select a model and start chatting</span>
            </div>
          ) : (
            chat.messages.map((msg, index) => (
              <PlaygroundMessage
                key={msg.id}
                message={msg}
                index={index}
                isLast={index === chat.messages.length - 1}
                isStreaming={chat.isStreaming}
                isReasoning={chat.isReasoning}
                onRegenerate={chat.regenerate}
                onEdit={chat.editMessage}
                onFork={chat.forkMessage}
              />
            ))
          )}
          {chat.messages.length > 0 ? <div className="h-1 shrink-0" aria-hidden="true" /> : null}
        </div>

        <div className="bg-surface-0 px-4 pb-4">
          <PlaygroundComposer
            width="full"
            meta={
              chat.isStreaming
                ? `streaming · ${(elapsedMs / 1000).toFixed(1)}s`
                : [contextLabel ? `ctx ${contextLabel}` : null, `${draft.trim().length.toLocaleString()} chars`]
                    .filter(Boolean)
                    .join(' · ')
            }
            running={chat.isStreaming}
            canRun={Boolean(chat.model && draft.trim())}
            onRun={handleSubmit}
            onStop={chat.stopStreaming}
            runLabel="Send"
            runIcon={<Send className="size-3.5" strokeWidth={2} aria-hidden="true" />}
            runKey="enter"
            hint={chat.isStreaming ? 'esc stops' : '↵ send · ⇧↵ new line'}
            modelHint={chat.model || 'no model selected'}
          >
            <PlaygroundTextInput
              id="pg-chat-input"
              label="Message"
              placeholder={chat.model ? 'Type a message…' : 'Select a model first…'}
              value={draft}
              onChange={setDraft}
              disabled={!chat.model}
              rows={2}
            />
          </PlaygroundComposer>
        </div>
      </section>

      <PlaygroundInspector model={chat.model} inspector={chat.inspector} apiKey={chat.apiKey} />
    </div>
  )
}
