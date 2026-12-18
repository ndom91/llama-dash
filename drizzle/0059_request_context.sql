ALTER TABLE `requests` ADD `proxy_timing_json` text;--> statement-breakpoint
CREATE INDEX `idx_network_connections_client_started_at` ON `network_connections` (`client_host`,`started_at`);