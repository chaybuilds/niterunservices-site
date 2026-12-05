-- One bounded NRS-only scheduler; never dispatches network, payments or model calls.
-- pg_cron is a database extension shared by the project; this migration registers only this named job.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
SELECT cron.schedule('nrs-review-workforce','*/15 * * * *','SELECT nrs_runtime.review_tick();');
