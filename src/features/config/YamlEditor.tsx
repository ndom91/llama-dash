import { isNode, parseDocument } from 'yaml'
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { contextFlagPattern } from '../../lib/context-flag'
import { highlightYaml, highlightedToJsx } from './configUtils'

type Props = {
  contextModel?: string
  value: string
  onChange: (v: string) => void
}

export function YamlEditor({ value, onChange, contextModel }: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const preRef = useRef<HTMLPreElement>(null)
  const lineNumbersRef = useRef<HTMLDivElement>(null)

  const deferredValue = useDeferredValue(value)
  const lineCount = useMemo(() => countLines(value), [value])
  const highlighted = useMemo(() => highlightYaml(deferredValue), [deferredValue])

  const syncScroll = useCallback(() => {
    const ta = textareaRef.current
    const pre = preRef.current
    const lineNumbers = lineNumbersRef.current
    if (!ta || !pre || !lineNumbers) return
    // The textarea reserves space for its scrollbars; the overlay hides its own.
    // Without mirroring that gutter the overlay's client box is taller, so it
    // bottoms out a scrollbar-height early and the highlighted text drifts out
    // of alignment near the end of the file.
    pre.style.borderBottomWidth = `${ta.offsetHeight - ta.clientHeight}px`
    pre.style.borderRightWidth = `${ta.offsetWidth - ta.clientWidth}px`
    pre.scrollTop = ta.scrollTop
    pre.scrollLeft = ta.scrollLeft
    lineNumbers.scrollTop = ta.scrollTop
  }, [])

  // No dep list: content changes are what make the scrollbars appear or
  // disappear, so the gutters have to be re-measured after every render.
  useLayoutEffect(() => {
    syncScroll()
  })

  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    const observer = new ResizeObserver(syncScroll)
    observer.observe(ta)
    return () => observer.disconnect()
  }, [syncScroll])

  // The diagnosis link should land on this model's flag, even with quoted
  // YAML keys or a multi-line command. Never reposition while editing.
  const selectedModel = useRef<string>(undefined)
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || !contextModel || selectedModel.current === contextModel) return
    selectedModel.current = contextModel
    const model = parseDocument(value).getIn(['models', contextModel], true)
    if (!isNode(model) || !model.range) return
    const [start, end] = model.range
    const flag = contextFlagPattern.exec(value.slice(start, end))
    const offset = start + (flag?.index ?? 0)
    textarea.focus({ preventScroll: true })
    textarea.setSelectionRange(offset, offset + (flag?.[0].length ?? 0))
    const line = value.slice(0, offset).split('\n').length - 1
    textarea.scrollTop = Math.max(0, line - 4) * parseFloat(getComputedStyle(textarea).lineHeight)
    syncScroll()
  }, [contextModel, value, syncScroll])

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const ta = e.currentTarget
      const start = ta.selectionStart
      const end = ta.selectionEnd
      const before = value.slice(0, start)
      const after = value.slice(end)
      const next = `${before}  ${after}`
      onChange(next)
      requestAnimationFrame(() => {
        ta.selectionStart = start + 2
        ta.selectionEnd = start + 2
      })
    }
  }

  return (
    <div className="flex min-h-0 flex-1 font-mono text-[13px] leading-[1.6]">
      <div
        ref={lineNumbersRef}
        className="flex min-w-11 flex-col overflow-hidden border-r border-border bg-surface-3 py-3 text-right tabular-nums text-fg-faint select-none"
        aria-hidden="true"
      >
        {Array.from({ length: lineCount }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: line numbers are sequential and never reorder
          <span key={i} className="px-2.5 pl-2 text-[11px] leading-[20.8px]">
            {i + 1}
          </span>
        ))}
      </div>
      <div className="relative flex-1 overflow-hidden">
        {/* biome-ignore format: whitespace inside <pre> shifts the highlight overlay */}
        <pre ref={preRef} className="config-highlight" aria-hidden="true">{highlightedToJsx(highlighted)}{'\n'}</pre>
        <textarea
          ref={textareaRef}
          className="config-textarea"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>
    </div>
  )
}

function countLines(value: string) {
  let lines = 1
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) === 10) lines++
  }
  return lines
}
