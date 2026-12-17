CREATE TABLE `request_payload_sizes` (
	`request_id` text PRIMARY KEY NOT NULL,
	`started_at` integer NOT NULL,
	`failed` integer NOT NULL,
	`stored_bytes` integer NOT NULL,
	`saved_bytes` integer,
	FOREIGN KEY (`request_id`) REFERENCES `request_payloads`(`request_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_payload_eviction` ON `request_payload_sizes` (`failed`,`started_at`);
--> statement-breakpoint
-- octet_length reads byte lengths from record headers without decoding bodies.
-- Original sizes for previously compressed captures are unknown.
INSERT INTO request_payload_sizes(request_id, started_at, failed, stored_bytes, saved_bytes)
SELECT p.request_id, p.started_at, r.status_code >= 400 OR r.error IS NOT NULL,
  coalesce(octet_length(p.request_headers),0) + coalesce(octet_length(p.response_headers),0)
  + coalesce(octet_length(p.request_body),0) + coalesce(octet_length(p.response_body),0)
  + coalesce(octet_length(p.request_body_zstd),0) + coalesce(octet_length(p.response_body_zstd),0),
  CASE WHEN p.request_body_zstd IS NULL AND p.response_body_zstd IS NULL THEN 0 END
FROM request_payloads p JOIN requests r ON r.id=p.request_id;
--> statement-breakpoint
-- Keep polling and enforcement constant-time, including after cascading deletes.
CREATE TABLE payload_totals AS SELECT coalesce(sum(stored_bytes),0) AS stored_bytes,
  coalesce(sum(saved_bytes),0) AS saved_bytes FROM request_payload_sizes;
--> statement-breakpoint
CREATE TRIGGER payload_size_insert AFTER INSERT ON request_payload_sizes BEGIN
  UPDATE payload_totals SET stored_bytes=stored_bytes+new.stored_bytes,
    saved_bytes=saved_bytes+coalesce(new.saved_bytes,0);
END;
--> statement-breakpoint
CREATE TRIGGER payload_size_delete AFTER DELETE ON request_payload_sizes BEGIN
  UPDATE payload_totals SET stored_bytes=stored_bytes-old.stored_bytes,
    saved_bytes=saved_bytes-coalesce(old.saved_bytes,0);
END;
--> statement-breakpoint
CREATE TRIGGER payload_size_update AFTER UPDATE OF stored_bytes,saved_bytes ON request_payload_sizes BEGIN
  UPDATE payload_totals SET stored_bytes=stored_bytes+new.stored_bytes-old.stored_bytes,
    saved_bytes=saved_bytes+coalesce(new.saved_bytes,0)-coalesce(old.saved_bytes,0);
END;
