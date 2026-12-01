import { ChevronDown, Link as LinkIcon, Loader2, RotateCw } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import type { ArticleExtractResponse } from '../../lib/api'
import { cn } from '../../lib/cn'
import { getUrlHost } from './playgroundSpeechUtils'

type Props = {
  url: string
  onUrlChange: (value: string) => void
  onExtract: () => void
  extracting: boolean
  error: string | null
  article: ArticleExtractResponse | null
  text: string
  onTextChange: (value: string) => void
  running: boolean
}

/** Article-mode body of the speech composer: URL row, then a compact, expandable summary. */
export function PlaygroundSpeechArticleInput({
  url,
  onUrlChange,
  onExtract,
  extracting,
  error,
  article,
  text,
  onTextChange,
  running,
}: Props) {
  const [editing, setEditing] = useState(false)
  const host = article ? getUrlHost(article.finalUrl) : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (url.trim() && !extracting && !running) onExtract()
  }

  return (
    <div className={cn('flex flex-col', running && 'opacity-60')}>
      <form className="flex items-center gap-2.5 border-b border-border px-3.5 py-2" onSubmit={submit}>
        <LinkIcon className="size-3 shrink-0 text-fg-faint" strokeWidth={2} aria-hidden="true" />
        <label
          htmlFor="pg-speech-article-url"
          className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-faint"
        >
          url
        </label>
        <input
          id="pg-speech-article-url"
          type="url"
          className="min-w-0 flex-1 border-0 bg-transparent py-1 font-mono text-[13px] text-fg outline-none placeholder:text-fg-faint disabled:cursor-not-allowed"
          placeholder="https://example.com/article"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          disabled={running}
        />
        {article ? (
          <button
            type="submit"
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-sm bg-surface-2 px-2.5 font-mono text-[11px] text-fg-muted transition-[background-color,color,transform] duration-100 hover:bg-surface-3 hover:text-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!url.trim() || extracting || running}
          >
            {extracting ? (
              <Loader2 className="size-3 animate-spin" strokeWidth={2} aria-hidden="true" />
            ) : (
              <RotateCw className="size-3" strokeWidth={2} aria-hidden="true" />
            )}
            Re-extract
          </button>
        ) : null}
      </form>

      {error ? <div className="px-3.5 pt-2.5 font-mono text-[11px] text-err">{error}</div> : null}

      {article ? (
        <div className="flex flex-col gap-1.5 px-3.5 pt-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate text-[13px] font-semibold text-fg">{article.title ?? host}</span>
            <span className="shrink-0 font-mono text-[11px] text-fg-dim">
              {article.siteName ?? host} · {article.wordCount.toLocaleString()} words
            </span>
            {article.truncated ? (
              <span className="shrink-0 rounded-sm bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] text-warn">
                trimmed to {article.text.length.toLocaleString()} chars
              </span>
            ) : null}
            <button
              type="button"
              className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[11px] text-accent transition-opacity duration-100 hover:opacity-80"
              onClick={() => setEditing((value) => !value)}
              aria-expanded={editing}
              aria-controls="pg-speech-article-text"
            >
              {editing ? 'done' : 'edit text'}
              <ChevronDown
                className={cn('size-3 transition-transform duration-150 ease-out', editing && 'rotate-180')}
                strokeWidth={2}
                aria-hidden="true"
              />
            </button>
          </div>
          {editing ? (
            <textarea
              id="pg-speech-article-text"
              aria-label="Article text to read"
              className="h-[18rem] resize-none overflow-y-auto border-0 bg-transparent p-0 text-[13px] leading-6 text-fg outline-none"
              value={text}
              onChange={(e) => onTextChange(e.target.value)}
              disabled={running}
              spellCheck={false}
            />
          ) : (
            <p className="line-clamp-2 text-[13px] leading-6 text-fg-dim">{text}</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
