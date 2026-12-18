# Request detail context

`GET /api/requests/:id/context` is an authenticated, no-store read. The context endpoint
loads independently of metadata and payloads. Its response contains phase
durations and offsets, optional diagnosis data, and compact summaries. It
does not return request bodies, response text, tool arguments, or headers.

The analytics reader selects up to two turns on either side of the current
request by start time and ID. Numbering includes retained legacy session
headers. Without a session, the reader selects up to 18 nearby requests on
the same key to fill six rows after grouping consecutive errors. The current
request stays separate. The window starts 15 minutes before the request.
For a cold start with follow-ups, the window instead covers the following
15 minutes to show recovery. A warm summary requires observed residency.
Missing keys do not group anonymous clients together.

When the network proxy is enabled, up to six tunnels from the same client
within 60 seconds of the request start appear. The Network link uses
`client` for the originating address and disables default destination
exclusions. The upper time bound is exclusive, so it includes one extra
millisecond to cover exactly +60 seconds.

## Request anatomy

Below Lifecycle, the browser uses the existing payload read to measure
complete chat and Responses request bodies. Missing, truncated and invalid
captures have no anatomy section. Sizes use the original UTF-8 JSON, including
escapes and whitespace. Tools covers the full tools array. System includes
top-level system blocks or instructions and system or developer messages.
Messages covers the remaining turns or Responses input items. Params includes
all remaining fields, outer keys, separators and framing.

The token column apportions reported input tokens by each part's share of
prompt bytes, excluding params. It includes separately reported Anthropic
cache tokens and uses the upstream prompt count for context window errors.
Without a positive count, the estimate assumes four bytes per token.
Individual estimates can be inaccurate, especially for media and tool schemas.

## Timing coverage

- New HTTP requests store proxy auth and policy checks, routing and transforms,
  upstream dispatch and response headers in `requests.proxy_timing_json`.
  Auth and routing aggregate separate operations. Reading a body can occur
  between them. The chart groups each operation's active time together.
- llama-swap's `modelStatus` stream supplies observed stopping, stopped,
  starting and ready transitions. A disconnect discards pending observations.
  A cold start requires a successful request that spent more than half its
  time waiting for a nonresident model. The two-part bar assigns the
  remaining wall time, including proxy overhead, to inference.
- The backend supplies no causal request ID for a swap. The rail attributes
  a single observed eviction to the first proxied call waiting for that
  model and matches the start time, model and ready instant to the retained
  request. Concurrent manual operations can make that attribution uncertain.
  TTL comes from the mounted configuration at load time when available.
- **Missing timestamps** include upstream queue entry and exit, tokenizer
  start and end, exact prefill and decode boundaries, and a separate
  non-streaming close. Queue time is omitted. For a context overrun,
  `upstream: tokenize` measures the proxy wait for error headers after
  dispatch or model readiness, including network transit. Error return
  covers the remainder. Without headers it is an end marker.
- Upstream prefill and decode durations are aligned to the last observed
  output, falling back to stream completion or the request end. A recorded
  stream close runs from the terminal event to close. Historical requests
  lack proxy checkpoints. The 15-second model poll is too coarse to
  reconstruct historical waits.
- Body-derived details require a retained or recent capture. The rail reads
  up to 512 KiB per session response or selected response, 32 KiB per
  neighboring key error and 10 MiB of the selected prompt for tool share.
  A missing capture falls back to available metadata.

## Inference efficiency

Request details and Playground → Timing display the counters llama-server
reports in `timings`. Cache reuse is `cache_n / (cache_n + prompt_n)`. The
first count is reused input and the second is fresh prefill work. Draft
acceptance is `draft_n_accepted / draft_n`. A high acceptance rate alone
doesn't prove a speedup. Compare decode speed on similar workloads with
and without speculative decoding.

Model details use successful, uninterrupted requests from the last 30 minutes.
Each ratio uses summed counts from requests reporting both fields. An absent
counter, a zero denominator or more acceptances than proposals gives no ratio.
Zero hits or zero acceptances with a positive denominator display as 0%.
Decode speed divides total output tokens by total reported decode seconds for
calls with both values. The existing average tok/s includes the full request
duration, including load and prefill.

Migration 0060 adds nullable counters to new request logs. No historical
payload scan is performed. The counters survive disabled body capture and
payload eviction. SSE snapshots replace earlier readings field by field.
Non-streaming proxy extraction uses the existing 256 KiB JSON scan limit.
Provider usage and billing cache counts take precedence. When usage omits
a prompt count, llama-dash sums fresh and reused tokens if both are known.
Draft proposals never count toward output usage.
