import type { ApiModel } from '../../lib/schemas/model'
import { inferenceBackend, type BackendModel, type BackendRunningModel } from '../inference/backend.ts'

export function extractModelConfig(modelId: string): string | null {
  return inferenceBackend.modelConfigSnippet?.(modelId) ?? null
}

export function buildApiModel(
  model: BackendModel,
  running: BackendRunningModel | undefined,
  configContextLengths: Map<string, number>,
  peerHosts: Map<string, string> = new Map(),
): ApiModel {
  return {
    id: model.id,
    name: model.name,
    kind: model.kind,
    peerId: model.peerId,
    peerHost: model.peerId ? (peerHosts.get(model.peerId) ?? null) : null,
    selector: model.selector,
    contextLength:
      model.contextLength ??
      (model.kind === 'local' ? (running?.contextLength ?? configContextLengths.get(model.id) ?? null) : null),
    state: running?.state ?? (model.running ? 'ready' : 'stopped'),
    running: Boolean(running) || model.running,
    ttl: running?.ttl ?? null,
    capabilities: model.capabilities,
    samplingDefaults: model.samplingDefaults,
  }
}

export function getPeerHosts(): Map<string, string> {
  return inferenceBackend.peerHostHints?.() ?? new Map()
}

export function getConfigContextLengths(): Map<string, number> {
  return inferenceBackend.modelContextLengthHints?.() ?? new Map()
}
