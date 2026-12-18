ALTER TABLE `requests` ADD `fresh_prompt_tokens` integer;--> statement-breakpoint
ALTER TABLE `requests` ADD `reused_prompt_tokens` integer;--> statement-breakpoint
ALTER TABLE `requests` ADD `draft_tokens` integer;--> statement-breakpoint
ALTER TABLE `requests` ADD `accepted_draft_tokens` integer;