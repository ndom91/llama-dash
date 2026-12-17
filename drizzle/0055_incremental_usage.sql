-- Merge snapshots and late contributions directly. The original requests
-- for a partially pruned day may no longer exist.
CREATE TEMP TABLE merged_daily_stats AS
SELECT day, model, client_name, key_id, status_class, routing_action, client_host, end_user_id,
       sum(requests), sum(errors), sum(prompt_tokens), sum(completion_tokens),
       sum(total_tokens), sum(duration_ms_sum), sum(cost_usd_sum),
       sum(gen_completion_tokens), sum(gen_duration_ms)
FROM request_daily_stats
GROUP BY day, model, client_name, key_id, status_class, routing_action, client_host, end_user_id;
--> statement-breakpoint
DELETE FROM request_daily_stats;
--> statement-breakpoint
INSERT INTO request_daily_stats
  (day, model, client_name, key_id, status_class, routing_action, client_host, end_user_id,
   requests, errors, prompt_tokens, completion_tokens, total_tokens, duration_ms_sum,
   cost_usd_sum, gen_completion_tokens, gen_duration_ms)
SELECT * FROM merged_daily_stats;
--> statement-breakpoint
DROP TABLE merged_daily_stats;
--> statement-breakpoint
-- SQL NULLs compare distinct in a normal unique index. JSON preserves
-- the difference between null, an empty string, and the text 'null'.
CREATE UNIQUE INDEX idx_request_daily_stats_group ON request_daily_stats
  (day, json_array(model, client_name, key_id, status_class, routing_action, client_host, end_user_id));
