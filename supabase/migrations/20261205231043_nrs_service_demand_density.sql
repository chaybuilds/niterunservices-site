-- Demand-led enterprise expansion. Additive, no booking/payment/dispatch side effects.
-- Public intake is write-only; customer contact details are visible only to platform admins.
CREATE SCHEMA IF NOT EXISTS nrs_growth_private;
REVOKE ALL ON SCHEMA nrs_growth_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA nrs_growth_private TO anon, authenticated;

CREATE TABLE public.nrs_service_demand (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_key uuid NOT NULL UNIQUE,
 category text NOT NULL CHECK(category IN ('cleaning','turnover','detailing','lawn','cleanout','facilities','other')),
 city text NOT NULL CHECK(char_length(city) BETWEEN 2 AND 80),
 state text NOT NULL CHECK(state IN ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY')),
 zip text NOT NULL CHECK(zip ~ '^[0-9]{5}$'),
 request_text text NOT NULL CHECK(char_length(request_text) BETWEEN 10 AND 1200),
 contact_name text NOT NULL CHECK(char_length(contact_name) BETWEEN 2 AND 100),
 contact_email text NOT NULL CHECK(char_length(contact_email) BETWEEN 5 AND 180 AND contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
 timing text NOT NULL CHECK(timing IN ('asap','week','month','flexible')),
 cadence text NOT NULL CHECK(cadence IN ('once','recurring','unsure')),
 source text NOT NULL CHECK(source IN ('direct','google_maps','google_search','social','referral','partner','other')),
 consent_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','qualified','closed','rejected')),
 review_note text NOT NULL DEFAULT '' CHECK(char_length(review_note)<=500),
 reviewed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX nrs_service_demand_recent ON public.nrs_service_demand(created_at DESC);
CREATE INDEX nrs_service_demand_email_recent ON public.nrs_service_demand(contact_email,created_at DESC);
CREATE INDEX nrs_service_demand_market ON public.nrs_service_demand(state,city,category,zip,created_at DESC);
ALTER TABLE public.nrs_service_demand ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_service_demand FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE(status,review_note,reviewed_at) ON public.nrs_service_demand TO authenticated;
CREATE POLICY nrs_service_demand_admin_read ON public.nrs_service_demand FOR SELECT TO authenticated USING ((select public.nrs_is_admin()));
CREATE POLICY nrs_service_demand_admin_review ON public.nrs_service_demand FOR UPDATE TO authenticated
 USING ((select public.nrs_is_admin())) WITH CHECK ((select public.nrs_is_admin()) AND char_length(btrim(review_note))>=5 AND reviewed_at IS NOT NULL);

-- A deliberately narrow public submission exception: no readback, no privileged dispatch.
-- The private helper can only insert a validated, consented request under serialized limits.
CREATE FUNCTION nrs_growth_private.submit(
 p_key uuid,p_category text,p_city text,p_state text,p_zip text,p_request text,p_name text,p_email text,
 p_timing text,p_cadence text,p_source text,p_consent boolean,p_trap text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_email text:=lower(btrim(p_email));v_city text:=lower(regexp_replace(btrim(p_city),'[[:space:]]+',' ','g'));
BEGIN
 IF p_consent IS DISTINCT FROM true OR p_key IS NULL OR coalesce(p_trap,'')<>'' THEN RAISE EXCEPTION 'invalid request' USING ERRCODE='22023'; END IF;
 -- Global and per-address limits serialize concurrent submissions (not proof of identity).
 PERFORM pg_advisory_xact_lock(hashtext('nrs_service_demand_submit_v1'));
 IF EXISTS(SELECT 1 FROM public.nrs_service_demand WHERE request_key=p_key AND contact_email=v_email AND category=p_category AND city=v_city AND state=upper(btrim(p_state)) AND zip=btrim(p_zip) AND request_text=btrim(p_request)) THEN RETURN true; END IF;
 IF EXISTS(SELECT 1 FROM public.nrs_service_demand WHERE request_key=p_key) THEN RAISE EXCEPTION 'request conflict' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM public.nrs_service_demand WHERE created_at>now()-interval '24 hours')>=200
  OR (SELECT count(*) FROM public.nrs_service_demand WHERE contact_email=v_email AND created_at>now()-interval '24 hours')>=3 THEN
  RAISE EXCEPTION 'request limit reached; please contact support' USING ERRCODE='54000'; END IF;
 IF EXISTS(SELECT 1 FROM public.nrs_service_demand WHERE contact_email=v_email AND category=p_category AND city=v_city AND state=upper(btrim(p_state)) AND zip=btrim(p_zip)
  AND request_text=btrim(p_request) AND created_at>now()-interval '24 hours') THEN RETURN true; END IF;
 INSERT INTO public.nrs_service_demand(request_key,category,city,state,zip,request_text,contact_name,contact_email,timing,cadence,source)
 VALUES(p_key,p_category,v_city,upper(btrim(p_state)),btrim(p_zip),btrim(p_request),btrim(p_name),v_email,p_timing,p_cadence,p_source);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION nrs_growth_private.submit(uuid,text,text,text,text,text,text,text,text,text,text,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION nrs_growth_private.submit(uuid,text,text,text,text,text,text,text,text,text,text,boolean,text) TO anon,authenticated;

CREATE FUNCTION public.nrs_submit_service_demand(
 p_key uuid,p_category text,p_city text,p_state text,p_zip text,p_request text,p_name text,p_email text,
 p_timing text,p_cadence text,p_source text,p_consent boolean,p_trap text
) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT nrs_growth_private.submit(p_key,p_category,p_city,p_state,p_zip,p_request,p_name,p_email,p_timing,p_cadence,p_source,p_consent,p_trap);
$$;
REVOKE ALL ON FUNCTION public.nrs_submit_service_demand(uuid,text,text,text,text,text,text,text,text,text,text,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_submit_service_demand(uuid,text,text,text,text,text,text,text,text,text,text,boolean,text) TO anon,authenticated;

CREATE FUNCTION public.nrs_review_service_demand(p_id uuid,p_status text,p_note text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN ('qualified','closed','rejected') OR char_length(btrim(coalesce(p_note,''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'review reason required' USING ERRCODE='22023'; END IF;
 UPDATE public.nrs_service_demand SET status=p_status,review_note=btrim(p_note),reviewed_at=now()
  WHERE id=p_id AND status IN ('submitted','qualified');
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.nrs_review_service_demand(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_review_service_demand(uuid,text,text) TO authenticated;

-- Whole-population recent intake plus active storefront records. Inquiries are NOT bookings.
-- No inactive QA storefronts; doc presence is NOT independent verification or available capacity.
CREATE FUNCTION public.nrs_growth_density()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_rows jsonb;v_channels jsonb;v_zips jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE='42501'; END IF;
 WITH active_stores AS (
  SELECT s.workspace_id,s.enterprise_type AS category,lower(regexp_replace(btrim(s.city),'[[:space:]]+',' ','g')) AS city,s.state,s.service_zips,s.card_payments
  FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id=s.workspace_id WHERE s.active AND NOT w.paused
 ), demand AS (
  SELECT category,city,state,count(*) FILTER(WHERE status<>'rejected') AS requests,
   count(*) FILTER(WHERE status='submitted') AS unreviewed,
   count(*) FILTER(WHERE status='qualified') AS qualified,
   count(DISTINCT zip) FILTER(WHERE status<>'rejected') AS requested_zips,
   count(*) FILTER(WHERE status<>'rejected' AND NOT EXISTS(SELECT 1 FROM active_stores s WHERE s.category=d.category AND s.city=d.city AND s.state=d.state AND d.zip=ANY(s.service_zips))) AS uncovered_requests,
   count(*) FILTER(WHERE status='qualified' AND NOT EXISTS(SELECT 1 FROM active_stores s WHERE s.category=d.category AND s.city=d.city AND s.state=d.state AND d.zip=ANY(s.service_zips))) AS uncovered_qualified,
   count(*) FILTER(WHERE status='qualified' AND cadence='recurring') AS qualified_recurring
  FROM public.nrs_service_demand d WHERE created_at>=now()-interval '30 days' GROUP BY category,city,state
 ), supply AS (
  SELECT category,city,state,count(*) AS active_storefronts,count(*) FILTER(WHERE card_payments) AS card_enabled,
   sum((SELECT count(*) FROM public.nrs_providers p WHERE p.workspace_id=s.workspace_id AND p.status='active')) AS active_providers,
   sum((SELECT count(*) FROM public.nrs_providers p WHERE p.workspace_id=s.workspace_id AND p.status='active' AND nullif(p.insurance_path,'') IS NOT NULL AND p.insurance_expires>=current_date AND nullif(p.id_path,'') IS NOT NULL AND p.agreement_accepted_at IS NOT NULL)) AS providers_with_current_docs,
   sum((SELECT count(*) FROM public.nrs_plans p WHERE p.workspace_id=s.workspace_id AND p.status='active' AND p.cadence<>'once')) AS active_recurring_plans,
   sum((SELECT count(*) FROM public.nrs_visits v WHERE v.workspace_id=s.workspace_id AND v.scheduled_date>=current_date-30 AND v.scheduled_date<=current_date AND v.status='paid' AND nullif(v.payment_intent,'') IS NOT NULL AND v.charged_cents>0)) AS processor_paid_records,
   sum((SELECT count(*) FROM public.nrs_visits v WHERE v.workspace_id=s.workspace_id AND v.scheduled_date>=current_date-30 AND v.scheduled_date<=current_date AND v.status='collected')) AS manually_collected_records,
   sum((SELECT count(*) FROM public.nrs_visits v WHERE v.workspace_id=s.workspace_id AND v.scheduled_date>=current_date AND v.scheduled_date<=current_date+7 AND v.status='scheduled' AND v.provider_id IS NULL)) AS unassigned_next_7d
  FROM active_stores s GROUP BY category,city,state
 ), combined AS (
  SELECT coalesce(d.category,s.category) AS category,coalesce(d.city,s.city) AS city,coalesce(d.state,s.state) AS state,
   coalesce(d.requests,0) AS requests,coalesce(d.unreviewed,0) AS unreviewed,coalesce(d.qualified,0) AS qualified,coalesce(d.requested_zips,0) AS requested_zips,
   coalesce(d.uncovered_requests,0) AS uncovered_requests,coalesce(d.uncovered_qualified,0) AS uncovered_qualified,coalesce(d.qualified_recurring,0) AS qualified_recurring,
   coalesce(s.active_storefronts,0) AS active_storefronts,coalesce(s.card_enabled,0) AS card_enabled,coalesce(s.active_providers,0) AS active_providers,
   coalesce(s.providers_with_current_docs,0) AS providers_with_current_docs,coalesce(s.active_recurring_plans,0) AS active_recurring_plans,
   coalesce(s.processor_paid_records,0) AS processor_paid_records,coalesce(s.manually_collected_records,0) AS manually_collected_records,
   coalesce(s.unassigned_next_7d,0) AS unassigned_next_7d
  FROM demand d FULL JOIN supply s USING(category,city,state)
 ) SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY uncovered_qualified DESC,qualified DESC,requests DESC,city,category),'[]'::jsonb) INTO v_rows FROM combined c;
 SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY requests DESC,source),'[]'::jsonb) INTO v_channels
 FROM (SELECT source,count(*) FILTER(WHERE status<>'rejected') AS requests,count(*) FILTER(WHERE status='qualified') AS qualified FROM public.nrs_service_demand WHERE created_at>=now()-interval '30 days' GROUP BY source)c;
 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY qualified DESC,requests DESC,state,city,category,zip),'[]'::jsonb) INTO v_zips
 FROM (
  SELECT d.category,d.city,d.state,d.zip,count(*) FILTER(WHERE d.status<>'rejected') AS requests,
   count(*) FILTER(WHERE d.status='qualified') AS qualified,
   count(*) FILTER(WHERE d.status='qualified' AND d.cadence='recurring') AS qualified_recurring,
   EXISTS(SELECT 1 FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id=s.workspace_id
    WHERE s.active AND NOT w.paused AND s.enterprise_type=d.category AND lower(regexp_replace(btrim(s.city),'[[:space:]]+',' ','g'))=d.city
      AND s.state=d.state AND d.zip=ANY(s.service_zips)) AS configured_coverage
  FROM public.nrs_service_demand d WHERE d.created_at>=now()-interval '30 days' AND d.status<>'rejected'
  GROUP BY d.category,d.city,d.state,d.zip
 ) z;
 RETURN jsonb_build_object('observed_at',now(),'window_days',30,'markets',v_rows,'channels',v_channels,'zips',v_zips,'evidence','customer_reported_intake_and_operating_records');
END $$;
REVOKE ALL ON FUNCTION public.nrs_growth_density() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_growth_density() TO authenticated;
