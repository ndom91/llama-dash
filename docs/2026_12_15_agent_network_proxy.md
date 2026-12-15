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
  drop when full). Each flush inserts its batch in one transaction. Committed
  rows emit `network.completed`. Failed batches count towards dropped logs.
- The 512 slots cover pending and established tunnels. The open gauge counts
  established tunnels only. DNS and TCP share a 10-second setup deadline.
  Shutdown cuts both phases and discards late DNS answers. A socket error after
  the handshake keeps status 200 and records outcome `error`. Failed TCP dials
  retain `connectMs`.

## Limits

- `HTTPS_PROXY` is voluntary. Processes that ignore it, or use SSH (for example a
  gitconfig `url.git@github.com:.insteadOf https://github.com/` rewrite), go
  direct. Guaranteed coverage needs network enforcement, such as a container
  whose only egress is llama-dash.
- Only the destination is visible: no URL paths, methods, status codes or bodies.
- Agents behind a reverse proxy aren't supported; reverse proxies don't forward
  CONNECT. `client_host` is the socket peer, not `X-Forwarded-For`.

## Network page

- `/network` shares the Requests filter sidebar, traffic chart controls and log
  header. Press `/` to search by host. Clearing filters preserves the timeframe.
  Filters and traffic collapse on small screens. The stats strip and the
  ok/warn/err legend show tunnel activity.
- The virtualized table highlights live insertions and shows duration bars on
  desktop. Columns adapt to the space left by the sidebar and the 380px push
  drawer opened by `?net=`. Below `xl` the drawer becomes a full-screen modal
  sheet. Phone rows use two lines.
- The drawer shows the CONNECT response code, a millisecond start time, and
  total elapsed time including setup. TCP connect is part of that total.
  Failure explanations appear above metrics. The ID copy button copies the full ID.
- Related connections use the active time range and selected histogram intervals.
  The host, key, client and same-key denial views ignore other filters. **View all**
  replaces those filters. Drawer filter buttons narrow the existing search.
  Drawer host actions use `hostExact=true` with `host`. Editing the host search
  switches back to substring matching. The full-screen sheet closes when a filter
  is applied so the results are visible.
- The drawer uses the outcome, status code and nullable `denial_reason` from
  migration 0051. Older rows retain their raw diagnostics. Private-destination
  denials store the offending address in `resolved_ip` so the drawer can name the
  range.
- Active lists merge completed rows every 250ms, ordered by start time. The
  summary and related rows refresh at most once every five seconds during traffic.
  Reconnects, key-name changes and `network.pruned` resync cached rows.
- Credential-less 407s are never logged, so the auth drawer only covers rejected
  keys, not "missing Proxy-Authorization".
- Row IDs are ULIDs seeded from `started_at`, so newest-first by ID matches the
  TIME column even though long tunnels are written when they close. The API
  decodes the timestamp from the cursor to seek the `(started_at, id)` index.
  The main list uses `includeTotal=false` and reads the count from the summary.
  Run `NETWORK_BENCHMARK=1 pnpm test src/server/admin/network-connections.test.ts`
  for a disposable 100,000-row in-memory benchmark.
- The histogram ignores its own `ranges` selection; stats and the table respect it.
- The advertised proxy address is the page's hostname plus the server's real
  listen port (`listenPort` on the settings response), because the browser's own
  port is the reverse proxy's when the dashboard is served behind one. The env
  snippet then warns that agents must reach llama-dash directly. The
  `publicAddress` setting (`host:port`) overrides this for Docker port mappings
  and split DNS. The scheme stays `http://`: forward proxies are plain HTTP and
  the agent's TLS runs inside the tunnel.
- Not done: `tunnels/s` in the global TopBar (it still shows `req/s`), live rows
  for tunnels that are still open, and a grouped hosts view.

## Follow-ups

- Connect page snippets for agent HTTPS_PROXY setup.
- Per-key egress allow/deny lists, modelled on `allowedMcpRelays`.
- Plain-HTTP `HTTP_PROXY` support.
- Opt-in per-host TLS interception for full request visibility.
- Read the TLS ClientHello SNI to flag a CONNECT-host/SNI mismatch.
