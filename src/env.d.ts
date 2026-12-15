declare const __GIT_COMMIT__: string

// Set by src/server.ts. Returns false when the upgrade is not for llama-dash.
declare var __llamaDashUpgrade:
  | ((req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => boolean)
  | undefined

// Set by src/server.ts. Handles every CONNECT (forward proxy tunnels); always returns true.
declare var __llamaDashConnect:
  | ((req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => boolean)
  | undefined

// Set by src/server.ts. Cuts open CONNECT tunnels (logging each) so HTTP server close can finish.
declare var __llamaDashCloseTunnels: (() => void) | undefined

// Set by src/server.ts. Writes queued request logs before the process exits.
/** Port the HTTP server (and so the CONNECT proxy) listens on, set by prod-server.mjs or the dev plugin. */
declare var __llamaDashListenPort: number | undefined

declare var __llamaDashShutdown: (() => Promise<void>) | undefined
