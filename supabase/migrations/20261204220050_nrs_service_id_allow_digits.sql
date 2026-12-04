-- Applied to production after the v1 schema: service ids may contain digits (b2b-brokerage).
ALTER TABLE public.nrs_service_definitions DROP CONSTRAINT nrs_service_definitions_id_check;
ALTER TABLE public.nrs_service_definitions ADD CONSTRAINT nrs_service_definitions_id_check CHECK (id ~ '^[a-z][a-z0-9-]{2,40}$');
