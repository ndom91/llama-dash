import * as v from 'valibot'
import { InferenceHardwareSchema } from '../../lib/schemas/inference-hardware.ts'
import { config } from '../config.ts'
import {
  LlamaServerModelsSchema,
  LlamaServerPropsSchema,
  ModelsListResponseSchema,
  type OpenAiModel,
  PerformanceResponseSchema,
  type RunningModel,
  RunningResponseSchema,
  VersionResponseSchema,
} from './schemas.ts'

export type { OpenAiModel, RunningModel }

const POLL_TIMEOUT_MS = 5_000

const PauseStateSchema = v.object({ paused: v.boolean() })

class LlamaSwapError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const callRaw = async (path: string, init?: RequestInit): Promise<Response> => {
  const res = await fetch(`${config.inferenceBaseUrl}${path}`, init)
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new LlamaSwapError(res.status, `llama-swap ${path} -> ${res.status}: ${body.slice(0, 200)}`)
  }
  return res
}

const callText = async (path: string, init?: RequestInit): Promise<string> => (await callRaw(path, init)).text()

const callJson = async <T>(
  path: string,
  schema: v.BaseSchema<unknown, T, v.BaseIssue<unknown>>,
  init?: RequestInit,
): Promise<T> => v.parse(schema, await (await callRaw(path, init)).json())

export const llamaSwap = {
  listModels: () => callJson('/v1/models', ModelsListResponseSchema),
  listRunning: () => callJson('/running', RunningResponseSchema, { signal: AbortSignal.timeout(POLL_TIMEOUT_MS) }),
  unloadModel: (id: string) => callText(`/api/models/unload/${encodeURIComponent(id)}`, { method: 'POST' }),
  loadModel: (id: string) => callText(`/upstream/${encodeURIComponent(id)}/`),
  unloadAll: () => callJson('/api/models/unload', v.object({ msg: v.string() }), { method: 'POST' }),
  pause: () => callJson('/api/models/pause', PauseStateSchema, { method: 'POST' }),
  resume: () => callJson('/api/models/resume', PauseStateSchema, { method: 'POST' }),
  // The model can stop between checking /running and reading its template.
  props: (id: string) =>
    callJson(`/props?model=${encodeURIComponent(id)}&autoload=false`, LlamaServerPropsSchema, {
      signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
    }),
  // Only call for running models: /upstream/<id>/ starts a stopped model.
  upstreamModels: (id: string) =>
    callJson(`/upstream/${encodeURIComponent(id)}/v1/models`, LlamaServerModelsSchema, {
      signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
    }),
  health: () => callText('/health'),
  version: () => callJson('/api/version', VersionResponseSchema),
  hardware: () => callJson('/api/hardware', InferenceHardwareSchema),
  async performance(after?: string) {
    const read = (query: string) =>
      callJson(`/api/performance${query}`, PerformanceResponseSchema, {
        signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
      })
    try {
      return await read(after ? `?after=${encodeURIComponent(after)}` : '')
    } catch (error) {
      // A live upgrade or rollback can change the cursor format between ticks.
      if (after && error instanceof LlamaSwapError && error.status === 400) return read('')
      throw error
    }
  },
}
