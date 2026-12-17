-- Only searchable metadata goes into the index. SQLite lower() is ASCII-only.
-- Mark non-ASCII and embedded-NUL rows for exact JavaScript matching instead.
CREATE VIEW request_search_source AS
SELECT rid, CASE WHEN length(terms) = length(CAST(terms AS BLOB))
  THEN lower(terms) ELSE '★★★' END AS terms
FROM (
  SELECT rowid AS rid, concat_ws(' ', endpoint, method, model, client_name,
    client_host, end_user_id, session_id, status_code) AS terms FROM requests
);
--> statement-breakpoint
CREATE VIRTUAL TABLE request_search USING fts5(
  terms, tokenize='trigram case_sensitive 1', content='', contentless_delete=1, detail=none
);
--> statement-breakpoint
INSERT INTO request_search(rowid, terms) SELECT rid, terms FROM request_search_source;
--> statement-breakpoint
CREATE TRIGGER request_search_insert AFTER INSERT ON requests BEGIN
  INSERT INTO request_search(rowid, terms) SELECT rid, terms FROM request_search_source WHERE rid = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER request_search_delete AFTER DELETE ON requests BEGIN
  DELETE FROM request_search WHERE rowid = old.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER request_search_update AFTER UPDATE OF endpoint, method, model, client_name,
  client_host, end_user_id, session_id, status_code ON requests BEGIN
  DELETE FROM request_search WHERE rowid = old.rowid;
  INSERT INTO request_search(rowid, terms) SELECT rid, terms FROM request_search_source WHERE rid = new.rowid;
END;
