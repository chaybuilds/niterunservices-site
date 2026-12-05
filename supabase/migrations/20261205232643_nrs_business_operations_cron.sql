-- Bounded internal preparation only; pg_cron already available in production.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
SELECT cron.schedule('nrs-business-operations','*/10 * * * *','SELECT nrs_bo_private.tick();');
