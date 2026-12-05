-- Keep provider, visit and payment tables restricted. Return only administrator-approved aggregates.
CREATE FUNCTION nrs_growth_private.density()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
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

REVOKE ALL ON FUNCTION nrs_growth_private.density() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION nrs_growth_private.density() TO authenticated;
CREATE OR REPLACE FUNCTION public.nrs_growth_density()
 RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT nrs_growth_private.density();
$$;
REVOKE ALL ON FUNCTION public.nrs_growth_density() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_growth_density() TO authenticated;
