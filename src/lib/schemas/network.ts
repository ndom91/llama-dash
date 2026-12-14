import * as v from 'valibot'

const Port = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535))

export const NetworkProxySettingsSchema = v.object({
  enabled: v.boolean(),
  allowedPorts: v.pipe(v.array(Port), v.maxLength(64)),
  /** Off by default: lets agents reach loopback, LAN, link-local and cloud metadata addresses. */
  allowPrivateDestinations: v.boolean(),
  idleTimeoutSeconds: v.pipe(v.number(), v.integer(), v.minValue(10), v.maxValue(86_400)),
  retentionDays: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650)),
})

export type NetworkProxySettings = v.InferOutput<typeof NetworkProxySettingsSchema>

export const UpdateNetworkProxySettingsBodySchema = v.partial(NetworkProxySettingsSchema)

export type UpdateNetworkProxySettingsBody = v.InferOutput<typeof UpdateNetworkProxySettingsBodySchema>

export const DEFAULT_NETWORK_PROXY_SETTINGS: NetworkProxySettings = {
  enabled: false,
  allowedPorts: [443],
  allowPrivateDestinations: false,
  idleTimeoutSeconds: 600,
  retentionDays: 14,
}

/** Parses the stored `network_proxy` setting; invalid or missing fields fall back to defaults. */
export function parseNetworkProxySetting(raw: string | null): NetworkProxySettings {
  if (raw == null) return { ...DEFAULT_NETWORK_PROXY_SETTINGS }
  try {
    const result = v.safeParse(UpdateNetworkProxySettingsBodySchema, JSON.parse(raw))
    return result.success
      ? { ...DEFAULT_NETWORK_PROXY_SETTINGS, ...result.output }
      : { ...DEFAULT_NETWORK_PROXY_SETTINGS }
  } catch {
    return { ...DEFAULT_NETWORK_PROXY_SETTINGS }
  }
}

export const NETWORK_OUTCOMES = [
  'ok',
  'auth_failed',
  'denied',
  'dns_failed',
  'connect_failed',
  'idle_timeout',
  'error',
] as const

export const NetworkOutcomeSchema = v.picklist(NETWORK_OUTCOMES)

export type NetworkOutcome = v.InferOutput<typeof NetworkOutcomeSchema>

export const NetworkConnectionSchema = v.object({
  id: v.string(),
  startedAt: v.string(),
  durationMs: v.number(),
  keyId: v.nullable(v.string()),
  keyName: v.nullable(v.string()),
  clientHost: v.nullable(v.string()),
  userAgent: v.nullable(v.string()),
  targetHost: v.string(),
  targetPort: v.number(),
  resolvedIp: v.nullable(v.string()),
  outcome: NetworkOutcomeSchema,
  statusCode: v.number(),
  bytesUp: v.number(),
  bytesDown: v.number(),
  connectMs: v.nullable(v.number()),
  error: v.nullable(v.string()),
})

export type NetworkConnection = v.InferOutput<typeof NetworkConnectionSchema>

export const NetworkConnectionsPageSchema = v.object({
  items: v.array(NetworkConnectionSchema),
  nextCursor: v.nullable(v.string()),
})

export type NetworkConnectionsPage = v.InferOutput<typeof NetworkConnectionsPageSchema>

export const NETWORK_SUMMARY_WINDOWS = ['1h', '24h', '7d'] as const

export const NetworkSummaryWindowSchema = v.picklist(NETWORK_SUMMARY_WINDOWS)

export type NetworkSummaryWindow = v.InferOutput<typeof NetworkSummaryWindowSchema>

export const NetworkSummaryHostSchema = v.object({
  targetHost: v.string(),
  connections: v.number(),
  denied: v.number(),
  bytesUp: v.number(),
  bytesDown: v.number(),
  lastSeenAt: v.string(),
})

export const NetworkSummaryKeySchema = v.object({
  keyId: v.nullable(v.string()),
  keyName: v.nullable(v.string()),
  connections: v.number(),
  denied: v.number(),
  bytesUp: v.number(),
  bytesDown: v.number(),
  hosts: v.number(),
})

export const NetworkSummarySchema = v.object({
  window: NetworkSummaryWindowSchema,
  totals: v.object({
    connections: v.number(),
    denied: v.number(),
    bytesUp: v.number(),
    bytesDown: v.number(),
    hosts: v.number(),
  }),
  topHosts: v.array(NetworkSummaryHostSchema),
  keys: v.array(NetworkSummaryKeySchema),
})

export type NetworkSummary = v.InferOutput<typeof NetworkSummarySchema>
