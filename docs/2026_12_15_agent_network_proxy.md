# Agent network proxy (metadata only)

llama-dash already logs agents' inference traffic. This adds visibility into
everything else they reach over the network (`curl`, `git`, package installs,
web fetches, telemetry) by acting as a standard HTTP forward proxy.

## How agents use it

```sh
HTTPS_PROXY=http://agent:sk-your-key@llama-dash:5173
NO_PROXY=llama-dash,localhost,127.0.0.1
```

The username is ignored and the password is the llama-dash API key. Clients
send it as `Proxy-Authorization: Basic …`; `Bearer` also works.

Verified on 2026-12-15: curl, git over HTTPS (it sends an unauthenticated
CONNECT first and retries after the 407), and Node `fetch` with
`NODE_USE_ENV_PROXY=1`. Without that variable, plain Node ignores
`HTTPS_PROXY`. Claude Code, Codex and opencode handle proxy env vars
themselves; check their userinfo auth before relying on it.

## Design decisions

- **Separate `network_connections` table**, not a third `requests.request_class`.
  `requests` is shaped around inference (tokens, cost, routing, bodies), its
  queries and rollups assume `inference`/`mcp_relay`, and tunnel volume is high.
- **CONNECT only.** srvx/Vite hand only fetch requests to `src/server.ts`;
  `connect` events are routed to `globalThis.__llamaDashConnect`, the same way
  WebSocket upgrades use `__llamaDashUpgrade`. Plain-HTTP absolute-form proxy
  requests would land in the TanStack handler and aren't supported.
- **Safe by default.** Disabled until enabled in settings. A valid key is always
  required (no "open when no keys exist" mode). Port allow-list defaults to 443.
  DNS is resolved once and any private, loopback, link-local, CGNAT or ULA
  answer refuses the host. `net.connect` gets a lookup returning only the vetted
  addresses, so happy-eyeballs (`autoSelectFamily`) can race IPv4/IPv6 without an
  unchecked second lookup. Without this, IPv6-first answers cost about 1.7s on
  networks with broken v6.
- **Credential-less 407s aren't logged.** They're the normal challenge before an
  authenticated retry, so logging them doubled rows for git. They still count in
  `llama_dash_network_tunnels_total{outcome="auth_failed"}`. Wrong, revoked or
  malformed credentials are logged.
- **One row per tunnel, written on close** through a bounded queue (1000 rows,
  drop when full), mirroring the request log. Shutdown cuts open tunnels so each
  one is logged and HTTP server close can finish.

## Limits

- `HTTPS_PROXY` is voluntary. Processes that ignore it, or use SSH (for example a
  gitconfig `url.git@github.com:.insteadOf https://github.com/` rewrite), go
  direct. Guaranteed coverage needs network enforcement, such as a container
  whose only egress is llama-dash.
- Only the destination is visible: no URL paths, methods, status codes or bodies.
- Agents behind a reverse proxy aren't supported; reverse proxies don't forward
  CONNECT. `client_host` is the socket peer, not `X-Forwarded-For`.

## Follow-ups

- UI (list, summary, settings, Connect snippets).
- Per-key egress allow/deny lists, modelled on `allowedMcpRelays`.
- Plain-HTTP `HTTP_PROXY` support.
- Opt-in per-host TLS interception for full request visibility.
- Read the TLS ClientHello SNI to flag a CONNECT-host/SNI mismatch.
