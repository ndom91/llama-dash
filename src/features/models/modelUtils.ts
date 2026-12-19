import { contextFlagPattern } from '../../lib/context-flag'

export function formatTtl(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}

export function parseModelConfigSnippet(snippet: string | null) {
  if (!snippet) return { aliases: [] as Array<string>, ctxSize: null as string | null, port: null as string | null }

  const aliasesMatch = snippet.match(/aliases:\s*\[([^\]]+)\]/)
  const ctxMatch = contextFlagPattern.exec(snippet)
  const portMatch = snippet.match(/--port\s+(\$\{PORT\}|\d+)/)

  return {
    aliases: aliasesMatch ? aliasesMatch[1].split(',').map((part) => part.trim()) : [],
    ctxSize: ctxMatch ? Number(ctxMatch[1]).toLocaleString() : null,
    port: portMatch ? portMatch[1] : null,
  }
}

const paramCountFormatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** Parameter count as `1.7B` / `270M`. */
export function formatParamCount(count: number): string {
  return paramCountFormatter.format(count)
}

export function formatContextLength(contextLength: number | null | undefined): string | null {
  if (contextLength == null) return null
  if (contextLength >= 1024) {
    const whole = contextLength / 1024
    return Number.isInteger(whole) ? `${whole}K` : `${whole.toFixed(1)}K`
  }
  return contextLength.toLocaleString()
}

export function formatCapabilityLabel(value: string): string {
  return value.replaceAll('_', ' ').toUpperCase()
}

export function getModelCapabilityBadges(model: {
  capabilities: {
    inputModalities: Array<string>
    outputModalities: Array<string>
    flags: Array<string>
    supportedParameters: Array<string>
  }
}): Array<string> {
  const badges = [
    ...model.capabilities.inputModalities.map((modality) => `${modality} in`),
    ...model.capabilities.outputModalities.map((modality) => `${modality} out`),
    ...model.capabilities.flags,
  ]
  return [...new Set(badges)]
}

export function hasModelCapabilities(model: Parameters<typeof getModelCapabilityBadges>[0]): boolean {
  return (
    model.capabilities.inputModalities.length > 0 ||
    model.capabilities.outputModalities.length > 0 ||
    model.capabilities.flags.length > 0 ||
    model.capabilities.supportedParameters.length > 0
  )
}
