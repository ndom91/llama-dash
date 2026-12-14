CREATE TABLE `network_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`key_id` text,
	`client_host` text,
	`user_agent` text,
	`target_host` text NOT NULL,
	`target_port` integer NOT NULL,
	`resolved_ip` text,
	`outcome` text NOT NULL,
	`status_code` integer NOT NULL,
	`bytes_up` integer DEFAULT 0 NOT NULL,
	`bytes_down` integer DEFAULT 0 NOT NULL,
	`connect_ms` integer,
	`error` text
);
--> statement-breakpoint
CREATE INDEX `idx_network_connections_started_at_id` ON `network_connections` (`started_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_network_connections_key_started_at` ON `network_connections` (`key_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `idx_network_connections_host_started_at` ON `network_connections` (`target_host`,`started_at`);