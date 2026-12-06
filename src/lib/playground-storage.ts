import * as v from 'valibot'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type ChatMessage, ChatMessageSchema, type SamplingParams, SamplingParamsSchema } from './schemas/playground'

const LS_MESSAGES = 'playground-messages'
const LS_MODEL = 'playground-model'
const LS_SYSTEM = 'playground-system-prompt'
const LS_SAMPLING_OVERRIDES = 'playground-sampling-overrides'

export const DEFAULT_SAMPLING: SamplingParams = {
  temperature: 0.7,
  topP: 0.95,
  topK: 40,
  maxTokens: 2048,
  frequencyPenalty: 0,
  presencePenalty: 0,
  stopSequences: [],
  seed: null,
  n: 1,
  stream: true,
  responseFormat: 'text',
  logprobs: false,
  reasoningMode: 'default',
  reasoningEffort: null,
}

const PartialSamplingParamsSchema = v.partial(SamplingParamsSchema)
const OutputOverridesSchema = v.pick(PartialSamplingParamsSchema, ['seed', 'n', 'stream', 'responseFormat', 'logprobs'])
const NonSliderOverridesSchema = v.object({
  ...OutputOverridesSchema.entries,
  reasoningMode: PartialSamplingParamsSchema.entries.reasoningMode,
  reasoningEffort: PartialSamplingParamsSchema.entries.reasoningEffort,
})

function loadJson<T>(key: string, schema: v.GenericSchema<T>, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return v.parse(schema, JSON.parse(raw))
  } catch {
    return fallback
  }
}

export function loadString(key: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  return localStorage.getItem(key) ?? fallback
}

export function usePlaygroundStorage() {
  const [messages, setMessages] = useState<Array<ChatMessage>>(() =>
    loadJson(LS_MESSAGES, v.array(ChatMessageSchema), []),
  )
  const [model, setModelState] = useState(() => loadString(LS_MODEL, ''))
  const [systemPrompt, setSystemPromptState] = useState(() => loadString(LS_SYSTEM, ''))
  const [samplingOverrides, setSamplingOverrides] = useState<Partial<SamplingParams>>(() => ({
    ...loadJson(
      LS_SAMPLING_OVERRIDES,
      PartialSamplingParamsSchema,
      loadJson('playground-sampling', NonSliderOverridesSchema, {}),
    ),
    stopSequences: [],
  }))

  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const persistMessages = useCallback((nextMessages: Array<ChatMessage>) => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      localStorage.setItem(LS_MESSAGES, JSON.stringify(nextMessages))
    }, 500)
  }, [])

  useEffect(() => {
    persistMessages(messages)
  }, [messages, persistMessages])

  const setModel = useCallback((value: string) => {
    setModelState(value)
    localStorage.setItem(LS_MODEL, value)
    setSamplingOverrides((prev) => v.parse(OutputOverridesSchema, prev))
  }, [])

  const setSystemPrompt = useCallback((value: string) => {
    setSystemPromptState(value)
    localStorage.setItem(LS_SYSTEM, value)
  }, [])

  useEffect(() => {
    localStorage.setItem(LS_SAMPLING_OVERRIDES, JSON.stringify(samplingOverrides))
  }, [samplingOverrides])

  const setSampling = useCallback((overrides: Partial<SamplingParams>) => {
    setSamplingOverrides((prev) => ({ ...prev, ...overrides }))
  }, [])

  const resetSampling = useCallback(() => {
    setSamplingOverrides((prev) => v.parse(NonSliderOverridesSchema, prev))
  }, [])

  const clearMessages = useCallback(() => {
    setMessages([])
    localStorage.removeItem(LS_MESSAGES)
  }, [])

  return {
    messages,
    setMessages,
    clearMessages,
    model,
    setModel,
    systemPrompt,
    setSystemPrompt,
    samplingOverrides,
    setSampling,
    resetSampling,
  }
}
