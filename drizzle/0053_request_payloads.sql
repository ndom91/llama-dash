CREATE TABLE `request_payloads` (
	`request_id` text PRIMARY KEY NOT NULL,
	`started_at` integer NOT NULL,
	`request_headers` text,
	`request_body` text,
	`response_headers` text,
	`response_body` text,
	FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO request_payloads (request_id, started_at, request_headers, request_body, response_headers, response_body)
SELECT id, started_at, request_headers, request_body, response_headers, response_body
FROM requests WHERE request_headers IS NOT NULL OR request_body IS NOT NULL
  OR response_headers IS NOT NULL OR response_body IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `idx_request_payloads_started_at` ON `request_payloads` (`started_at`);--> statement-breakpoint
DROP INDEX `idx_requests_payload_started_at`;--> statement-breakpoint
-- Free overflow pages once before SQLite rewrites the table for each dropped column.
UPDATE requests SET request_headers=NULL, request_body=NULL, response_headers=NULL, response_body=NULL
WHERE request_headers IS NOT NULL OR request_body IS NOT NULL OR response_headers IS NOT NULL OR response_body IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `requests` DROP COLUMN `request_headers`;--> statement-breakpoint
ALTER TABLE `requests` DROP COLUMN `request_body`;--> statement-breakpoint
ALTER TABLE `requests` DROP COLUMN `response_headers`;--> statement-breakpoint
ALTER TABLE `requests` DROP COLUMN `response_body`;