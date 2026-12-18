-- Only historical inference captures need this fallback. New writes already
-- populate requests.session_id. Expire these associations with their headers.
CREATE TABLE legacy_sessions (
  session_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  id TEXT NOT NULL REFERENCES request_payloads(request_id) ON DELETE CASCADE,
  PRIMARY KEY(session_id, started_at, id)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX idx_legacy_session_payload ON legacy_sessions(id);
--> statement-breakpoint
INSERT OR IGNORE INTO legacy_sessions
SELECT trim(h.value), r.started_at, r.id
FROM request_payloads p JOIN requests r ON r.id=p.request_id
JOIN json_each(CASE WHEN json_valid(p.request_headers) THEN p.request_headers END) h
WHERE r.session_id IS NULL AND r.request_class='inference'
  AND h.key IN ('x-claude-code-session-id','session-id')
  AND h.type='text' AND trim(h.value)<>'';
