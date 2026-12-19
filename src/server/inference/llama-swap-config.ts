import { readFileSync, statSync } from 'node:fs'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { contextFlagPattern } from '../../lib/context-flag.ts'
import type { SamplingDefaults } from '../../lib/schemas/playground.ts'
import { config } from '../config.ts'

let snapshot: { version: string; hints: ReturnType<typeof configHints> } | undefined

function readConfigHints() {
  const file = config.inferenceConfigFile
  if (!file) return null
  try {
    // Atomic saves replace the inode. In-place edits change the timestamps.
    const { dev, ino, mtimeNs, ctimeNs, size } = statSync(file, { bigint: true })
    const version = `${file}:${dev}:${ino}:${mtimeNs}:${ctimeNs}:${size}`
    if (snapshot?.version === version) return snapshot.hints
    const hints = configHints(parseYaml(readFileSync(file, 'utf-8')))
    snapshot = { version, hints }
    return hints
  } catch {
    snapshot = undefined
    return null
  }
}

function configHints(parsed: unknown) {
  const models = getConfigModels(parsed)
  const lengths = new Map<string, number>()
  const defaults = new Map<string, SamplingDefaults>()
  for (const [id, model] of Object.entries(models ?? {})) {
    const ctxSize = extractCtxSize(model)
    if (ctxSize != null) lengths.set(id, ctxSize)
    if (!model || typeof model !== 'object' || !('cmd' in model) || typeof model.cmd !== 'string') continue
    const sampling = extractSamplingDefaults(model.cmd)
    if (Object.keys(sampling).length > 0) defaults.set(id, sampling)
  }
  const globalTtl =
    parsed && typeof parsed === 'object' && 'globalTTL' in parsed && typeof parsed.globalTTL === 'number'
      ? parsed.globalTTL
      : 0
  return { models, lengths, defaults, hosts: peerHosts(parsed), globalTtl }
}

function getConfigModels(parsed: unknown): Record<string, unknown> | null {
  if (!parsed || typeof parsed !== 'object' || !('models' in parsed)) return null
  const models = parsed.models
  return models && typeof models === 'object' ? (models as Record<string, unknown>) : null
}

function extractModelPath(value: unknown): string | null {
  const snippet = typeof value === 'string' ? value : value == null ? null : stringifyYaml(value, { indent: 2 })
  if (typeof snippet !== 'string') return null
  const match = snippet.match(/--model(?:\s+|=)(?:"([^"]+)"|'([^']+)'|(\S+))/)
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function getLlamaSwapModelLogNames(modelId: string): Array<string> {
  const models = readConfigHints()?.models
  const modelConfig = models?.[modelId]
  if (!modelConfig) return [modelId]

  const candidates = new Set([modelId])
  const modelPath = extractModelPath(modelConfig)
  if (modelPath) {
    candidates.add(modelPath)
    candidates.add(basename(modelPath))
  }
  return [...candidates]
}

export function getModelTtl(modelId: string) {
  const hints = readConfigHints()
  const model = hints?.models?.[modelId]
  if (!model || typeof model !== 'object') return
  if ('ttl' in model && typeof model.ttl === 'number' && model.ttl >= 0) return model.ttl
  return hints?.globalTtl
}

export function getLlamaSwapModelConfigSnippet(modelId: string): string | null {
  const models = readConfigHints()?.models
  if (!models?.[modelId]) return null
  return stringifyYaml({ [modelId]: models[modelId] }, { indent: 2 })
}

export function getLlamaSwapConfigContextLengths(): Map<string, number> {
  return new Map(readConfigHints()?.lengths)
}

export function extractCtxSize(value: unknown): number | null {
  const snippet = typeof value === 'string' ? value : value == null ? null : stringifyYaml(value, { indent: 2 })
  if (typeof snippet !== 'string') return null
  const match = contextFlagPattern.exec(snippet)
  return match ? Number(match[1]) : null
}

const samplingFlags = new Map<string, keyof SamplingDefaults>([
  ['--temp', 'temperature'],
  ['--temperature', 'temperature'],
  ['--top-p', 'topP'],
  ['--top-k', 'topK'],
  ['--min-p', 'minP'],
  ['-n', 'maxTokens'],
  ['--predict', 'maxTokens'],
  ['--n-predict', 'maxTokens'],
  ['--frequency-penalty', 'frequencyPenalty'],
  ['--presence-penalty', 'presencePenalty'],
])

export function extractSamplingDefaults(cmd: string): SamplingDefaults {
  const defaults: SamplingDefaults = {}
  const args = cmd.replace(/\\\r?\n/g, '').match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\\[\s\S]|[^\s"'\\])+/g) ?? []

  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--') break
    const equals = arg.indexOf('=')
    const flag = equals < 0 ? arg : arg.slice(0, equals)
    const key = samplingFlags.get(flag)
    if (!key) continue

    const raw = (equals < 0 ? args[i + 1] : arg.slice(equals + 1))?.replace(/^(['"])(.*)\1$/, '$2')
    if (!raw || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) continue
    const value = Number(raw)
    if (!Number.isFinite(value)) continue
    if (equals < 0) i++
    if ((key === 'topK' || key === 'maxTokens') && !Number.isSafeInteger(value)) continue
    if ((key === 'topP' || key === 'minP') && (value < 0 || value > 1)) continue
    // Let llama-server apply its configured prediction limit for special values like -1.
    if (key === 'maxTokens' && value <= 0) defaults.maxTokens = null
    else defaults[key] = value
  }
  return defaults
}

export function getLlamaSwapSamplingDefaults(): Map<string, SamplingDefaults> {
  return new Map(readConfigHints()?.defaults)
}

export function getLlamaSwapPeerHosts(): Map<string, string> {
  return new Map(readConfigHints()?.hosts)
}

/** Maps llama-swap `peers:` ids to the host of their `proxy` URL. */
function peerHosts(parsed: unknown) {
  const hosts = new Map<string, string>()
  if (!parsed || typeof parsed !== 'object' || !('peers' in parsed)) return hosts
  const peers = parsed.peers
  if (!peers || typeof peers !== 'object') return hosts
  for (const [peerId, peerConfig] of Object.entries(peers as Record<string, unknown>)) {
    if (!peerConfig || typeof peerConfig !== 'object' || !('proxy' in peerConfig)) continue
    const proxy = peerConfig.proxy
    if (typeof proxy === 'string' && URL.canParse(proxy)) hosts.set(peerId, new URL(proxy).host)
  }
  return hosts
}
