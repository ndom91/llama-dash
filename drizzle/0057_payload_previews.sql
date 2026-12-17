ALTER TABLE `request_payload_sizes` ADD `preview_limit` integer;--> statement-breakpoint
CREATE INDEX `idx_payload_preview` ON `request_payload_sizes` (`started_at`,`request_id`);