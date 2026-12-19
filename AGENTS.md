# AGENTS

Notes for agents (and humans operating as agents) working on this repo.

## What this is

llama-dash is a dashboard UI plus a logging, auth-ready proxy for a local
inference backend. The implemented backend is currently
[llama-swap](https://github.com/mostlygeek/llama-swap), fronting llama.cpp
models through its `/v1/*` OpenAI/Anthropic-compatible endpoint. Feature ideas
and prioritization live in [`next-plan.md`](./next-plan.md).

Short version of goals:

- Single-pane dashboard for a self-hosted llama-swap stack.
- Add proxy features llama-swap doesn't have: API keys, quotas, filters, logging.
- Model lifecycle (load / unload / configure / hot-reload) driven from the UI.
- Keep inference backend integration capability-driven so future runtimes like
  Ollama can be added without weakening the llama-swap/GGUF path.
- Ship as a Docker Compose stack with llama-swap on the private network.

Short version of non-goals:

- We do not run inference. That's the selected inference backend, currently
  llama-swap + llama.cpp.
- Not a multi-tenant SaaS. Single team, single box.
- No distributed deployment.

## Architecture

```
client ──► llama-dash :3000 ──► llama-swap :8080 ──► model servers
           │
           ├─ UI (/)
           ├─ Admin API (/api/*)
           └─ Proxy (/v1/*)  ← also what clients hit
```

One public port. The inference backend is not exposed on the host in the bundled
compose setup. The proxy layer is where auth, ACL, rate-limiting,
policies/filters, and logging all hang off.

## Repo layout

```
src/
  routes/                 — TanStack Router file-routes (UI + __root.tsx)
    index.tsx               · / dashboard home
    models.index.tsx        · /models list + load/unload actions + llama-swap selector routing
    models.$id.tsx          · /models/:id detail (stats, history, config snippet, selector targets)
    requests.index.tsx      · /requests log with filtering, sorting, histogram
    requests.$id.tsx        · /requests/:id detail view with RequestContextRail and RequestAnatomy
    network.tsx             · /network agent egress tunnels (list, stats, histogram, `?net=` drawer)
    usage.tsx               · /usage rolling 24-hour or 7/30/90 UTC-day usage and three configurable breakdowns
    keys.index.tsx          · /keys list with last use + create/revoke/delete
    keys.$id.tsx            · /keys/:id detail (stats, model breakdown, requests)
    attribution.tsx         · /attribution header mapping + client setup examples
    policies.tsx            · /policies model aliases + request limits
    connect.tsx             · /connect client connection examples
    logs.tsx                · /logs raw log viewer (`?q=` pre-fills the search)
    login.tsx               · /login Better Auth username/password + passkey form
  features/               — route-owned UI, one component per file, grouped by feature
    auth/                  · login page
    dashboard/             · dashboard panels + metrics helpers
    connect/               · request-type cards, client chips, model picker; `endpointTypes.ts` maps model capabilities to types, `snippets.ts` is the client availability registry (one `snippets<Type>.ts` per type), `connectSearch.ts` validates `?type&client&model`
    keys/                  · keys list/detail panels and forms
    models/                · models list/detail panels and helpers
    playground/            · playground tabs, rails, and media tools
    attribution/           · attribution settings page + setup examples
    policies/              · routing and request-limit editing panels
    requests/              · request list/detail pages, payload helpers, `use-fresh-row-ids.ts` (live-row highlight), `RequestsFilterSidebar`, and `requestsSearch.ts` (/requests search-param type + validator)
    playground/            · also the Realtime voice tab (`PlaygroundRealtime*.tsx`, hook in `src/lib/use-playground-realtime.ts`, pure audio helpers in `src/lib/realtime-audio.ts`)
    usage/                 · usage page: period switch, input/output chart, breakdown panels, and route/data loading skeletons
    policies/              · routing, credentials, and MCP relays (shared `PolicyPanel` shell)
    network/               · Network page: filter sidebar, stats strip, tunnel histogram, virtualized table, push drawer (`?net=`), ProxyOff/ProxyWaiting empty states; `networkWhy.ts` builds the drawer's plain-language reasons, `networkSearch.ts` validates the URL, `networkRelated.ts` picks the drawer's related rows
    system/                · System page: resource tiles, SVG time-series charts, unified-memory bar, components rail + thresholds, compact detail grid (shared `SystemPanel` + `MetaRow`, helpers in `systemMetrics.ts`)
    config/, logs/         · config editor + log viewer feature-local pieces
  components/             — shared UI components reused across features
    LogFilterSidebar.tsx, LogFilterField.tsx, LogHeader.tsx · shared Requests and Network filters, search shortcut and log header
    Sidebar.tsx             · nav + `g`-leader shortcuts + VRAM-resident readout in footer
    Sparkline.tsx           · SVG sparkline with above-line glow; dim hairline when no activity
    EfficiencyMetrics.tsx   · prompt cache reuse, draft acceptance, optional decode speed
    DurationBar.tsx         · inline latency bar for request tables
    StatusDot.tsx           · animated status indicator (ok/warn/err/idle)
    StatusCell.tsx          · status code + stream badge
    PageHeader.tsx          · reusable kicker + title + subtitle + actions
    Select.tsx              · base-ui single-value select
    MultiSelectFilter.tsx   · all-selected-by-default multi-select filter popover (search, all · none, only, per-option counts)
    ThemeToggle.tsx         · segmented light/dark/system theme control
    Switch.tsx              · on/off toggle (settings rows, Network ProxyOff)
    Checkbox.tsx            · native checkbox with animated tick (`CheckMark` for decorative boxes)
    TextSwap.tsx            · in-place cross-fade for pending button labels
    ShimmerText.tsx         · `.t-shimmer` sweep for loading labels (keeps `data-text` in sync)
    NumberPopIn.tsx         · per-digit pop-in when a stat value changes (not on first render)
    TopBar.tsx, Tooltip.tsx, CopyableCode.tsx
  lib/
    api.ts                — typed client-side fetch wrappers for /api/*
    queries.ts            — TanStack Query hooks (SSE refresh + slow polling fallback, infinite scroll)
    query-keys.ts         — dependency-light shared query keys and cache prefixes
    query-client.ts       — per-root QueryClient factory and payload retention policy wiring
    network-cache-updates.ts — merges completed tunnels into active filtered pages and rebuilds ULID cursors
    inference-timings.ts  — shared llama-server timing counters and token-weighted efficiency for request details, models and Playground
    request-diagnosis.ts  — pure context-window and cold-start diagnoses shared with the admin context read
    request-query-data.ts — schema-derived request-list pagination types and page size
    request-filters.ts    — shared request filter types, key conventions, and live-row matching
    use-admin-events.ts   — EventSource bridge that invalidates query caches from /api/events
    series-color.ts       — accent-derived identity ramp; stable per-entity step assignment
    nav-leader.ts         — `g`-leader pending-state tracker (collision guard + CSS affordance)
    is-typing-target.ts   — shared "is the user typing" guard for global key handlers
    use-skeleton-reveal.ts — true once content replaces a skeleton this component showed (drives `.t-reveal`)
    format.ts             — shared compact-number, version, duration, and rate formatters
    use-copy-to-clipboard.ts — shared copy hook; "copied" feedback only on successful writes
    schemas/              — valibot schemas (single source of truth for API types; import per file, no barrel), incl. `playground.ts`
  server/                 — everything that runs in Node, never shipped to client
    auth.ts               — Better Auth dashboard session config + first-user signup guard + passkeys
    config.ts             — env-var loader (INFERENCE_BASE_URL, DATABASE_PATH, …)
    cpu-poller.ts         — samples inference-host CPU counters from procfs
    gpu-poller.ts         — caches backend GPU snapshots and provides local fallback probes
    system-telemetry.ts   — 10s telemetry tick: 24h in-memory ring (`telemetry-ring.ts`), backend host performance, SSE samples
    system-events.ts      — in-memory System page event log (startup, threshold crossings, log-queue drops)
    admin/analytics.ts    — bounded queue for the read-only SQLite analytics worker (including session page IDs and model-queries.ts), with dashboard reads prioritized over waiting metrics (native TypeScript in dev, vite.analytics.config.ts for production)
    request-stats.ts      — 30-minute rolling inference statistics seeded from SQLite and updated on commit
    model-activity.ts     — 240 sparse per-model buckets per active dashboard preset, seeded by the analytics reader
    model-footprints.ts   — measures per-model accelerator-memory growth on lone model loads
    model-specs.ts        — records weights size, parameter count, and quantization of ready models
    inference/load-timing.ts — correlates modelStatus transitions with active proxy requests
    model-watcher.ts      — polls /running every 15s, writes load/unload events
    db/                   — Drizzle schema, SQLite initialization and startup migrations
    network-proxy/        — agent egress forward proxy: CONNECT lifecycle, Proxy-Authorization parsing, target parsing, SSRF guard, transactional log batches
    proxy/                — /v1/* pass-through: context, handler, auth, body snapshots, transforms, forwarding, usage, queued logging, rate limits
    admin/                — /api/* admin surface: dispatcher plus grouped routes/, requests, model-events, model-detail, key-detail, api-keys, aliases, settings, events
    inference/            — selected inference backend facade plus backend-specific adapters and hints
    llama-swap/performance.ts — normalizes v272 snapshots and v284 device time series
    llama-swap/client.ts  — typed wrapper over llama-swap's HTTP API
    llama-swap/schemas.ts — valibot schemas for llama-swap API responses
    metrics.ts            — Prometheus text exporter for /metrics
    event-loop-delay.ts   — Node event-loop delay sampled every 10 ms in 30 s windows
precompress.mjs           — build-time gzip and Brotli variants for fingerprinted client assets
drizzle/                  — generated SQL migrations (checked in)
data/                     — runtime DB lives here (gitignored)
docker-compose.amd.yaml   — AMD/Vulkan compose setup bundling llama-dash + llama-swap
docker-compose.nvidia.yaml — NVIDIA/CUDA compose setup bundling llama-dash + llama-swap
next-plan.md              — feature ideas and prioritization
```

Keep the proxy layer isolated in `src/server/proxy/*` and the admin surface
in `src/server/admin/*`. Don't merge them — they have different evolution
paths (proxy will grow middleware; admin will grow CRUD).

## How it's wired

- `src/server/proxy/upgrade.ts` — WebSocket upgrade dispatcher. srvx and Vite only hand fetch requests to `src/server.ts`, so `prod-server.mjs` and a dev plugin in `vite.config.ts` route Node `upgrade` events for `/v1/realtime` and `/comfyui/*` to the `globalThis.__llamaDashUpgrade` hook it registers. Shared socket plumbing lives in `ws-common.ts`; `ws-passthrough.ts` pipes UI sockets such as ComfyUI's `/comfyui/ws` unchanged (auth and routing rules apply, one row per session).
- `src/server/network-proxy/*` — agent egress logging. Agents set `HTTPS_PROXY=http://<user>:<key>@<llama-dash>`; `prod-server.mjs` and the `vite.config.ts` dev plugin route Node `connect` events to the `globalThis.__llamaDashConnect` hook. Off by default (`/api/settings/network-proxy`). A valid API key is always required, even when no user keys exist (`Proxy-Authorization` Basic password or Bearer). Credential-less CONNECTs get a `407` challenge that is counted in metrics but not logged, because clients such as git send one before every authenticated retry. Ports must be in `allowedPorts` (default 443). DNS is resolved once and the host is refused if any answer is private, loopback, link-local, CGNAT or ULA, unless `allowPrivateDestinations` is set. `net.connect` gets a lookup that only returns the vetted addresses, so happy-eyeballs works without a second, unchecked lookup. Tunnels are opaque bytes, never decrypted. A slot is reserved before DNS (512 pending and open combined, 10s total setup deadline). One `network_connections` row per tunnel is queued on close, with `network.completed` sent after commit. Idle tunnels close after `idleTimeoutSeconds`. Shutdown cuts pending and open tunnels (`__llamaDashCloseTunnels`), logging each. Plain-HTTP `HTTP_PROXY` (absolute-form requests) is not supported. See [`docs/2026_12_15_agent_network_proxy.md`](./docs/2026_12_15_agent_network_proxy.md).
- `src/server/proxy/realtime.ts` — `/v1/realtime` WebSocket passthrough. Keys come from headers, the `openai-insecure-api-key.<key>` subprotocol, or `?api_key=` (stripped upstream, never logged). Model checks run on `?model=` before the upgrade, or on the first `session.update` naming a model (earlier frames buffered, 8 MiB / 30 s cap). No subprotocols are forwarded upstream because llama-server selects none. One request row per session, logged on close with summed `response.done` usage and per-type event counts instead of bodies. See [`docs/2026_11_14_realtime_proxy.md`](./docs/2026_11_14_realtime_proxy.md).
- `src/server/proxy/*` — the `/v1/*` pass-through plus llama-swap's routes outside `/v1` (`/infill`, `/completion`, `/rerank`, `/reranking`, `/props`, versionless `/v/*`, `/sdapi/v1/*`, `/audioapi/v1/*`, `/audiocpp/*`, `/comfyui/*`; see `src/server/proxy-path.ts`). `/v/x` is treated as `/v1/x` for routing rules, logs, usage and metrics but forwarded unchanged. GET routes that name the model in `?model=` (`/props`, `/v1/audio/voices`, `/sdapi/v1/loras`) get the same allow-list, rewrite and alias checks as JSON bodies; other params such as `autoload=false` pass through. GETs through the `/comfyui` and `/audiocpp` UI passthroughs are logged without bodies. Browsers can't send a bearer key, so when API keys exist those UIs need a `passthrough` routing rule; llama.cpp TTS models are served through the standard `/v1/audio/speech` (wav or pcm only, no `speed`; voices are listed in llama-server `/props`, not `/v1/audio/voices`): streaming SSE preserved, proxy context/body snapshots kept isolated, full request/response capture by default with an optional persisted-body limit, token counts scraped from responses as they fly by, and one queued SQLite row per completed request. The queue holds up to 1,000 rows and 32 MiB of UTF-8 strings. Under byte pressure, headers and bodies are omitted first. Scheduled flushes write up to 100 rows per event-loop turn, retry failed batches individually and publish events after commit. Shutdown drains all remaining batches synchronously.
- `src/server/pricing.ts` — startup-cached `models.dev` model pricing used to estimate logged request cost from upstream usage counters.
- `src/server/admin/*` — the `/api/*` admin surface consumed by the UI, with grouped route modules under `src/server/admin/routes/*` for models, requests, config, keys, aliases, routing, MCP relays, upstream credentials, settings, and system health. JSON GET responses support conditional ETag polling, `/api/events` streams lightweight dashboard events, and `/api/log-events` streams llama-swap logs only while the Logs page is mounted.
- `src/server/article-extract.ts` — server-side article URL fetcher for the Speech playground. It validates public HTTP(S) URLs, caps HTML fetch size/time, parses readable article text with Readability, and returns editable text for TTS.
- `src/server/mcp-relay/*` — configured `/mcp-relays/:slug` reverse proxies for coding-agent MCP HTTP transports. Relays require `x-llama-dash-api-key`, the key must allow the relay, stored upstream credentials are injected into outbound headers, responses stream through, and the exchange is logged without exposing provider secrets. Successful relay requests are metadata-only by default; failures follow the configured capture policy.
- `src/server/auth.ts` — Better Auth setup for dashboard username/password and passkey sessions; protects UI and `/api/*`, not inference proxy paths (`/v1/*` and `/infill`). Signup is only allowed while no dashboard user exists.
- `src/server/gpu-poller.ts` — the System tick supplies backend GPU readings and CPU utilization. Local probes run only as fallback. Never wake a GPU when the backend reports an idle pause. Use device IDs for mixed vendors because monitor indices can overlap.
- `src/server/model-watcher.ts` — polls the inference backend running-model capability every 15s, diffs state, writes load/unload events to `model_events` table, and publishes model-change events. A lone load schedules a footprint measurement (`model-footprints.ts`). Each poll also records weights size, parameter count, and quantization once per residency for ready models (`model-specs.ts`), read from llama-server's own `/v1/models` `meta` via `/upstream/<id>/`. Only running models are queried, because that path starts a stopped model. The size covers the main GGUF only, not `--mmproj`.
- `src/server/system-telemetry.ts` — every 10s, records GPU values from the GPU poller plus inference-host CPU/RAM/swap/load from the backend `hostPerformance()` capability (llama-swap `/api/performance`, falling back to local counters) into a 24h columnar `Float32Array` ring (~0.5 MB, reset on restart). On startup it backfills CPU/RAM from llama-swap's own 1h buffer. Each tick evaluates threshold crossings and publishes a `system.telemetry` SSE event.
- `src/server/inference/*` — selected inference backend facade plus backend-specific adapters and hints.
- `src/server/llama-swap/client.ts` — typed client over llama-swap's HTTP API, including v284 `/v1/models` reasoning levels and inference-host hardware telemetry.
- `src/server/db/*` — Drizzle schema, SQLite initialization, and request/model-event indexes for common dashboard query paths. Migrations run at server startup; `pnpm db:migrate` remains available for manual operation.
  The request class/ID index supports adjacent inference-request navigation without sorting the request log.
  A contentless FTS5 trigram index selects request metadata search candidates. Always verify literal matches and include Unicode candidates.
  Global request numeric sorts have class/value/ID indexes; the class/time index covers chart counts and ordering, and the host index covers distinct filter options. An opt-in disk benchmark lives in `src/server/admin/requests.bench.test.ts`.
  The key/time index supports key-detail 30-minute statistics; key and model request lists select summary columns without payloads.
  Captured headers and bodies live in request_payloads, indexed by start time and deleted automatically when the parent request expires. Scheduled writes use async Zstandard for new bodies at or above PAYLOAD_COMPRESSION_MIN_BYTES (4096 by default, 0 disables) when smaller. Detail and session reads decode on demand via payload-codec.ts. Session pages target 4 MiB, with one oversized capture allowed. Migration 0058 indexes historical session headers in legacy_sessions with cascading expiry.
- `src/server/request-log-maintenance.ts` — hourly request-log retention cleanup plus manual prune/compact admin actions. Daily usage rollups preserve request history through pruning. Startup backfill runs one UTC day per event-loop turn, persists its cursor, and blocks inference deletion until complete; body and MCP cleanup continue on rollup failures. A persisted high-water cutoff protects partially pruned rollups when retention changes, and each inference updates one daily group in its log transaction. Calendar reports read the rollups through today after backfill. Hourly maintenance checks recent counts and repairs only missing or mismatched unpruned groups.
  `request_payload_sizes` records each stored capture in the log transaction. Cascading deletes and triggers keep `payload_totals` current. Enforce the configurable 30 GiB payload budget every minute and on prune, oldest successes first.
  Hourly and manual cleanup share a single run with fixed cutoffs. Cleanup yields between batches of 250 rows or 4 MiB of stored captures, allowing one larger capture for progress. It evicts cached bodies after each commit. Scheduled logs include stage durations, the longest measured synchronous batch, stored payload bytes freed, expiry cache hits and aggregate counts. Manual responses retain the same counts. Emit one bounded `requests.pruned` event after committed changes, including preview and budget eviction.
- `src/server/metrics.ts` — Prometheus text metrics for proxy requests, tokens, latency window gauges, queue depth/drops, upstream reachability, running models, and GPU gauges at `/metrics`. Concurrent scrapes share a SQLite read. Request aggregates are cached for five seconds, and live gauges are sampled per scrape.
- `Dockerfile`, `prod-server.mjs`, `docker-compose.amd.yaml`, `docker-compose.nvidia.yaml` — production container packaging for llama-dash by itself or bundled with llama-swap. Compose pins verified llama-swap v284 digests (override with `LLAMA_SWAP_IMAGE`). `docker-compose.build.yaml` is the local-build override. On SIGTERM/SIGINT, `prod-server.mjs` closes the HTTP server (open streams are cut after `SERVER_SHUTDOWN_TIMEOUT` seconds, default 5), awaits the `globalThis.__llamaDashShutdown` hook from `src/server.ts` (waits up to 1s for cut proxy streams to queue their rows, then flushes the request-log queue), and exits. srvx's built-in shutdown is off because background pollers would keep Node alive. WebSocket sessions are not logged on shutdown.
- `.github/workflows/publish-docker.yml` — publishes multi-platform (`linux/amd64`, `linux/arm64`) GHCR images from `main` and version tags. The Dockerfile's `build` stage runs on the runner's native platform (`--platform=$BUILDPLATFORM`) because `dist/` is platform-independent; only the production `deps` install runs per target, under QEMU for arm64.
- `src/routes/*` — thin TanStack Start route entrypoints for `/`, `/login`, `/models`, `/models/:id`, `/requests`, `/network`, `/logs`, `/system`, `/playground`, `/config`, `/settings`, `/keys`, `/keys/:id`, `/attribution`, `/policies`, `/connect`.
- `src/features/*` — feature-local page components and helpers grouped by route area (`dashboard`, `requests`, `keys`, `models`, `playground`, etc.).
- `src/lib/queries.ts` — TanStack Query hooks with SSE-driven cache invalidation for request, model, GPU, and system changes plus slow ETag polling fallback.

## What's shipped

1. TanStack Start app on `:5173` in development and `:3000` by default in production.
2. SQLite (`data/dash.db`) + Drizzle. Runtime tables plus query indexes for common
   request/model-event lookups: `requests` (per-call
   metadata), `request_payloads` (optional bodies and headers), `request_daily_stats` (per UTC day ×
   model × client × key × status class × routing action × client host × end
   user usage rollup that outlives request-log retention; sessions are not
   rolled up), `model_events` (load/unload
   event-sourced timeline), `model_footprints` (last observed accelerator-memory
   growth per model, measured only when a model loads alone), `model_specs` (last
   reported weights size, parameter count, and quantization per model), `api_keys` (hashed keys + rate limits + ACLs +
   system prompt + MCP relay allow-lists), `model_aliases` (global model name mapping),
    `routing_rules` (ordered request routing rules), `upstream_credentials`
   (encrypted direct-upstream bearer credentials), `mcp_relays` (configured
   MCP reverse proxies with credential bindings), `network_connections` (one
   metadata-only row per agent egress tunnel: key, target host/port, resolved IP,
   outcome, bytes, durations), `settings` (key-value
   config like request limits and attribution header mapping), and Better Auth's
   `user`, `session`, `account`, and `verification` tables for dashboard sessions.
3. `/v1/*`, native llama.cpp `/infill`, and llama-swap `/audiocpp/*` pass-through proxy that streams SSE unchanged and queues one log row
   per completed request with token counts pulled from the final SSE `usage` chunk (or
   the JSON `usage` field for non-streamed responses). `handler.ts` owns the
   high-level flow, `context.ts` owns request-scoped proxy state transitions,
   `body.ts` owns request body snapshots/forward bodies/logged bodies/content-length
   updates, `forward.ts` owns upstream fetch, streaming, usage scanning,
   completion/disconnect log enqueueing, and TPM recording, and `log.ts` owns the
   bounded async SQLite write queue.
   Request cost estimates use a startup-cached `models.dev` pricing catalog;
   unknown or unavailable pricing records produce `null` cost rather than a
   guessed value. Handles both OpenAI (`/v1/chat/completions`, flat
   `usage.prompt_tokens`/`completion_tokens`) and Anthropic (`/v1/messages`,
   `/v1/messages/count_tokens`, nested `message.usage` with
   `input_tokens`/`output_tokens`, `message_stop` stream terminator) shapes.
   Numeric upstream prefill/decode timings are extracted from streaming events
   and complete bounded non-streaming JSON responses and stored separately from
   captured bodies. Legacy rows fall back to parsing retained response bodies.
   Non-streaming JSON exceeding the 256 KiB scan limit cannot supply timings.
   Migration 0060 stores fresh and reused prompt tokens plus proposed and accepted
   draft tokens separately from provider billing fields. Merge cumulative timings
   by latest valid field, preserve explicit usage and compute ratios from paired totals.
   Streaming inference requests also store proxy-observed time to first meaningful
   output and the span between first and last output deltas as nullable integers,
   independent of body capture. These are not upstream prefill/decode timings.
4. Inference backend facade (`src/server/inference/*`). The selected singleton
   backend currently supports `llama-swap` only and normalizes model list,
   running-model state, health, proxy upstream selection, lifecycle actions,
   logs, config snippets, config-derived context hints, model capability metadata,
   and model log-name hints.
   Backend support is capability-driven; unsupported operations should return a
   structured `501` and UI routes should hide links or show direct-navigation
   fallbacks. See [`docs/2026_05_03_inference_backends.md`](./docs/2026_05_03_inference_backends.md).
5. Admin API:
   Dashboard auth, when enabled, gates all `/api/*` routes below except `/api/auth/*`, `/api/login-meta`, and `/api/gpu` (public so Home Assistant can poll it).
   `/api/auth/*` is handled by Better Auth for first-user signup, username/password and passkey sign-in, session lookup, and sign-out.
    - `/api/models` — list models (merged with running state, peer info, advertised `capabilities.reasoningEffortLevels`, and local `cmd` sampling defaults)
   - `/api/models/:id` — model detail (stats, events, recent requests, config snippet, key breakdown, last recorded weights specs, 30m cache reuse, draft acceptance and decode speed)
   - `/api/models/:id/load`, `/api/models/:id/unload`, `/api/models/unload`
   - `/api/models/pause`, `/api/models/resume` — llama-swap v268+ pause (unload all, reject inference); state follows llama-swap's `/api/events` `pauseChanged` messages and is reported as `paused` on `/api/health`
   - `/api/models/:id/reasoning-effort` — catalog levels first, then `/props?model=…&autoload=false` for ready local models only. Returns `null` if unknown.
   - `/api/requests` — cursor-paginated list with server-side filters, global sorting with sort-value/ID cursors, URL-backed timeframe presets and fixed local-time custom ranges, and matching MCP hidden count (omitted when skipped); `/api/requests/filter-options` supplies model, key, host, and system-key choices; `/api/requests/filter-counts` returns per-option request counts for the current time range. Model, key, host, and routing filters take inclusions as `name` and exclusions as `name_not`; a lone empty `name` selects nothing
   - `/api/requests/count` — separate count of all matches for the active filters/timeframe, excluding pagination and sorting
   - `/api/requests/stats` — req/s, tok/s, p50, error rate + sparklines
   - `/api/requests/histogram` — filtered, timeframe-aware request histogram (at most 240 epoch-aligned buckets; interval selections narrow the table)
   - `/api/requests/:id/session` — ordered transcript pages with a composite cursor and optional older context. Clients follow nextCursor even when a page has fewer than 20 rows.
   - `/api/requests/:id/session/export?format=jsonl|md` — chronological, no-store attachment. Downloads stream one request at a time from bounded session pages. Incomplete JSONL rows have optional `captureWarnings` keyed by requestBody and responseBody.
   - `/api/requests/:id/context` — no-store diagnosis, lifecycle, session/key neighbors, observed swap and same-client network activity. See [timing coverage](./docs/2026_12_18_request_context.md).
   - `/api/requests/:id/metadata`, `/api/requests/:id/payloads` — independently loaded detail metadata (with adjacent navigation) and captured headers/bodies; metadata includes optional efficiency counters and excludes payload columns at the SQL level. There is no bare `/api/requests/:id` route.
   - `/api/usage?days=1|7|30|90` — rolling 24-hour usage or the last N UTC days vs the preceding window, with totals, per-day series, and configured breakdowns
   - `/api/usage/summary` — generated-token totals for rolling 24h/today/7d/30d with comparison windows and sparkline series
   - `/api/health` — upstream reachability, version, latency
    - `/api/model-timeline` — load/unload events for timeline viz
    - `/api/model-activity?window=` — per-model inference request counts, error counts, and 240 time-bucketed ticks for the dashboard Models panel
    - `/api/events` — shared encoded dashboard SSE frames with a 1 MiB per-stream high-water mark. Slow readers reconnect and resync.
    - `/api/log-events` — llama-swap log SSE stream used only by the Logs page
    - `/api/gpu` — cached CPU utilization and per-device GPU readings with source, paused state, optional IDs, drivers and power limits
   - `/api/system` — runtime, update status, `models.dev` pricing catalog status, DB pages, reusable space, WAL, payload budget, measured compression savings, proxy, log queue, and poller status with GPU sources, paused state and per-device readings
   - `/api/system/telemetry?range=5m|15m|1h|6h|24h` — telemetry series (≤360 points, mean or max downsampling), latest host sample (per-core CPU, load, memory, page cache, llama-dash process), model-load bands, and last-hour System events
   - `/api/system/database/checkpoint` — truncate the SQLite WAL independently of full compaction. The writer limits retained WAL size to 64 MiB on reuse.
   - `/api/system/request-logs/prune`, `/api/system/database/compact` — manual request-log retention and SQLite compaction actions. Explicit compaction enables incremental vacuum for upgrades. Fresh databases enable it automatically. After backfill, idle maintenance reclaims up to 1 MiB every ten seconds above a 64 MiB free-page reserve
   - `/api/playground/article-extract` — fetch and Readability-parse an article URL into clean text for Speech playground TTS
   - `/api/config` — read/save llama-swap config with schema validation enforced before writes
   - `/api/config/validate` — validate config content against llama-swap's published JSON schema
   - `/api/keys` — CRUD for API keys (create, list, revoke, delete). `lastUsedAt` is the latest retained request start time for the key, or `null`.
    - `/api/keys/:id` — key detail (stats, model breakdown, recent requests); PATCH accepts `name`, `modelAccessMode`, `allowedModels`, `allowedMcpRelays`, `systemPrompt`
    - `/api/aliases` — CRUD for model aliases (global model name mapping)
    - `/api/routing-rules` — CRUD + reorder for ordered routing rules
    - `/api/upstream-credentials` — encrypted bearer credential vault for direct upstream routing and MCP relays
    - `/api/mcp-relays` — CRUD for configured remote MCP relay endpoints
    - `/api/settings/attribution` — GET/PATCH header mappings for client/end-user/session capture
    - `/api/settings/system-thresholds` — GET/PATCH System page thresholds (GPU temp, GPU memory, RAM, 5m CPU, dropped log rows)
    - `/api/settings/usage` — GET/PATCH which dimension each Usage page breakdown panel shows
   - `/api/settings/request-limits` — GET/PATCH global request size limits
   - `/api/network-connections` — cursor-paginated (ULID, newest first) egress tunnel log; the first page returns the matching `total` unless `includeTotal=false`. Filters use the Requests time params (`timeframe`, `from`/`to`, `ranges`), set filters `key`/`key_not` (`none` = no key), `outcome`/`outcome_not`, `port`/`port_not`, plus `host` (substring, or exact with `hostExact=true`) and `client` (exact), `limit` ≤ 500
   - `/api/network-connections/:id` — one tunnel row (for `?net=` drawer deep links)
   - `/api/network-connections/summary` — same filters; totals, ok/warn/err histogram buckets (≤240, epoch-aligned, shared `histogramBucketMs`), multi-select facet counts over time + text filters only, `openTunnels`, and `everLogged`
   - `/api/settings/network-proxy` — GET/PATCH forward proxy settings (`enabled`, `allowedPorts`, `allowPrivateDestinations`, `idleTimeoutSeconds`, `retentionDays`, `publicAddress`); responses add the read-only `listenPort` (`globalThis.__llamaDashListenPort`, set by `prod-server.mjs` / the dev plugin) so the Network page can advertise llama-dash's real port from behind a reverse proxy. `publicAddress` (`host:port`) overrides it for port mappings
6. `/metrics` — Prometheus text exporter with low-cardinality request, token,
   credential injection success/failure, latency-window, event-loop delay, log queue bytes and drops, upstream,
   running-model, GPU, and process-lifetime network proxy metrics (tunnels by
   outcome, bytes by direction, open tunnels, network log queue).
7. A single 10s System tick reads llama-swap `/api/performance` for the CPU, RAM and GPUs. It handles v272 RFC3339 snapshots and v284 Unix-millisecond series, falling back locally when unavailable. System shows per-device readings and power limits. History aggregates GPU memory and power, averages utilization and tracks the hottest sensor. Memory thresholds use the highest per-card percentage.
   The System view also shows llama-swap's static `/api/hardware` snapshot for the inference host, including CPU, memory, OS, environment, and accelerator driver inventory.
8. Model watcher: polls the selected backend's running-model capability every
   15s, diffs against known state, inserts `load`/`unload` events into SQLite,
   and publishes model-change dashboard events.
9. UI views: Login (Better Auth username/password + passkey form), Dashboard (stats, a merged Models panel with a local group and one combined peer group, 15m/1h/6h/24h residency tracks, per-request ticks, traffic-derived peer health, and hover unload/logs actions, upstream+GPU,
    recent requests), Models (list + load/unload + pause/resume inference with a top-bar paused indicator + capability badges + llama-swap selector routing + per-model detail),
    Requests (filtered/sorted log + histogram + detail), Logs, System (CPU/GPU/GPU-memory/RAM
    tiles with threshold meters and sparklines, utilization and thermals/power charts with
    model-load bands, a `?range=` picker of 5m–24h, a unified-memory bar split by
    measured model footprints, a components rail with editable
    thresholds, and a compact grid of control bus, backend capabilities, events, inference host,
    database usage, and runtime with process CPU/RSS), Playground
    (every tab docks the shared `PlaygroundComposer` card at the bottom: input on top, one toolbar row
    of setting chips, meta and a run/stop button, ⌘↵ runs (chat also ↵), Esc stops;
    chat plus request/response/timing/events/curl inspector tabs; speech TTS
    with a Text/Article toggle, voice and format chips, and a bottom-anchored
    feed of preview, pending and article cards (chunk bar; finished chunks play while the rest render);
    image generation with a size chip and a bottom-anchored feed; transcription with lang/output chips,
    a drop-anywhere file slot and microphone recording; a Realtime voice tab over `/v1/realtime` (push-to-talk or hands-free VAD, 16 kHz PCM16 in, gapless 24 kHz playback, per-turn WAV replay);
     config-derived sampling defaults and one Reasoning select for mode and effort on local chat models;
     model detail and Playground prefer advertised efforts even for stopped models and peers. Local Off sends `enable_thinking: false` and prefers an advertised `off` or `none`. For effort lists without either, the picker and request use the lowest listed effort as a fallback. The timing sidebar shows TTFT, prefill,
    decode, and stream-close when upstream llama.cpp timing metadata is present), Config editor with explicit
    validate action plus pre-save schema validation, Settings (appearance controls
    and global proxy/privacy/retention defaults), API Keys (list with last use +
    per-key detail), Attribution (header mapping + client setup examples),
    Policies (request limits + persisted routing rule editor with rewrite,
    reject, auth passthrough, direct upstream target controls, credential vault
    with dependency warnings, and MCP relay management with Claude Code snippets), Connect (request-type cards for text, image, speech,
    transcribe, realtime, and embeddings, each listing the models whose capability metadata supports it;
    client chips for curl, Python, TS, Claude Code, opencode, and Home Assistant, dashed and disabled
    where a client has no example for the type; a model picker filtered to the type; selection
    persisted in `?type=&client=&model=`).
    Request details reuse list/recent summaries as observer-only placeholders
    while payloads load. Request-list hover and keyboard selection prefetch after
    a short intent delay; prefetch and detail fetching share `requestQueryOptions()`.
    The independently loaded context rail uses the analytics worker for indexed
    neighbor and tunnel reads. New HTTP proxy rows retain timing checkpoints
    and observed nonresident loads. The config link targets `/config?model=`.
    Request detail metadata and payload state remain separate props; feature-local
    `RequestPayloadsPanel` owns loading/error/ready presentation, with shared memoized
    payload analysis for the panel, metadata rail, curl, and export actions.
    Request Anatomy below Lifecycle uses that same client-side analysis for
    complete chat and Responses bodies. It shares the JSON source scanner
    with tool-share diagnosis and requires no additional API read.
    Browser navigation reuses authenticated shell context for at most 30 seconds
    (never beyond session expiry), with immediate pending feedback on authenticated pathname changes.
    The mounted shell uses the destination route's pending component while root
    session checks run. Request detail uses the full detail skeleton during both
    navigation and initial metadata loading; the generic fallback is also a full-page skeleton.
    Request SSE viewers virtualize streams over 100 events with measured row
    heights; small event lists remain directly rendered and full-body copy/export is preserved.
    `RequestTextView` also chunks individual long lines into at most 1,024 UTF-16
    code units without splitting surrogate pairs. JSON/raw bodies, large SSE events,
    and expanded assembled text use measured virtual rows; oversized logical lines
    render as plain text to bound highlighting work. Full-body copy/export uses the
    original payload, and closed assembled-text panels do not mount their body.
    Session resolution is deduplicated within each server request (never across
    callers); the React Query client is scoped to the root instance, not an SSR singleton.
10. API key auth + rate limiting. Keys are SHA-256 hashed at rest,
   shown once on creation. When keys exist in DB, proxy requires
   `Authorization: Bearer sk-...`. Per-key RPM/TPM token-bucket rate
   limiting (in-memory, resets on restart). Per-key model access is explicitly `all` or `restricted`; a restricted key may allow zero models. The API Key detail page identifies unavailable configured models and offers explicit cleanup without broadening access. MCP relay allow-lists remain separate.
   Routing rules can explicitly opt into `passthrough` auth, which skips
   llama-dash key enforcement for matching requests and can preserve the
   client's `Authorization` header for upstream OAuth/API-key validation.
   Routing rules can also target a configured direct HTTPS `/v1` upstream,
   bypassing llama-swap for that matched request while keeping proxy logging.
   Direct targets can reference encrypted upstream bearer credentials; the
   admin API never returns secret values, and the proxy injects the credential
   immediately before forwarding. Routing rules can also bind encrypted
   credentials to outbound headers either by setting the header automatically
   or replacing a namespaced `{{llama-dash:credential:<slug>}}` placeholder;
    injected values are redacted in request logs and recorded as credential
    injection metadata with non-secret credential name/slug labels. Stored
   credentials require `CREDENTIAL_ENCRYPTION_KEY` to be set to a 32+ character value.
   Passthrough routing rules can use stored credentials, but a stored credential
   is never injected without a valid llama-dash API key: the proxy rejects a
   credential-bearing matched rule with `401 credential_key_required` when no key
   resolved, before any secret is applied.
   MCP relays live at `/mcp-relays/:slug`; they require `x-llama-dash-api-key`
   and the key must explicitly allow that relay so the client's `Authorization`
   header can be owned by the upstream provider credential injection.
   Anthropic/Claude Code passthrough is configured explicitly with routing rules,
   typically matching `/v1/messages` and `/v1/messages/count_tokens` with
   `continue` + `passthrough` auth and preserved client `Authorization`.
   Proxy key resolution checks `x-llama-dash-api-key` / `x-llama-dash-key`
   before `Authorization: Bearer`, so passthrough clients can identify their
   llama-dash key (request attribution, stored credentials) while the upstream
   owns `Authorization`. Gateway key headers are stripped before forwarding.
11. Proxy transform pipeline (`src/server/proxy/transforms.ts`). Intercepts
   POST `/v1/*` requests between auth and forwarding. Parses body once when
   needed, applies transforms in order, re-serializes only if mutated:
   allow-list check → routing rule evaluation → alias resolution → system
   prompt injection → request size limits. Routing rules are ordered,
   first-match-wins, and currently support `continue`, `rewrite_model`, `reject`, and
   per-rule auth mode (`require_key` or `passthrough`). Routing is resolved in a
   single ordered pass using an optimistically-resolved API key (the bearer token
   is looked up but a missing/invalid token is not rejected up front); the matched
   rule's auth mode then decides whether a valid key is required. This keeps
   `require_key` rules ordered above `passthrough` rules winning as the UI
   promises — see [`docs/2026_07_05_single_pass_routing_auth.md`](./docs/2026_07_05_single_pass_routing_auth.md).
   The body is read before routing only when a rule that could still match this
   request (by endpoint + resolved key) constrains on a body-derived field
   (`requestedModels`, `stream`, or estimated prompt token bounds); `require_key`
   rules only trigger such a pre-enforcement read once the caller is authenticated
   (or the proxy runs open), so unauthenticated requests are still rejected without
   buffering a body.
   Multipart bodies (audio transcription uploads) are buffered within the same
   10 MiB limit; `model` and `stream` are read from their text parts
   (`src/server/proxy/multipart.ts`) so routing, allow-lists, aliases, and
   logging see the model. The original bytes are forwarded unchanged unless the
   model is rewritten, in which case only that value is replaced.
   In-memory caches for aliases and settings, invalidated on admin writes.
   System-prompt injection branches
   by endpoint: `/v1/chat/completions` prepends a `system` message to
   `messages[]`; `/v1/messages` prepends to the top-level `system` field
   (string or content-block array, preserved shape).
12. Request logs persist routing and attribution context. Request detail shows
      matched routing rule/action/auth mode plus client, end-user, and session metadata.
    Client attribution recognizes Claude Code's `claude-cli/` user agent for new requests;
    existing unattributed request rows and rollups are not retroactively reclassified.
    Inference rows have a two-day minimum retention for exact rolling 24-hour usage and
    its preceding comparison; separately configured payload retention is unchanged.
    The request page defaults to the last 3 hours; its picker also offers other rolling presets, explicit all-history links, and custom local-time ranges in a unified Base UI popover with a DayPicker range calendar, compact date/time fields, keyboard preset navigation, and timezone tooltip. Custom edits stay in the draft until Apply; future/expired days, daylight-saving gaps and reversed ranges are rejected. Today/Yesterday resolve in the browser zone before API serialization.
    The request histogram selects absolute intervals, including disjoint selections;
    `/api/requests` applies these and all request-list filters before cursor pagination; live cache updates honor the same filters. Sorting applies across retained history with stable sort-value/ID cursors. The virtualized list loads pages incrementally, while a separate live count reports all matches.
    Request list supports routing, attribution, and client-host filters. Model, key, host, and routing
    use the shared `MultiSelectFilter`: every option starts checked (filter off, nothing in the URL, so
    later options are included), with all · none links, an `only` row action, and per-option counts.
    A partial selection is stored as the smaller side: `?key_not=` while half or fewer are unchecked,
    `?key=` otherwise (an empty `?key=` list means none). Legacy `?key=`/`?routing=routed` URLs still
    parse. Session IDs
    deep-link back into the filtered request log. Request/response bodies are stored
    in full by default, with an optional byte limit and a byte-budget recent-body LRU.
    Request rows are classified as `inference` or `mcp_relay`; successful MCP relay
    rows are metadata-only by default, while relay failures follow the capture settings.
    Hourly retention pruning removes old inference rows,
    short-lived successful relay rows, longer-lived relay failures, and stale body/header
    text. By default `payload-previews.ts` shortens bodies after three days to 32 KiB each, clears captures at seven days and keeps inference metadata for 30 days. Saved retention cutoffs and the payload budget take precedence. The Settings page also exposes immediate prune and SQLite compaction actions.
13. Admin JSON GET responses support conditional ETag polling. The admin dispatcher
    hashes successful JSON bodies, returns `304` for matching `If-None-Match`,
    and the client fetch helper reuses the cached parsed payload for unchanged
    dashboard polls. Dashboard shells also keep `/api/events` open for SSE-driven
    query updates on request completion, model state changes, GPU changes, and
    system update status changes. Request completion events include compact
    request summaries so list/recent caches update without refetching models.
    The raw llama-swap log stream is split onto `/api/log-events` and is only
    subscribed while the Logs page is mounted.
    The Logs viewer reads per-line RFC3339/RFC3339Nano wall-clock prefixes
    (`logTimeFormat: rfc3339nano` in llama-swap). Each source's first batch is
    conservatively treated as history and shows `—` without an embedded timestamp;
    subsequent untimestamped batches use browser receipt time, identified in the
    tooltip. If a source has no history, its first live batch also remains untimed.
    Reconnects replace the previous stream and reset this tracking. Raw model output
    is not timestamped by `logTimeFormat`.
    JSON serialization and native SHA-256 validators are created together;
    conditional dispatch never rereads/rebuilds the response body. Captured payloads
    use `no-store` and skip ETags.
    Request list/detail fetches use high browser fetch priority; speculative
    metadata and telemetry use low priority. Query abort signals reach fetch.
    The parsed validator LRU is capped at 128 entries / 4 MiB serialized text /
    five minutes. Inactive payload retention is capped at eight entries / 16 MiB
    string budget and one minute (active viewers are never evicted). SSE resync
    targets live queries, not completed request metadata/payloads; live list
    insertion rebalances bounded pages and preserves cursors.
14. Agent network proxy. Metadata-only `HTTPS_PROXY` forward proxy for agents,
    logged to `network_connections` and pruned by the hourly maintenance job after
    `retentionDays` (default 14). Row IDs are seeded from the tunnel's start time so
    the ID cursor matches the TIME column even though rows are written on close.
    The Network page (`/network`, `g w`) shares the Requests filter sidebar layout (host search plus outcome,
    key, port and host multi-selects with facet counts; the host filter hides `api.anthropic.com` and `chatgpt.com` until a host selection is made, with `targetHost_not=[]` meaning all hosts), a five-cell stats strip (open
    tunnels from the in-process count), an ok/warn/err tunnel histogram reusing
    `LogTrafficChart` and `RequestsHistogram` (bucket selection writes `?ranges=` and leaves the bars
    unfiltered), a virtualized table with duration bars and live row highlights, and a 380px push drawer (`?net=`, full-screen
    below `xl`) with the CONNECT result, total and TCP connect durations, bytes,
    plain-language failure reasons, details, filter actions and up to six related
    rows by exact host, key, client or same-key denials in the selected time range.
    Phone rows use two lines. Filters and traffic collapse on small screens. Both logs keep the timeframe when clearing filters. Selection follows the connection ID across live refreshes.
    The page shows ProxyOff when disabled and ProxyWaiting until the first row exists. Settings › Network proxy
    (`/settings#network-proxy`) edits all proxy settings. `network.completed` SSE
    events update loaded pages in 250ms batches. Summary and related queries refresh
    at most once per 5s burst. Pruning emits `network.pruned` when rows are removed.
    The drawer uses stored `denialReason` codes and exact-host links.
15. System update checks use the GitHub `main` branch head commit with a short in-memory cache and
    surface current/available/error state in the System runtime panel.
16. Feature-local UI structure under `src/features/*`. Route files are thin
    entrypoints; page-specific components live with their feature instead of
    accumulating inside `src/routes/*` or flat shared component files.

## Tooling

- **Lint + format**: [Biome](https://biomejs.dev) (replaces ESLint + Prettier).
  Config matches the old Prettier style: 2-space indent, single quotes, no
  semicolons, trailing commas. `src/styles.css` is excluded because Biome's
  CSS parser rejects Tailwind v4 directives (`@plugin`, `@theme`).
- **Typecheck**: TypeScript 7 `tsc`, the native Go compiler
  ([typescript-go](https://github.com/microsoft/typescript-go)). Don't add
  `@typescript/native-preview` / `tsgo` back; TS 7 replaced it. TS 7 has no
  JS compiler API, so tooling that needs `require('typescript')` won't work.
  TS 7 rejects `baseUrl` in tsconfig — use `paths` with root-relative entries.
- **Package manager**: pnpm only. Don't commit `npm`/`yarn` lockfiles.
- **ORM**: Drizzle (`drizzle-orm` + `drizzle-kit`) over better-sqlite3.
  Generate migrations with `pnpm db:generate` and commit the files in `drizzle/`.
  The server applies pending migrations at startup. Use `pnpm db:migrate`
  only if you want to apply them manually before starting the server.
- **Runtime validation**: [Valibot](https://valibot.dev) for runtime type
  validation at trust boundaries. Schemas live in `src/lib/schemas/` (shared
  API types) and `src/server/llama-swap/schemas.ts` (upstream response
  shapes). Types are derived from schemas via `v.InferOutput` — never
  hand-write a type that duplicates a schema. Use `v.parse()` where failure
  should throw (fetch wrappers) and `v.safeParse()` where you need to
  return a structured error (request body validation).
- **React framework**: TanStack Start (file-based router + Nitro under the
  hood). Server functions via `createServerFn` are available but we haven't
  leaned on them yet; UI data fetching goes client-side against `/api/*`.

## Styling

- **Tailwind v4** is the primary styling tool. Prefer Tailwind utility
  classes inline in JSX wherever practical over adding new rules to
  `src/styles.css`.
- Existing component classes in `styles.css` (`.btn`, `.dtable`, `.panel`,
  `.stat-card`, etc.) are fine to use when they are genuinely shared,
  especially if they are defined via `@apply`. Don't add new feature-local
  CSS classes in `styles.css` for layout/styling that can reasonably live in
  the component.
- Prefer this order:
  1. Inline Tailwind utilities in JSX for page/layout/component styling
  2. Small shared semantic classes in `@layer components` using `@apply`
  3. Plain CSS only for things that are awkward or noisy in utilities
     (syntax highlighting, editor overlays, markdown prose rules, complex
     pseudo-elements, scrollbars, keyframes, visualization widgets)
- Keep `src/styles.css` as a support layer, not the primary place for page
  styling. It should mostly contain:
  - theme tokens and root variables
  - shared `@apply` primitives (`.btn`, `.panel`, `.dtable`, etc.)
  - animations and keyframes
  - syntax-highlighting/editor/widget rules that are better expressed in CSS
- Theme tokens are mapped in the `@theme` block at the top of `styles.css`
  (e.g. `--color-fg`, `--color-surface-1`, `--color-accent`). Use the
  corresponding Tailwind classes (`text-fg`, `bg-surface-1`, `border-accent`)
  instead of raw `var(--fg)` in inline styles.
- Animation tokens (`--duration-normal`, `--ease-out`, etc.) live in `:root`.
  Use them via arbitrary values when needed (`transition-[border-color_var(--duration-micro)_ease]`),
  or keep short transitions in `styles.css` if the arbitrary syntax gets unwieldy.
- **Conditional classnames**: use the `cn()` helper from `src/lib/cn.ts`
  for composing classnames conditionally. Prefer `cn('foo', condition && 'bar')`
  over template literals or string concatenation.

### Status colour vs identity colour

This is a hard rule, and violating it is the single easiest way to make the
dashboard read as noisy. See
[`docs/2026_07_25_design_pass.md`](./docs/2026_07_25_design_pass.md).

- `--ok` / `--warn` / `--err` / `--info` report **state**. They must be driven by
  a value, never by a category, a list position, or a source name. A red element
  means something is wrong right now; a red element that just means "this widget
  is about errors" trains the operator to ignore red.
- To tell **things** apart (models, phases, series in a chart), use the
  `--series-1` … `--series-5` ramp and assign steps via `assignSeriesSteps()`
  from `src/lib/series-color.ts`. Never index a colour array by array position —
  that made a model's colour change when a *different* model unloaded.
- Do not add a colour to a value that can be zero without checking the zero case.
  A red sparkline at a 0.0% error rate was the loudest thing on the dashboard.
- `INFO`-level and other "nothing to see here" states get a neutral, not a hue.

### UI polish guide

- Use `rounded` for input-like controls and inner stat/detail cards. Reserve
  `rounded-sm` for tiny badges, chips, and compact inline pills. Full-width
  integrated page sections may stay square via `!rounded-none`.
- Prefer shared copy affordances: `CopyableCode` for inline/input-like copied
  values, `CodeBlock` for multiline examples. Do not add feature-local copy
  buttons unless the shared components cannot fit.
- Use the app `Tooltip` component for explanatory hover/focus hints. Avoid
  browser `title` tooltips except where a third-party component requires it.
- Keep micro-interactions subtle: short color transitions, `ease-out` for
  user-triggered feedback, `ease-in-out` for in-place movement, and very small
  active scale on larger controls.
- Match adjacent control height, radius, border, and surface color before adding
  new variants. Tiny mismatches are visible in dense admin pages.

## Refactor Learnings

- **Thin routes, feature-local UI.** Route files should stay thin entrypoints.
  Route-owned components and helpers belong in `src/features/<feature>/`, not
  back in `src/routes/*` or flat shared component files.
- **One component per file is the default.** If a file grows because it owns
  multiple embedded subcomponents, split it. Shared helpers can stay local to
  the feature.
- **Be careful with full-height layouts.** The biggest regression class during
  the Tailwind migration was losing `min-h-0` / `flex-1` / `h-full` behavior
  in nested grid/flex containers. On dashboard, requests, logs, and detail
  pages, always verify that the main content column actually stretches to the
  bottom and that scrollable regions still own the overflow.
- **Be careful with column dividers.** If a vertical border is meant to span a
  whole column, prefer putting it on the parent column container rather than a
  child panel whose height may not match adjacent content.
- **Preserve mono typography intentionally.** Another regression class during
  the styling refactor was losing the old dashboard/request sidebar feel when
  mono/text-dim styles were removed with old CSS classes. Labels, metrics,
  timestamps, IDs, and control chrome often intentionally use `font-mono`.
- **Hydration stability matters.** `TopBar` previously hydrated poorly because
  SSR rendered time/query-driven values that changed immediately on the client.
  For clocks and live operational readouts, prefer stable SSR placeholders and
  render live values only after mount.
- **Use browser verification for layout changes.** After meaningful styling or
  layout work, verify the actual rendered UI on the running dev server. Static
  checks alone won't catch full-height regressions, divider placement issues,
  or typography drift.

## Dependency version policy

- No `"latest"` in `package.json` — pin ranges (`^x.y.z`) to versions that
  are resolved and published. The user has a global pnpm
  `minimumReleaseAge` policy (>24h); installs will fail on freshly
  published versions. Pick a version that satisfies it rather than bypassing.

## Entity IDs

All entity primary keys are **prefixed ULIDs** stored as `text` in SQLite.
Format: `{prefix}_{ulid}`, e.g. `req_01J5A3KWGF9QXRZ0N1BVCH6YPM`.

| Entity      | Prefix |
| ----------- | ------ |
| Request     | `req`  |
| ModelEvent  | `mev`  |
| ApiKey      | `key`  |
| ModelAlias  | `mal`  |
| McpRelay    | `mrl`  |
| ModelFootprint | `mfp` |
| ModelSpecs  | `msp`  |
| NetworkConnection | `net` |

When adding a new table, pick a short (2–4 char) lowercase prefix, add it
to the table above, and generate the ID at insert time via `ulidx`:

```ts
import { ulid } from 'ulidx'
const id = `pfx_${ulid()}`
```

IDs are strings everywhere — schema, API types, route params, query keys.
Never `Number()` them. Cursor-based pagination uses the ID directly (ULIDs
sort lexicographically by creation time).

## Dev environment

- Copy `.env.example` to `.env` and set `INFERENCE_BASE_URL` to point at your
  llama-swap instance. Default is `http://localhost:8080`.
- If your upstream uses HTTPS with a self-signed cert, set
  `INFERENCE_INSECURE=true` so Node accepts it (it sets
  `NODE_TLS_REJECT_UNAUTHORIZED=0` at boot). Off by default.
- The proxy forward fetch uses a dedicated undici dispatcher (not global) so
  long non-streaming upstream jobs (image gen) don't trip undici's 300s default
  `headersTimeout` and get mislabeled `upstream_unreachable`. Tune via
  `UPSTREAM_HEADERS_TIMEOUT_MS` (default 600000) and `UPSTREAM_BODY_TIMEOUT_MS`
  (default 0); `0` disables.
- Env vars consumed by the server live in `src/server/config.ts`. Add new
  ones there, not ad-hoc across the codebase.

## Runtime validation conventions

- **Validate at trust boundaries.** Every response from an external source
  (llama-swap API, GPU CLI tools, client HTTP request bodies) must be
  validated with a valibot schema. Internal data flow (e.g. DB → API
  response) can rely on TypeScript types derived from the same schemas.
- **Schemas are the single source of truth for API types.** Don't define a
  type by hand if a schema already describes that shape — use
  `v.InferOutput<typeof SomeSchema>`. If you need a new API type, write
  the schema first, derive the type from it.
- **Where schemas live:** shared API contract shapes go in
  `src/lib/schemas/`. Server-only upstream shapes (llama-swap responses)
  go in `src/server/llama-swap/schemas.ts`. If a new external integration
  is added, give it its own schema file near the client code.
- **Adding a new endpoint:** define request/response schemas in
  `src/lib/schemas/`, use `v.parse()` in the client-side `api.ts` fetch
  wrapper, and `v.safeParse()` for server-side request body validation in
  the admin handler.

## Design constraints worth keeping in mind

- **Request bodies are not logged.** Ever, in this first pass. If that
  changes it will be a deliberate opt-in feature, not a side-effect of
  another change. Privacy matters; prompts are sensitive.
- **Proxy body state belongs in `src/server/proxy/body.ts`.** Do not spread
  ad-hoc body variables through `handler.ts`. Use the body snapshot helpers for
  parsed routing input, transformed JSON serialization, multipart model updates,
  forward body selection, logged body selection, and `content-length` updates.
- **Resolve routing once, in order.** `handler.ts` optimistically resolves the
  API key (header-only, via `resolveApiKey()`), resolves routing in a single
  ordered pass (`resolveProxyRouting()`), then enforces auth for the matched
  rule's auth mode (`enforceAuth()`). Do not reintroduce a separate pre-auth
  routing pass — it breaks "first match wins" for a `require_key` rule ordered
  above a `passthrough` rule. `applyTransforms()` must apply the decision it is
  given, not re-evaluate rules.
- **Don't buffer a body just to reject it.** Only read the body before auth
  enforcement when `proxyRoutingNeedsBody()` says a still-matchable rule needs a
  body-derived field. `require_key` rules only qualify once a valid key is
  resolved (or the proxy runs open); keep `routingNeedsBody()` in sync with any
  new routing match fields.
- **Streaming correctness is non-negotiable.** SSE must pass through
  without buffering (`res.write(value)` as each chunk arrives, no gather-
  then-flush). Token counting happens on a `tee`d scan, not by reading the
  body end-to-end before forwarding.
- **Log on completion, not on start.** A `requests` row represents an
  exchange, not an attempt. If the client disconnects mid-stream we still
  enqueue the row from the `catch` path with whatever usage we scraped. The
  logging queue is bounded; if it fills, dropping logs is preferable to blocking
  proxy traffic.
- **Config round-tripping will matter later.** When the config editor
  lands, user comments and key order in `config.yaml` must survive a write.
  Don't pick a YAML library that doesn't round-trip.
- **Config reload is file-based.** llama-swap uses `-watch-config` with a
  stat-poll watcher to detect config changes and reload automatically. SIGHUP
  reload is also supported upstream, but llama-dash still relies on atomic file
  writes rather than a reload endpoint.

## llama-swap API surface we consume

- `POST /v1/*` — forward OpenAI / Anthropic calls unchanged (after our middleware)
- `POST /infill` — forward native llama.cpp FIM requests unchanged (after the same auth and routing middleware)
- `/audiocpp/*` — forward llama-swap's audio.cpp UI and API passthrough unchanged (after the same auth and routing middleware)
- `/comfyui/*` (incl. the `/comfyui/ws` WebSocket) — ComfyUI UI and API passthrough
- `POST /completion`, `/rerank`, `/reranking`, `GET /props?model=` (honours `autoload=false`), versionless `/v/*` aliases (llama-swap strips `/v`), and the Automatic1111 `/sdapi/v1/{txt2img,img2img,loras}` image API
- `GET /running` — which models are currently loaded
- `POST /models/unload` — unload a model
- `GET /upstream/:model_id/*` — proxy directly to a specific llama-server (useful for `/metrics`)
- `GET /logs/stream`, `/logs/stream/proxy`, `/logs/stream/upstream`, `/logs/stream/{model_id}` — SSE log streams
- `GET /health`
- `GET /props?model=…&autoload=false` — read `chat_template_caps.reasoning_effort_levels` only for ready local models without catalog levels
- `POST /api/models/pause`, `POST /api/models/resume`, `GET /api/events` (`pauseChanged`) — inference pause (v268+)
- `/v1/realtime` — WebSocket; llama-swap routes by `?model=` or the first `session.update` (v270+)
- `GET /v1/models` — OpenAI-format list including peers, capability metadata and v284 reasoning efforts
- Hot reload: editing `config.yaml` when llama-swap runs with `-watch-config` triggers the stat-poll watcher; SIGHUP reload is also supported by llama-swap.

**CLI flags**: `-config <path>`, `-listen <addr>` (default `:8080`), `-watch-config`, `-tls-cert-file`, `-tls-key-file`, `-version`.

**Signals**: `SIGINT` / `SIGTERM` with graceful shutdown of child processes. `SIGHUP` reloads configuration.

## Claude Code / Anthropic passthrough

llama-dash fronts Anthropic's Messages API end-to-end. Point any Anthropic
SDK (including Claude Code) at llama-dash via `ANTHROPIC_BASE_URL` and the
proxy logs and forwards the request directly to `https://api.anthropic.com/v1` when the routing rule below matches.

**Client config** (`~/.claude/settings.json`):

```json
{ "env": { "ANTHROPIC_BASE_URL": "http://<llama-dash>:5173" } }
```

Do not set `ANTHROPIC_AUTH_TOKEN` when using subscription OAuth — Claude Code
manages the bearer itself and llama-dash passes it through.

**Routing target** — choose `direct` with `https://api.anthropic.com/v1`. Direct routes bypass llama-swap. Only rules targeting llama-swap peers are affected by v284 stripping client credentials by default. Opt in with `enablePassthroughAuth: true` only on trusted peers that require the client's credentials.

**Proxy-layer specifics:**

- Explicit routing rules should match `/v1/messages` and `/v1/messages/count_tokens`,
  use `continue` + `passthrough` auth, and preserve the client `Authorization` header.
- Response content-encoding strip (`src/server/proxy/handler.ts` —
  `STRIP_RESPONSE_HEADERS`). Node's fetch auto-decompresses upstream bodies
  when consumed as a stream, so forwarding `content-encoding: gzip|br` would
  cause clients to double-decode (ZlibError in Claude Code). `content-length`
  goes with it since the decoded length differs.
- SSE usage scanner reads Anthropic's nested shapes: `message_start`'s
  `body.message.usage` / `body.message.model`, `message_delta`'s top-level
  `body.usage`. `message_stop` terminates the stream (no `[DONE]`).
- System-prompt injection on `/v1/messages` mutates top-level `body.system`
  (string or content-block array; shape preserved).

## Config contract

`config.yaml` is the interface between llama-dash and llama-swap. Rules:

- Atomic writes (write to `.tmp`, fsync, rename).
- Preserve user comments and key order (YAML round-tripper).
- Validate against llama-swap's v284 `docs/config-schema.json` before writing. Keep the example schema URL and server validator pinned together.
- Back up the previous version on every write.
- Keep `./config:/config` as a directory bind mount in bundled compose files;
  single-file mounts pin an inode and break atomic rename-over saves.
- llama-swap reloads `-watch-config` changes through stat polling; SIGHUP is an
  upstream escape hatch, not the normal llama-dash save path.

## Before you call work "done"

Always run — in this order — and make sure each command exits clean before
reporting a task complete:

```bash
pnpm lint:fix       # biome lint --write .
pnpm format:fix     # biome format --write .
pnpm typecheck      # tsc --noEmit (TypeScript 7)
```

If any of them emit errors that aren't auto-fixable, fix them before
reporting done. Do not suppress rules to make errors go away unless
there's a specific, commented reason.

**Do not start `pnpm dev` as a "final smoke test" before handing work back.**
The user runs the dev server themselves. Starting it leaves a background
process bound to :5173 and conflicts with their session. If a change
genuinely needs a running server to verify, start it in the middle of
your work, verify, and kill it — don't leave one running at the end.

## Keep docs in sync

After shipping a new feature or making major changes, update these three
files before calling the work done:

1. **`AGENTS.md`** — repo layout, "What's shipped" section, admin API list.
2. **`README.md`** — feature list, routes list, any user-facing changes.
3. Plans and documentation can be saved as markdown in the `docs/` directory

Notes saved under `docs/*.md` should use a date-prefixed filename in the
format `YYYY_MM_DD_descriptive_name.md`.

## Scope discipline

- MVP-first. Only implement what the current task asks for. No preemptive
  abstractions.
- For exploratory questions ("how should we do X?"), propose and wait.
  Don't land code until the approach is agreed.
- If a task touches both the proxy and the admin surface, think about
  whether it should be two commits.
