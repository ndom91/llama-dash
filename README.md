<img alt="llama-dash" src="./.github/assets/header.svg" width="100%" />

<p align="center">
<a href="#quick-start-docker-compose"><img alt="badge" src="https://shieldcn.dev/badge/Quick-Start.svg?size=lg&logo=lu%3ARocket&amp;logoColor=8A78A3&amp;color=070809&amp;valueColor=8A78A3"></a>
<a href="#manual-setup"><img alt="badge" src="https://shieldcn.dev/badge/Manual-Setup.svg?size=lg&logo=lu%3AHammer&amp;logoColor=8A78A3&amp;color=070809&amp;valueColor=8A78A3"></a>
<a href="#client-setup"><img alt="badge" src="https://shieldcn.dev/badge/Client-Setup.svg?size=lg&logo=ri%3ABsClaude&amp;logoColor=8A78A3&amp;color=070809&amp;valueColor=8A78A3"></a>
<a href="https://llama-dash.dev/docs"><img alt="badge" src="https://shieldcn.dev/badge/Documentation.svg?size=lg&logo=ri%3ATbBook&amp;logoColor=8A78A3&amp;color=070809&amp;valueColor=8A78A3"></a>
</p>

llama-dash is a dashboard and API gateway for your self-hosted [llama-swap](https://github.com/mostlygeek/llama-swap) + llama.cpp stack. Manage models, inspect requests, and control client access from one place.


```text
OpenAI SDK / Claude Code / Continue / Open WebUI
                    │
                    ▼
              llama-dash :3000
      dashboard · auth · logs · routing · metrics
             │                     │
             ▼                     ▼
      llama-swap :8080         direct /v1 upstreams
  llama.cpp models · peers      OpenAI · Anthropic
```

## What it does

https://github.com/user-attachments/assets/6aea9bf3-704a-4654-b324-319c21de99d0

- Monitor traffic, token usage, cost estimates, and CPU/GPU health. **System** shows telemetry sources, idle pauses and per-device memory, utilization, temperature and power limits across mixed GPU vendors.
- Historical request, usage and network queries, session lookups and model analytics use a read-only SQLite worker for file-backed deployments.
- Track event-loop delay and request log queue pressure with [Prometheus metrics](./docs/2026_12_17_runtime_performance.md) at `/metrics`. Scrapes share database aggregates for five seconds. Queue and hardware gauges are read on every scrape.
- Check allocated and reusable database space, WAL size, capture storage and compression savings on **System**. Use **checkpoint** there to truncate the WAL without a full database rewrite. New databases reclaim space incrementally. On upgrades, back up first and use **Compact** once during downtime to enable incremental vacuum. Allow free space for the rewrite (up to twice the database size).
- Inspect request history with filters (all-selected-by-default multi-selects, so "every key except this one" is one click), sorting, shareable time ranges, payloads, and timing details. SQLite stores captured payloads separately from searchable metadata. New bodies of 4 KiB or more use Zstandard when it saves space (set `PAYLOAD_COMPRESSION_MIN_BYTES=0` to disable). The payload budget defaults to 30 GiB under **Settings → Logging & Privacy**. The default retention policy keeps full captures for three days, then 32 KiB previews per body through day seven and inference metadata for 30 days. Saved limits take precedence. Daily usage totals outlive raw request logs.
- Open `/requests/:id` to see the [context rail](./docs/2026_12_18_request_context.md). It shows where time went, explains context window errors and cold starts, and links to nearby session turns or requests on the same key. With the network proxy enabled, it also shows connections from the same client within one minute. Older requests show only the timings available in the log. **Request Anatomy** breaks complete chat and Responses captures down by tools, system instructions, messages, and parameters. It shows captured sizes and approximate token counts.
- Check **Efficiency** on request details or in **Playground → Timing** for prompt cache reuse, fresh prefill tokens and speculative draft acceptance. Model details summarize the last 30 minutes and show decode speed. [How the metrics are calculated](./docs/2026_12_18_request_context.md#inference-efficiency).
- Download a session as JSONL or Markdown from **Export** on the session page. The browser streams the file from `/api/requests/:id/session/export?format=jsonl|md`. Copying JSONL to the clipboard is limited to 4 MiB. The menu checks loaded requests and disables raw export if an input is missing. Markdown marks incomplete captures. Affected JSONL rows include `captureWarnings` for missing or truncated bodies, including those on later pages.
- Browse session transcripts in pages sized by decoded payload bytes. Open dashboards refresh affected captures after retention runs. An affected transcript reopens at its first page.
- Load and unload models, inspect capabilities and history, pause inference (llama-swap v268+), and edit validated configuration.
- Control access with dashboard login, API keys, rate limits, model permissions, and MCP relay allow-lists.
- See when each key was last used on the **API Keys** page. Hover over the relative time for the exact local timestamp. “Never” means no request for that key remains in the log.
- Log where your agents connect: llama-dash doubles as an `HTTPS_PROXY` that records each tunnel's host, port, key, duration and bytes (metadata only, no TLS interception). Off by default.
- Route requests to local models, peers, or direct upstreams. Rewrite model names, reject requests, inject credentials or system prompts, and limit request sizes.
- Test chat, image, speech, transcription, and realtime voice models in the playground.
  Chat reads sampling defaults from each local model's `cmd` in the llama-swap YAML when `INFERENCE_CONFIG_FILE` is set. Use the sampling reset button to restore those defaults. The Reasoning dropdown lets you follow the model's default, request that thinking stop, or choose an effort level. If a local model lists efforts without `off` or `none`, the dropdown shows the lowest listed effort as a fallback. For example, Muse Glimmer 1.5 ignores the thinking toggle, so **Off if supported, else Low** uses Low instead of its Extra high default. Playground and model details show the levels llama-swap advertises, including for stopped models and peers. Automatic discovery can require a first load. If the catalog lacks levels, llama-dash checks only ready local models.




<table>
  <tr>
    <td align="center" valign="top">
      <sub><strong>Dashboard</strong><br />Live traffic, tokens, model residency with per-request ticks, upstream and GPU health</sub>
    </td>
    <td align="center" valign="top">
      <sub><strong>Playground</strong><br />Chat against local endpoints with request/response inspection</sub>
    </td>
    <td align="center" valign="top">
      <sub><strong>Request detail</strong><br />Diagnosis, lifecycle, request anatomy, related requests, and payloads</sub>
    </td>
    <td align="center" valign="top">
      <sub><strong>Logs</strong><br />Raw llama-swap, proxy, and upstream streams in one viewer</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img alt="Dark - Dashboard" src="./.github/assets/dashboard_001.png" />
    </td>
    <td valign="top">
      <img alt="Dark - Playground" src="./.github/assets/playground-chat.png" />
    </td>
    <td valign="top">
      <img alt="Dark - Request Details" src="./.github/assets/request-details.png" />
    </td>
    <td valign="top">
      <img alt="Dark - Logs" src="./.github/assets/logs_2.png" />
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <sub><strong>Model detail</strong><br />Load history, stats, recent requests, weights size, and config context</sub>
    </td>
    <td align="center" valign="top">
      <sub><strong>Session History</strong><br />View detailed session history</sub>
    </td>
    <td align="center" valign="top">
      <sub><strong>Policies</strong><br />Aliases, routing rules, passthrough auth, and request limits</sub>
    </td>
    <td align="center" valign="top">
      <sub><strong>Requests</strong><br />Searchable history with filters, sorting, and histogram</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img alt="Dark - Model Details" src="./.github/assets/model-details.png" />
    </td>
    <td valign="top">
      <img alt="Dark - Session History" src="./.github/assets/session_history_001.png" />
    </td>
    <td valign="top">
      <img alt="Dark - Policies" src="./.github/assets/policies_2.png" />
    </td>
    <td valign="top">
      <img alt="Dark - Requests" src="./.github/assets/requests.png" />
    </td>
  </tr>
</table>


## Quick start (Docker Compose)

The bundled stack runs llama-dash and llama-swap, with the dashboard and client API at `http://localhost:3000`. Choose AMD/Vulkan or NVIDIA/CUDA below. Both use the published `ghcr.io/ndom91/llama-dash:latest` image.

### 1. Copy the configuration

```bash
git clone https://github.com/ndom91/llama-dash.git
cd llama-dash
cp .env.example .env
cp config/config.example.yaml config/config.yaml
```

### 2. Set the secret and model

- Set `BETTER_AUTH_SECRET` in `.env` to the output of `openssl rand -base64 33`. Compose loads `.env` and won't start without this secret.
- Place a GGUF model in `./models/` and update its path and model ID in `config/config.yaml`. The example expects `./models/llama-3.gguf` with the ID `llama3`.
- If you plan to store upstream provider credentials, also set `CREDENTIAL_ENCRYPTION_KEY` in `.env`.

The example enables `logTimeFormat: rfc3339nano` so the Logs viewer can read original wall-clock timestamps from llama-swap's own messages, including replayed history. Existing configs can add this top-level option. This setting does not timestamp raw model output such as llama.cpp's process-uptime logs. Without an embedded timestamp, each source's initial batch shows `—` and subsequent live batches show browser receipt time, identified in the timestamp tooltip. Since llama-swap does not mark the history boundary, a source with no history also leaves its first live batch untimed. Reconnecting reloads history and resets this tracking.

### 3. Start the stack

Both Compose files pin llama-swap **v284** by verified image digest. Set `LLAMA_SWAP_IMAGE` in `.env` to override the complete image reference. See the [upgrade and rollback guide](./docs/2026_12_18_llama_swap_v284.md) for verification steps.

#### AMD / Vulkan

```bash
docker compose -f docker-compose.amd.yaml pull
docker compose -f docker-compose.amd.yaml up -d
```

Uses llama-swap's `unified-vulkan` image. The stack passes `/dev/dri` to both services for inference and dashboard GPU stats.

#### NVIDIA / CUDA

Requires the NVIDIA Container Toolkit on the host.

```bash
docker compose -f docker-compose.nvidia.yaml pull
docker compose -f docker-compose.nvidia.yaml up -d
```

Uses llama-swap's `unified-cuda13` image with `gpus: all`. It supports Turing (RTX 20xx, GTX 16xx) and newer GPUs. For Pascal cards such as the GTX 10xx or P40, set `LLAMA_SWAP_IMAGE=ghcr.io/mostlygeek/llama-swap:unified-cuda` and verify the image version.

### 4. Open the dashboard

Open `http://localhost:3000`, create the first dashboard user, then load your model from **Models**. llama-dash runs database migrations automatically at startup.

<details>
<summary>Image versions, local builds, and config reloads</summary>

Set `LLAMA_DASH_IMAGE_TAG` in `.env` to a [published image tag](https://github.com/ndom91/llama-dash/pkgs/container/llama-dash), such as a commit SHA tag, to pin a specific build.

To build locally, add `-f docker-compose.build.yaml` and `--build` to either vendor's `up` command:

```bash
docker compose -f docker-compose.amd.yaml -f docker-compose.build.yaml up -d --build
```

Both setups use llama-swap's [unified containers](https://github.com/mostlygeek/llama-swap#unified-container-recommended) and share the `./config/` directory between services. This lets llama-dash save `config.yaml` atomically and llama-swap reload it with `-watch-config`. Model files are mounted from `./models/`.

</details>

## Manual setup

The performance adapter supports both llama-swap v272 and v284. Leave performance monitoring enabled for inference-host CPU, RAM and GPU readings. Local monitoring is the fallback when readings are unavailable. The config editor validates against the v284 schema. [Bare-metal upgrade and rollback steps](./docs/2026_12_18_llama_swap_v284.md#bare-metal).

For an existing llama-swap instance, install **Node 26+** and **pnpm**, then run these commands from the repository:

```bash
cp .env.example .env   # edit INFERENCE_BASE_URL to point at your instance
pnpm install
pnpm db:migrate        # creates data/dash.db
pnpm dev               # http://localhost:5173
```

For production behind Caddy, see the [example Caddyfile](./config/Caddyfile.example) and [reverse proxy setup](https://llama-dash.dev/docs/getting-started/manual-setup#caddy-reverse-proxy).

See the [environment variables reference](https://llama-dash.dev/docs/reference/environment-variables) for all variables, defaults, and deployment notes.

## Client setup

The **Connect** page has connection examples per request type (text, image, speech, transcribe, realtime, embeddings). Each type card lists the models that support it, based on llama-swap capability metadata. Pick a client (curl, Python, TypeScript, Claude Code, opencode, Home Assistant) and a model, and the snippet fills in your base URL and key. The selection lives in the URL, so links are shareable.

For Claude Code OAuth, match `/v1/messages` and `/v1/messages/count_tokens` in **Policies**. Choose **direct upstream** with `https://api.anthropic.com/v1`, use `continue` and `passthrough`, and preserve client Authorization. Direct routing bypasses llama-swap and needs no peer configuration.

See the [Claude Code & Anthropic passthrough guide](https://llama-dash.dev/docs/clients/claude-code) for proxy setup.

### Agent network logging

Turn the forward proxy on from the **Network** page (or Settings › Network proxy), then start the agent with:

```sh
HTTPS_PROXY=http://agent:sk-your-key@llama-dash:5173 \
NO_PROXY=llama-dash,localhost,127.0.0.1 \
claude
```

Each completed CONNECT tunnel logs its destination host and port, API key ID, duration, bytes each way, and outcome. The **Network** page (`/network`) highlights completed tunnels as they arrive. Press `/` to search by host, use `↑` and `↓` to navigate, and press Enter to inspect a connection. The chart and totals refresh within five seconds of activity.

Both **Requests** and **Network** let you select time buckets to narrow the log. **Clear filters** resets the search, filters, and selected buckets while keeping the timeframe. On smaller screens, expand **Filters** or **Traffic** to use those controls.

Host search matches substrings, while links in the drawer match the exact host. Select a row to compare connections by host, key or client within the current time range. Use **J** and **K** to step between rows, **Enter** to inspect and **Esc** to close. The CONNECT code describes the proxy response. The total duration includes setup and the TCP connect time.

Contents are never decrypted. A valid API key is always required. Only port 443 is allowed by default, and private, loopback and cloud-metadata destinations are refused unless you allow them.

Notes:

- The proxy allows 512 pending and open tunnels combined. DNS and TCP setup share a 10-second deadline.
- In Settings, press Enter or leave a numeric field to save the idle timeout or retention period.
- `HTTPS_PROXY` is voluntary. Anything that ignores it, or uses SSH (for example a gitconfig `insteadOf` rewriting GitHub URLs to `git@`), goes direct and isn't logged.
- Plain Node scripts need `NODE_USE_ENV_PROXY=1` to honour `HTTPS_PROXY`.
- Plain-HTTP `HTTP_PROXY` isn't supported yet.

## Acknowledgements

This project was developed with significant assistance from LLMs. Architecture decisions, implementation, and documentation were all shaped through human-AI collaboration.

## License

MIT
