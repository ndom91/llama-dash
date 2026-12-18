# Runtime performance and overload signals

## Prometheus

Request counts group by endpoint, model, HTTP status class and streaming mode. Unlisted endpoints share `other`, and missing or empty model names share `unknown` for both request and token totals.

Concurrent scrapes share one SQLite read for request and token totals, credential injection counts and latency percentiles. Successful results are reused for five seconds. Each scrape still reads current queue, hardware and process gauges. A disconnected scraper cancels the shared read only when no other scraper is waiting.

The server samples Node's event loop every 10 ms. The gauges report the last completed 30-second window, or the current partial window during startup. Scraping does not reset them. An idle process typically reports roughly 0.010 seconds because the values include the sampling interval.

| Metric | What to watch |
| --- | --- |
| `llama_dash_event_loop_delay_p50_seconds` | Typical time between samples |
| `llama_dash_event_loop_delay_p99_seconds` | Delays affecting the slowest 1% of samples |
| `llama_dash_event_loop_delay_max_seconds` | Isolated stalls that percentiles can miss |
| `llama_dash_log_queue_bytes` | UTF-8 bytes of pending request log strings, up to 32 MiB |
| `llama_dash_log_queue_depth` | Pending rows, up to 1,000 |
| `llama_dash_log_queue_payloads_dropped_total` | Rows stripped of headers and bodies to fit the byte budget |
| `llama_dash_log_queue_dropped_total` | Entire rows lost to queue limits or failed database writes |

The byte gauge measures queued data. SQLite, JavaScript objects and active inference streams use additional memory. The two drop counters reset on restart. Check their rates because a short burst can fill and drain the queue between scrapes.

## Request logging and dashboard updates

The server begins flushing pending logs after 25 ms. Each event-loop turn writes up to 100 requests and their usage updates. Rows waiting for the next turn still count toward both queue limits. Shutdown drains all remaining batches synchronously. If a batch fails, the server retries its rows individually. The recent-body cache and dashboard subscribers receive only committed requests.

When a streaming capture alone exceeds 32 MiB, the proxy releases its accumulated text and continues forwarding and scanning SSE usage. When a capture exceeds the available queue budget, the server keeps metadata, including token counts and timing, if it fits. This affects the saved log only. Inference responses pass through unchanged.

Dashboard streams share one encoded frame per event. If a reader has 1 MiB queued when a new event arrives, the server closes that stream. EventSource reconnects and the dashboard refreshes mounted queries.

## Production build

`pnpm build` generates Brotli and gzip variants for JavaScript, CSS and SVG assets of at least 1 KiB. The production server negotiates encoding and caches fingerprinted assets for one year. Keep the variants alongside the originals when copying the build. Article extraction and token counting load their dependencies on first use.

## Background analytics

With a file-backed database, the first analytics request starts one Node worker. It opens the migrated SQLite database read-only and runs each job in a consistent WAL read transaction. Request lists, counts, filters, histograms, usage reports, network lists and summaries, the model timeline and Prometheus request aggregates use this connection. The main thread handles auth, routing, live tunnel counts and writes. The worker accepts one active job and up to 64 waiting jobs. In-memory databases use the existing connection.

Model detail reads resolve literal peer suffixes using the model index and share one recent sample for statistics and key breakdowns. The server caches llama-swap configuration hints until the file identity or timestamps change.

Dashboard jobs run in arrival order. Up to eight dashboard jobs can pass a waiting Prometheus query before the worker runs it. This keeps interactive reads responsive during scrape bursts and prevents a continuous stream of dashboard jobs from starving monitoring. A dashboard read that arrives after a scrape has started still waits for the active job.

The worker runs from TypeScript in development. Ship the entire build, including `dist/analytics`, in production.

## Live dashboard

At startup the server reads the last 30 minutes of inference timings and token counts. Subsequent commits update the rolling minute totals, sparklines and exact upper median. Memory use depends on request volume in that window. Request bodies and headers stay out of these statistics.

The first viewer of a 15-minute, 1-hour, 6-hour or 24-hour model activity window seeds its 240 buckets from the analytics worker. Other viewers reuse the same buckets. If retention removes the last row used to separate history from live writes during this initial read, the server retries the read so reused SQLite row IDs cannot cause double counting. Only those four preset windows are cached. Late requests are assigned by start time, and failed transactions never contribute to the dashboard.

Dashboard disconnects remove pending analytics jobs. Active searches check a shared cancellation flag while matching text. Other jobs can stop between query stages. A native SQLite statement without a callback can finish before the worker sees cancellation. Shared model activity seeds continue if their first viewer disconnects.

## Retention cleanup

Scheduled and manual prunes share one run and use the settings from its start. Age and budget cleanup yield between batches of up to 250 rows or 4 MiB of stored captures. A larger capture is deleted alone. Small captures are marked in groups so future preview passes can skip them. Each commit evicts affected bodies from memory. If cleanup stops partway through, the next run can resume from the remaining rows. The usage watermark commits with the first inference batch to protect partially pruned days.

Usage count checks, repairs and manual SQLite compaction still run synchronously. Scheduled logs separate elapsed time for rollup, inference, relay, body, preview, budget and network stages. `maxSyncBatchMs` measures the longest timed synchronous operation, including individual preview reads, truncations and writes. Use the event-loop delay metrics to assess actual stalls. `payloadBytesFreed` measures the change in stored capture bytes from committed batches. SQLite may reuse this space before releasing pages to disk.

## Searching retained requests

A contentless FTS5 trigram index narrows metadata searches before the existing literal substring check. The initial migration indexes existing requests. SQLite triggers keep inserts, updates and retention deletes in sync. Headers and bodies are excluded. Terms shorter than three characters use direct matching. Rows with non-ASCII metadata are always checked with JavaScript case folding to preserve Unicode behavior. Common terms and logs with many such rows can still require substantial scanning.

## Captured payloads

Hover and keyboard selection prefetch only metadata. Clicking a request or pressing Enter starts the payload fetch before navigation. Request detail uses both stored phase timings when available, falling back to the capture for missing measurements. The collapsed stream panel counts characters and assembles the full text only when opened or copied.

Request metadata and optional captures are committed together. The `request_payloads` table holds headers and bodies, with one row per captured request. Body retention deletes the payload row independently. Request deletion cascades to its payload.

The first upgrade indexes retained metadata and moves existing captures into the new table before dropping the old columns. Back up the database before upgrading and allow extra startup time and free disk space for the copy, search index and SQLite write-ahead log. Compaction remains a separate manual operation.

Scheduled writes asynchronously compress each new request or response body of at least 4,096 UTF-8 bytes with Zstandard level 1 after applying capture limits. Set `PAYLOAD_COMPRESSION_MIN_BYTES` to change this threshold or use `0` to disable new compression. Headers remain plain text. The server keeps plain text for existing captures, unsuccessful compression, bodies that would grow, individual retries and synchronous shutdown writes. Detail and session reads decode compressed bodies on demand. Recent full bodies in memory still take precedence.

## Daily usage

Each committed inference adds to one UTC-day group by routed model, client, key, status class, routing action, client host and end user. The upgrade combines duplicate groups from existing totals so history survives even when raw logs have expired. The first write for an unseeded day includes any older requests still awaiting backfill.

After startup backfill, calendar reports use the grouped totals through today. Exact rolling windows, hourly charts and session breakdowns still read raw requests. Hourly maintenance checks counts for today and yesterday and rebuilds only missing or mismatched days. It preserves existing totals for days that may have been partially pruned.

## SQLite disk usage

The writer sets a 64 MiB journal size limit. SQLite can exceed it during large transactions or while a reader holds an old snapshot. SQLite trims excess space when it reuses the WAL. To release it sooner, POST to `/api/system/database/checkpoint` at a quiet time. This runs a truncating checkpoint and reports busy readers without waiting for them. Copying outstanding pages can still pause writes. Never delete the WAL manually.

The payload budget defaults to 30 GiB. It covers the actual stored bytes of request and response headers and bodies after compression. SQLite pages, indexes, metadata, unused space and the WAL are additional. Upgrading measures existing captures once without rewriting them. Each new capture records its size in the same transaction. The compression savings counter excludes older records with unknown original sizes.

Maintenance checks the budget every minute and during manual and hourly retention. Usage can temporarily exceed the limit. When over budget it removes whole captures, oldest successes first and then oldest failures, stopping as soon as the remaining captures fit. Metadata and usage totals survive. Lowering the budget can permanently remove captures before their age limit.

Fresh databases enable incremental vacuum automatically. Existing databases retain their vacuum mode until an administrator selects **Compact**. Back up first and allow up to twice the database size in additional free space. During this one-time conversion the full rewrite pauses dashboard and proxy traffic. System shows the resulting mode. Maintenance reclaims up to 1 MiB of pages every ten seconds while the inference proxy and log queue are idle, keeping 64 MiB for reuse. Checkpoints make the smaller file size visible on disk.

## Capture age limits

All ages run from the request start. The default policy keeps the originally captured bodies for three days. Until day seven it keeps a UTF-8 prefix of up to 32 KiB per body including a truncation marker. Headers expire with previews. Inference metadata lasts 30 days by default, then daily usage aggregates remain. Session breakdowns need the original metadata. MCP success and failure rows keep their separate age limits. Earlier deletion of the parent or budget eviction always takes precedence.

Existing explicit retention settings survive the upgrade. In **Settings → Logging & Privacy**, set **Delete bodies and headers** higher than **Full captures** to enable the preview window. The optional capture-time limit still applies first. Shortening replaces only oversized bodies, preserving the original storage format where possible. No historical compression pass runs. Increasing any limit cannot restore discarded content.

## Session history

Migration 0058 reads retained headers once for inference rows missing session attribution. The legacy lookup expires with the corresponding payload. New requests already store their session ID in metadata. The analytics worker merges the two chronological indexes for each page, with cancellation on disconnect.

Session pages target 4 MiB of decoded capture data, including the optional older context. Estimates include headers and conservatively count full cached bodies in addition to stored data. A larger request or a historical compressed capture with unknown original size travels alone. Mobile can fetch missing context separately. Session pages, mobile tool results and request details share a 16 MiB inactive browser cache budget. Visible transcripts can exceed this budget.

Session downloads pull chronological pages as the client reads. Markdown keeps the previous main exchange for transcript diffs across page boundaries. Cancelling a download aborts the pending page read. Clipboard copies stop at 4 MiB of UTF-8 JSONL and never write a partial session.


A `requests.pruned` event follows a cleanup that changed request metadata or captures, even when a later batch failed. It identifies up to 512 affected requests. Larger runs and stream reconnects refresh the whole payload cache. Active transcripts that need refreshing restart from the first page. The dashboard cannot revoke data already copied or exported.
