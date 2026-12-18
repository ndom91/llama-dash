# Request detail context

`GET /api/requests/:id/context` is an authenticated, no-store read. The rail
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
