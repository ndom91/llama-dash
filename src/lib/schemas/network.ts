import * as v from 'valibot'

const Port = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535))

export const NetworkProxySettingsSchema = v.object({
  enabled: v.boolean(),
  allowedPorts: v.pipe(v.array(Port), v.maxLength(64)),
  /** Off by default: lets agents reach loopback, LAN, link-local and cloud metadata addresses. */
  allowPrivateDestinations: v.boolean(),
  idleTimeoutSeconds: v.pipe(v.number(), v.integer(), v.minValue(10), v.maxValue(86_400)),
  retentionDays: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650)),
  /** `host:port` agents should use, when it differs from what the dashboard can infer. Empty = infer. */
  publicAddress: v.pipe(
    v.string(),
    v.trim(),
    v.maxLength(255),
    v.check((value) => value === '' || isHostPort(value), 'Expected host:port'),
  ),
})

const HOST_PORT = /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/

export function isHostPort(value: string): boolean {
  const match = HOST_PORT.exec(value)
  if (!match) return false
  const port = Number(match[2])
  return port >= 1 && port <= 65535
}

/** GET/PATCH response: the stored settings plus the port this process actually listens on. */
export const NetworkProxySettingsResponseSchema = v.object({
  ...NetworkProxySettingsSchema.entries,
  listenPort: v.nullable(Port),
})

export type NetworkProxySettingsResponse = v.InferOutput<typeof NetworkProxySettingsResponseSchema>

export type NetworkProxySettings = v.InferOutput<typeof NetworkProxySettingsSchema>

export const UpdateNetworkProxySettingsBodySchema = v.partial(NetworkProxySettingsSchema)

export type UpdateNetworkProxySettingsBody = v.InferOutput<typeof UpdateNetworkProxySettingsBodySchema>

export const DEFAULT_NETWORK_PROXY_SETTINGS: NetworkProxySettings = {
  enabled: false,
  allowedPorts: [443],
  allowPrivateDestinations: false,
  idleTimeoutSeconds: 600,
  retentionDays: 14,
  publicAddress: '',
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

export const NETWORK_DENIAL_REASONS = ['invalid_target', 'disabled', 'port', 'capacity', 'private_address'] as const
export type NetworkDenialReason = (typeof NETWORK_DENIAL_REASONS)[number]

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
  denialReason: v.nullable(v.picklist(NETWORK_DENIAL_REASONS)),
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
  /** Matching row count; only on the first page (no cursor). */
  total: v.optional(v.number()),
})

export type NetworkConnectionsPage = v.InferOutput<typeof NetworkConnectionsPageSchema>

/** Key filter value for rows logged without a key (rejected credentials, invalid targets). */
export const NETWORK_NO_KEY = 'none'

/** Outcomes that are informational or the client's fault, drawn in the warning tone. */
export const NETWORK_WARN_OUTCOMES: ReadonlySet<NetworkOutcome> = new Set(['auth_failed', 'idle_timeout'])

export const NetworkHistogramBucketSchema = v.object({
  timestamp: v.number(),
  ok: v.number(),
  warn: v.number(),
  err: v.number(),
})

export type NetworkHistogramBucket = v.InferOutput<typeof NetworkHistogramBucketSchema>

export const NetworkSummarySchema = v.object({
  totals: v.object({
    connections: v.number(),
    /** Everything except ok and idle_timeout. */
    denied: v.number(),
    bytesUp: v.number(),
    bytesDown: v.number(),
  }),
  buckets: v.array(NetworkHistogramBucketSchema),
  bucketMs: v.number(),
  earliestRetainedAt: v.nullable(v.number()),
  /** Per-option counts over the time range and host search only, so unchecked options keep their counts. */
  facets: v.object({
    keys: v.array(v.object({ keyId: v.nullable(v.string()), keyName: v.nullable(v.string()), count: v.number() })),
    outcomes: v.array(v.object({ outcome: NetworkOutcomeSchema, count: v.number() })),
    hosts: v.array(v.object({ host: v.string(), count: v.number() })),
    ports: v.array(v.object({ port: v.number(), count: v.number() })),
  }),
  openTunnels: v.number(),
  /** Whether any connection has ever been logged; false shows the "waiting" empty state. */
  everLogged: v.boolean(),
})

export type NetworkSummary = v.InferOutput<typeof NetworkSummarySchema>
