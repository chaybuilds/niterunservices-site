-- Ten AI-native business packages and one deterministic, private intelligence runtime.
-- No model calls, commercial releases, external messages, paid work or automatic customer-data ingestion.
INSERT INTO public.nrs_ep_packages(id,version,name,market_scope,description,planned_price_cents,planned_cost_cents,planned_volume,workflow_manifest,qualification_note) VALUES
('ai_opportunity',1,'Commercial opportunity intelligence','national','Find and assess tenders, contracts and commercial opportunities.',100000,40000,5,'["Research public opportunities","Validate eligibility and deadline","Prepare bid/no-bid economics","Human review of shortlist"]'::jsonb,'Review source, eligibility, deadline and bid economics; never submit a bid automatically.'),
('ai_sales',1,'Sales intelligence','national','Research buyer organizations, demand signals and commercial fit.',100000,45000,5,'["Research companies","Check signal and evidence","Rank fit and expected contribution","Review CRM candidates"]'::jsonb,'Use public business evidence; no contact scraping, automated outreach or inferred conversion from fit score.'),
('ai_bi',1,'White-label business intelligence','national','Produce evidence-backed recurring business performance and competitor briefs.',100000,40000,5,'["Collect approved aggregate measures","Compare periods","Flag low sample and change","Review branded report"]'::jsonb,'Check metric definition and comparable periods; no inferred causality or unsupported competitive claims.'),
('ai_recovery',1,'Revenue recovery operations','national','Identify neglected quotes and inbound opportunities for client-authorized follow-up.',100000,45000,5,'["Identify unresolved quotes","Check contact authority","Estimate incremental contribution","Prepare approved follow-up list"]'::jsonb,'Use consented client records and opt-out controls; no messages or debt collection.'),
('ai_documents',1,'Document operations','national','Triage document processing quality and workload from non-sensitive aggregate data.',100000,45000,5,'["Define fields","Measure extraction completeness","Route exceptions","Review structured output"]'::jsonb,'Redact and authorize documents separately; mandatory review for missing fields and exceptions.'),
('ai_procurement',1,'Procurement intelligence','national','Compare supplier economics and switching costs.',150000,65000,5,'["Collect comparable quotations","Check qualification","Calculate savings net of switching costs","Human supplier decision"]'::jsonb,'Verify supplier, terms, quality and conflicts; no purchasing authority.'),
('ai_support',1,'Customer operations','national','Prioritize support workload and service-level risks.',150000,70000,5,'["Classify support workload","Calculate capacity gap","Escalate SLA exceptions","Review response drafts"]'::jsonb,'Use non-sensitive aggregates; critical issues require human escalation, no automated messages.'),
('ai_billing',1,'Billing operations','national','Identify invoice reconciliation gaps and exceptions.',75000,35000,5,'["Reconcile amounts","Flag discrepancies and disputes","Prioritize human verification","Prepare administrative report"]'::jsonb,'Administrative reconciliation only; no collection, financial advice or money movement.'),
('ai_ecommerce',1,'E-commerce operations','national','Prioritize listing defects and order exceptions.',125000,55000,5,'["Audit aggregate catalog health","Check order exceptions","Estimate remediation workload","Review maintenance queue"]'::jsonb,'Check store permissions and customer data boundaries; no edits, refunds or customer contacts.'),
('ai_property',1,'Property operations','national','Prioritize maintenance and turnover coordination workloads.',150000,70000,5,'["Triage maintenance volume","Check urgent work","Evaluate scheduling capacity","Review vendor coordination"]'::jsonb,'Urgent safety issues go to a human; no access codes, tenant data or automatic dispatch.');
CREATE TABLE public.nrs_ai_specs(
 package_id text NOT NULL,package_version int NOT NULL,fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='array'),boundary text NOT NULL,
 PRIMARY KEY(package_id,package_version),FOREIGN KEY(package_id,package_version) REFERENCES public.nrs_ep_packages(id,version) ON DELETE RESTRICT
);
INSERT INTO public.nrs_ai_specs VALUES
('ai_opportunity',1,'["contract_value_cents","delivery_cost_cents","bid_cost_cents","win_probability_bps","days_remaining","eligibility_confirmed"]'::jsonb,'Review source, eligibility, deadline and bid economics; never submit a bid automatically.'),
('ai_sales',1,'["fit_score","signal_score","contract_value_cents","delivery_cost_cents","conversion_probability_bps","acquisition_cost_cents"]'::jsonb,'Use public business evidence; no contact scraping, automated outreach or inferred conversion from fit score.'),
('ai_bi',1,'["prior_value","current_value","sample_count","minimum_sample"]'::jsonb,'Check metric definition and comparable periods; no inferred causality or unsupported competitive claims.'),
('ai_recovery',1,'["quote_value_cents","delivery_cost_cents","recovery_probability_bps","followup_cost_cents","contact_authorized","open_quote"]'::jsonb,'Use consented client records and opt-out controls; no messages or debt collection.'),
('ai_documents',1,'["documents","fields_required","fields_verified","exceptions","minutes_per_document"]'::jsonb,'Redact and authorize documents separately; mandatory review for missing fields and exceptions.'),
('ai_procurement',1,'["current_unit_cents","alternative_unit_cents","monthly_units","switching_cost_cents","qualification_confirmed"]'::jsonb,'Verify supplier, terms, quality and conflicts; no purchasing authority.'),
('ai_support',1,'["open_tickets","overdue_tickets","minutes_per_ticket","available_minutes","critical_tickets"]'::jsonb,'Use non-sensitive aggregates; critical issues require human escalation, no automated messages.'),
('ai_billing',1,'["invoiced_cents","received_cents","credited_cents","disputed_cents","days_overdue"]'::jsonb,'Administrative reconciliation only; no collection, financial advice or money movement.'),
('ai_ecommerce',1,'["active_listings","listing_defects","open_orders","order_exceptions","minutes_per_exception"]'::jsonb,'Check store permissions and customer data boundaries; no edits, refunds or customer contacts.'),
('ai_property',1,'["open_requests","overdue_requests","urgent_requests","minutes_per_request","available_minutes"]'::jsonb,'Urgent safety issues go to a human; no access codes, tenant data or automatic dispatch.');
CREATE TABLE public.nrs_ai_runs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 package_id text NOT NULL,package_version int NOT NULL,request_key uuid NOT NULL,created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 source_kind text NOT NULL CHECK(source_kind IN ('synthetic','operator_aggregate')),observed_on date NOT NULL,
 records jsonb NOT NULL CHECK(jsonb_typeof(records)='array' AND jsonb_array_length(records) BETWEEN 1 AND 30 AND octet_length(records::text)<=20000),
 input_sha256 text NOT NULL CHECK(input_sha256 ~ '^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(package_id,package_version) REFERENCES public.nrs_ai_specs(package_id,package_version) ON DELETE RESTRICT,UNIQUE(workspace_id,request_key)
);
CREATE INDEX nrs_ai_runs_workspace ON public.nrs_ai_runs(workspace_id,created_at DESC);
CREATE TABLE public.nrs_ai_results(
 run_id uuid PRIMARY KEY REFERENCES public.nrs_ai_runs(id) ON DELETE RESTRICT,
 workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN ('prepared','blocked')),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object' AND octet_length(result::text)<=40000),
 output_sha256 text NOT NULL CHECK(output_sha256 ~ '^[a-f0-9]{64}$'),finished_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nrs_ai_reviews(
 run_id uuid PRIMARY KEY REFERENCES public.nrs_ai_results(run_id) ON DELETE RESTRICT,
 workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 reviewed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 decision text NOT NULL CHECK(decision IN ('accepted_internal','rejected')),reason text NOT NULL CHECK(reason IN ('calculation_checked','source_insufficient','calculation_issue','scope_issue')),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nrs_ai_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 run_id uuid NOT NULL REFERENCES public.nrs_ai_runs(id) ON DELETE RESTRICT,kind text NOT NULL CHECK(kind IN ('queued','prepared','blocked','reviewed')),
 actor uuid,details jsonb NOT NULL CHECK(jsonb_typeof(details)='object' AND octet_length(details::text)<=2000),observed_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['nrs_ai_specs','nrs_ai_runs','nrs_ai_results','nrs_ai_reviews','nrs_ai_events'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation()',t||'_immutable',t);
 END LOOP;
END $$;
GRANT SELECT ON public.nrs_ai_specs TO authenticated;
CREATE POLICY nrs_ai_catalog ON public.nrs_ai_specs FOR SELECT TO authenticated USING(true);

-- Pure numeric packets; never accept text, contacts, documents, credentials, or execution instructions.
CREATE FUNCTION nrs_bo_private.ai_validate(p_package text,p_version int,p_records jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE fields jsonb;r jsonb;k text;v numeric;seen int[]:='{}';row_id int;
BEGIN
 SELECT s.fields INTO fields FROM public.nrs_ai_specs s WHERE s.package_id=p_package AND s.package_version=p_version;
 IF NOT FOUND OR jsonb_typeof(p_records) IS DISTINCT FROM 'array' OR octet_length(p_records::text)>20000 THEN RAISE EXCEPTION 'valid model packet required';END IF;
 IF jsonb_array_length(p_records) NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'one to thirty rows required';END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_records) LOOP
  IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'numeric object required';END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(r))<>jsonb_array_length(fields)+1 THEN RAISE EXCEPTION 'exact model fields required';END IF;
  FOR k IN SELECT value FROM jsonb_array_elements_text(fields||'["row_id"]'::jsonb) LOOP
   IF jsonb_typeof(r->k) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'missing or nonnumeric field %',k;END IF;
   v:=(r->>k)::numeric;
   IF v<>trunc(v) OR v<0 OR v>1000000000 OR (k NOT LIKE '%_cents' AND v>1000000) THEN RAISE EXCEPTION 'integer within permitted range required';END IF;
   IF (k LIKE '%_bps' AND v>10000) OR (k LIKE '%_score' AND v>100) OR (k IN ('eligibility_confirmed','contact_authorized','open_quote','qualification_confirmed') AND v>1) OR (k='row_id' AND (v<1 OR v>1000000)) THEN RAISE EXCEPTION 'field outside valid bounds';END IF;
  END LOOP;
  row_id:=(r->>'row_id')::int;IF row_id=ANY(seen) THEN RAISE EXCEPTION 'duplicate row id';END IF;seen:=array_append(seen,row_id);
  IF p_package='ai_documents' AND ((r->>'fields_verified')::numeric>(r->>'fields_required')::numeric OR (r->>'exceptions')::numeric>(r->>'documents')::numeric) THEN RAISE EXCEPTION 'inconsistent document totals';END IF;
  IF p_package='ai_support' AND (greatest((r->>'overdue_tickets')::numeric,(r->>'critical_tickets')::numeric)>(r->>'open_tickets')::numeric) THEN RAISE EXCEPTION 'inconsistent ticket totals';END IF;
  IF p_package='ai_ecommerce' AND ((r->>'listing_defects')::numeric>(r->>'active_listings')::numeric OR (r->>'order_exceptions')::numeric>(r->>'open_orders')::numeric) THEN RAISE EXCEPTION 'inconsistent store totals';END IF;
  IF p_package='ai_property' AND greatest((r->>'overdue_requests')::numeric,(r->>'urgent_requests')::numeric)>(r->>'open_requests')::numeric THEN RAISE EXCEPTION 'inconsistent maintenance totals';END IF;
 END LOOP;
END $$;
CREATE FUNCTION nrs_bo_private.ai_calculate(p_package text,p_version int,p_records jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r jsonb;v jsonb;items jsonb:='[]'::jsonb;metric numeric;score numeric;action text;flag text;gap numeric;total numeric;den numeric;
BEGIN
 PERFORM nrs_bo_private.ai_validate(p_package,p_version,p_records);
 FOR r IN SELECT value FROM jsonb_array_elements(p_records) LOOP
  flag:='review';action:='Human review required';v:='{}'::jsonb;
  CASE p_package
   WHEN 'ai_opportunity' THEN
    metric:=round(((r->>'contract_value_cents')::numeric-(r->>'delivery_cost_cents')::numeric)*(r->>'win_probability_bps')::numeric/10000)-(r->>'bid_cost_cents')::numeric;
    -- Expected contribution before unmodeled risk and overhead; probability is an input assumption.
    v:=jsonb_build_object('expected_bid_contribution_cents',metric,'days_remaining',(r->>'days_remaining')::int);
    IF (r->>'eligibility_confirmed')::int<>1 OR (r->>'days_remaining')::int=0 THEN flag:='blocked';action:='Verify eligibility or deadline';ELSIF metric<=0 THEN flag:='low_priority';action:='Review bid economics';ELSE action:='Review bid/no-bid case including risk and overhead';END IF;
   WHEN 'ai_sales' THEN
    metric:=round(((r->>'contract_value_cents')::numeric-(r->>'delivery_cost_cents')::numeric)*(r->>'conversion_probability_bps')::numeric/10000)-(r->>'acquisition_cost_cents')::numeric;
    score:=round(((r->>'fit_score')::numeric*60+(r->>'signal_score')::numeric*40)/100,1);
    v:=jsonb_build_object('heuristic_fit_signal_score',score,'expected_contribution_cents',metric);
    IF metric<=0 THEN flag:='low_priority';action:='Investigate economics before contact';ELSIF score<60 THEN flag:='low_priority';action:='Verify stronger fit or signal';ELSE action:='Review candidate and lawful contact authority';END IF;
   WHEN 'ai_bi' THEN
    den:=(r->>'prior_value')::numeric;metric:=(r->>'current_value')::numeric-den;
    v:=jsonb_build_object('absolute_change',metric,'relative_change_pct',CASE WHEN den>0 THEN round(metric*100/den,2) END,'sample_count',(r->>'sample_count')::int);
    IF (r->>'minimum_sample')::numeric=0 OR (r->>'sample_count')::numeric<(r->>'minimum_sample')::numeric THEN flag:='blocked';action:='Insufficient sample; verify measurement';ELSIF den=0 THEN action:='Review absolute change; no percentage baseline';ELSE action:='Review comparable periods; no causal claim';END IF;
   WHEN 'ai_recovery' THEN
    metric:=round(((r->>'quote_value_cents')::numeric-(r->>'delivery_cost_cents')::numeric)*(r->>'recovery_probability_bps')::numeric/10000)-(r->>'followup_cost_cents')::numeric;
    v:=jsonb_build_object('expected_incremental_contribution_cents',metric);
    IF (r->>'contact_authorized')::int<>1 OR (r->>'open_quote')::int<>1 THEN flag:='blocked';action:='No follow-up; verify consent and open status';ELSIF metric<=0 THEN flag:='low_priority';action:='Review economics';ELSE action:='Prepare human-reviewed follow-up candidate; do not send';END IF;
   WHEN 'ai_documents' THEN
    den:=(r->>'fields_required')::numeric;gap:=den-(r->>'fields_verified')::numeric;
    v:=jsonb_build_object('unverified_fields',gap,'verification_pct',CASE WHEN den>0 THEN round((r->>'fields_verified')::numeric*100/den,2) END,'planned_minutes',(r->>'documents')::numeric*(r->>'minutes_per_document')::numeric,'exceptions',(r->>'exceptions')::numeric);
    IF den=0 OR gap>0 OR (r->>'exceptions')::int>0 THEN flag:='blocked';action:='Review missing fields or exceptions';ELSE action:='Review extraction sample before acceptance';END IF;
   WHEN 'ai_procurement' THEN
    metric:=((r->>'current_unit_cents')::numeric-(r->>'alternative_unit_cents')::numeric)*(r->>'monthly_units')::numeric;total:=metric-(r->>'switching_cost_cents')::numeric;
    v:=jsonb_build_object('monthly_gross_savings_cents',metric,'first_month_net_savings_cents',total,'simple_payback_months',CASE WHEN metric>0 THEN round((r->>'switching_cost_cents')::numeric/metric,2) END);
    IF (r->>'qualification_confirmed')::int<>1 THEN flag:='blocked';action:='Verify supplier qualifications and terms';ELSIF total<=0 THEN flag:='low_priority';action:='Review switching economics';ELSE action:='Review supplier choice; no purchase';END IF;
   WHEN 'ai_support' THEN
    total:=(r->>'open_tickets')::numeric*(r->>'minutes_per_ticket')::numeric;gap:=greatest(0,total-(r->>'available_minutes')::numeric);
    v:=jsonb_build_object('planned_work_minutes',total,'capacity_gap_minutes',gap,'overdue_tickets',(r->>'overdue_tickets')::int,'critical_tickets',(r->>'critical_tickets')::int);
    IF (r->>'critical_tickets')::int>0 THEN flag:='escalate';action:='Human review of critical tickets immediately';ELSIF gap>0 OR (r->>'overdue_tickets')::int>0 THEN flag:='priority';action:='Review service backlog and staffing';ELSE action:='Review routine queue';END IF;
   WHEN 'ai_billing' THEN
    metric:=(r->>'invoiced_cents')::numeric-(r->>'received_cents')::numeric-(r->>'credited_cents')::numeric;
    v:=jsonb_build_object('recorded_balance_cents',metric,'undisputed_positive_balance_cents',greatest(0,metric-(r->>'disputed_cents')::numeric),'disputed_cents',(r->>'disputed_cents')::int,'days_overdue',(r->>'days_overdue')::int);
    IF metric<0 OR (r->>'disputed_cents')::numeric>greatest(0,metric) THEN flag:='blocked';action:='Reconcile inconsistent invoice or credit records';ELSIF (r->>'disputed_cents')::int>0 THEN flag:='escalate';action:='Human dispute review; no collection';ELSE action:='Verify invoice and payment ledger; no collection';END IF;
   WHEN 'ai_ecommerce' THEN
    den:=(r->>'active_listings')::numeric;total:=((r->>'listing_defects')::numeric+(r->>'order_exceptions')::numeric)*(r->>'minutes_per_exception')::numeric;
    v:=jsonb_build_object('listing_defect_pct',CASE WHEN den>0 THEN round((r->>'listing_defects')::numeric*100/den,2) END,'order_exceptions',(r->>'order_exceptions')::int,'planned_remediation_minutes',total);
    IF (r->>'order_exceptions')::int>0 THEN flag:='priority';action:='Review order exceptions before catalog work';ELSE action:='Review listing quality; no store edits';END IF;
   WHEN 'ai_property' THEN
    total:=(r->>'open_requests')::numeric*(r->>'minutes_per_request')::numeric;gap:=greatest(0,total-(r->>'available_minutes')::numeric);
    v:=jsonb_build_object('planned_work_minutes',total,'capacity_gap_minutes',gap,'overdue_requests',(r->>'overdue_requests')::int,'urgent_requests',(r->>'urgent_requests')::int);
    IF (r->>'urgent_requests')::int>0 THEN flag:='escalate';action:='Human review of urgent or safety work immediately';ELSIF gap>0 OR (r->>'overdue_requests')::int>0 THEN flag:='priority';action:='Review scheduling capacity';ELSE action:='Review routine requests';END IF;
   ELSE RAISE EXCEPTION 'unsupported model';
  END CASE;
  items:=items||jsonb_build_array(jsonb_build_object('row_id',(r->>'row_id')::int,'status',flag,'recommendation',action,'metrics',v));
 END LOOP;
 RETURN jsonb_build_object('schema','nrs.ai-intelligence.v1','package',p_package,'version',p_version,'method','deterministic_numeric_analysis','items',items,'requires_review',true,'external_actions',0,'model_calls',0,'spend_cents',0);
END $$;
CREATE FUNCTION nrs_bo_private.ai_submit(w uuid,p_key uuid,p_kind text,p_date date,p_records jsonb,p_consent boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;ep public.nrs_ep_units%ROWTYPE;h text;old public.nrs_ai_runs%ROWTYPE;rid uuid;
BEGIN
 u:=public.nrs_require_manager(w);
 IF p_key IS NULL OR p_kind IS NULL OR p_kind NOT IN ('synthetic','operator_aggregate') OR p_date IS NULL OR p_date>current_date OR p_date<current_date-30 OR p_consent IS DISTINCT FROM true THEN RAISE EXCEPTION 'current numeric evidence and explicit consent required';END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'global execution stopped';END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w AND NOT paused FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'workspace paused or unavailable';END IF;
 PERFORM public.nrs_require_manager(w);
 SELECT * INTO ep FROM public.nrs_ep_units WHERE workspace_id=w;IF NOT FOUND THEN RAISE EXCEPTION 'provisioned AI enterprise required';END IF;
 PERFORM nrs_bo_private.ai_validate(ep.package_id,ep.package_version,p_records);
 h:=encode(sha256(convert_to(jsonb_build_object('kind',p_kind,'date',p_date,'records',p_records)::text,'UTF8')),'hex');
 SELECT * INTO old FROM public.nrs_ai_runs WHERE workspace_id=w AND request_key=p_key;
 IF FOUND THEN IF old.input_sha256<>h THEN RAISE EXCEPTION 'request key conflict';END IF;RETURN old.id;END IF;
 IF (SELECT count(*) FROM public.nrs_ai_runs WHERE workspace_id=w AND created_at>=now()-interval '24 hours')>=10 THEN RAISE EXCEPTION 'daily private run cap reached';END IF;
 INSERT INTO public.nrs_ai_runs(workspace_id,package_id,package_version,request_key,created_by,source_kind,observed_on,records,input_sha256) VALUES(w,ep.package_id,ep.package_version,p_key,u,p_kind,p_date,p_records,h) RETURNING id INTO rid;
 INSERT INTO public.nrs_ai_events(workspace_id,run_id,kind,actor,details) VALUES(w,rid,'queued',u,jsonb_build_object('input_sha256',h,'source_kind',p_kind,'external_actions',0));
 RETURN rid;
END $$;
CREATE FUNCTION nrs_bo_private.ai_review(w uuid,p_run uuid,p_decision text,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;r public.nrs_ai_runs%ROWTYPE;
BEGIN
 u:=public.nrs_require_manager(w);
 SELECT * INTO r FROM public.nrs_ai_runs WHERE id=p_run AND workspace_id=w FOR UPDATE;
 PERFORM public.nrs_require_manager(w);
 IF r.id IS NULL OR r.created_by=u OR NOT EXISTS(SELECT 1 FROM public.nrs_ai_results WHERE run_id=p_run AND state='prepared') OR p_decision IS NULL OR p_reason IS NULL OR NOT ((p_decision='accepted_internal' AND p_reason='calculation_checked') OR (p_decision='rejected' AND p_reason IN ('source_insufficient','calculation_issue','scope_issue'))) THEN RAISE EXCEPTION 'separate manager and prepared result required';END IF;
 INSERT INTO public.nrs_ai_reviews(run_id,workspace_id,reviewed_by,decision,reason) VALUES(p_run,w,u,p_decision,p_reason);
 INSERT INTO public.nrs_ai_events(workspace_id,run_id,kind,actor,details) VALUES(w,p_run,'reviewed',u,jsonb_build_object('decision',p_decision,'reason',p_reason,'commercial_release',false));
 RETURN true;
END $$;
CREATE FUNCTION nrs_bo_private.ai_snapshot(w uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();ws jsonb;detail jsonb:=NULL;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.name),'[]'::jsonb) INTO ws FROM (SELECT e.workspace_id,w.name,e.package_id,e.package_version FROM public.nrs_ep_units e JOIN public.nrs_ai_specs s ON s.package_id=e.package_id AND s.package_version=e.package_version JOIN public.nrs_workspaces w ON w.id=e.workspace_id JOIN public.nrs_memberships m ON m.workspace_id=e.workspace_id AND m.user_id=u AND m.role IN ('owner','admin') ORDER BY w.name LIMIT 100)x;
 IF w IS NOT NULL THEN
  PERFORM public.nrs_require_manager(w);
  SELECT jsonb_build_object('package',e.package_id,'version',e.package_version,'name',p.name,'fields',s.fields,'boundary',s.boundary,'workflow',p.workflow_manifest,'planned_price_cents',e.planned_price_cents,'planned_cost_cents',e.planned_cost_cents,'planned_volume',e.planned_volume,'paused',wsrow.paused,'global_enabled',(SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),'commercial_release',false,
   'prospect_records',(SELECT count(*) FROM public.nrs_bo_prospects WHERE workspace_id=e.workspace_id),
   'runs',(SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.created_at DESC),'[]'::jsonb) FROM (SELECT r.id,r.source_kind,r.observed_on,r.created_at,r.input_sha256,coalesce(o.state,'queued') state,o.result,o.output_sha256,o.finished_at,rv.decision,rv.reason,(r.created_by=u) own_run FROM public.nrs_ai_runs r LEFT JOIN public.nrs_ai_results o ON o.run_id=r.id LEFT JOIN public.nrs_ai_reviews rv ON rv.run_id=r.id WHERE r.workspace_id=e.workspace_id ORDER BY r.created_at DESC LIMIT 10)z),
   'counts',(SELECT jsonb_build_object('queued',count(*) FILTER(WHERE o.run_id IS NULL),'prepared',count(*) FILTER(WHERE o.state='prepared'),'accepted_internal',count(*) FILTER(WHERE rv.decision='accepted_internal'),'blocked',count(*) FILTER(WHERE o.state='blocked')) FROM public.nrs_ai_runs r LEFT JOIN public.nrs_ai_results o ON o.run_id=r.id LEFT JOIN public.nrs_ai_reviews rv ON rv.run_id=r.id WHERE r.workspace_id=e.workspace_id))
  INTO detail FROM public.nrs_ep_units e JOIN public.nrs_ai_specs s ON s.package_id=e.package_id AND s.package_version=e.package_version JOIN public.nrs_ep_packages p ON p.id=e.package_id AND p.version=e.package_version JOIN public.nrs_workspaces wsrow ON wsrow.id=e.workspace_id WHERE e.workspace_id=w;
  IF detail IS NULL THEN RAISE EXCEPTION 'AI enterprise required';END IF;
 END IF;
 RETURN jsonb_build_object('workspaces',ws,'detail',detail,'model_inference_enabled',false);
END $$;
CREATE FUNCTION nrs_bo_private.ai_tick() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x record;r public.nrs_ai_runs%ROWTYPE;v jsonb;st text;n int:=0;b int:=0;digest text;
BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,3) THEN RETURN jsonb_build_object('busy',true,'processed',0,'external_actions',0,'spend_cents',0);END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;IF NOT FOUND THEN RETURN jsonb_build_object('stopped',true,'processed',0,'external_actions',0,'spend_cents',0);END IF;
 FOR x IN SELECT a.id,a.workspace_id FROM public.nrs_ai_runs a JOIN public.nrs_workspaces w ON w.id=a.workspace_id WHERE NOT w.paused AND NOT EXISTS(SELECT 1 FROM public.nrs_ai_results o WHERE o.run_id=a.id) ORDER BY a.created_at,a.id LIMIT 10 LOOP
  PERFORM 1 FROM public.nrs_workspaces WHERE id=x.workspace_id AND NOT paused FOR SHARE SKIP LOCKED;IF NOT FOUND THEN CONTINUE;END IF;
  SELECT * INTO r FROM public.nrs_ai_runs WHERE id=x.id FOR UPDATE SKIP LOCKED;IF NOT FOUND THEN CONTINUE;END IF;
  IF EXISTS(SELECT 1 FROM public.nrs_ai_results WHERE run_id=r.id) THEN CONTINUE;END IF;
  IF r.observed_on<current_date-30 OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=r.workspace_id AND user_id=r.created_by AND role IN ('owner','admin')) THEN
   st:='blocked';v:=jsonb_build_object('reason','stale evidence or revoked manager','external_actions',0,'model_calls',0,'spend_cents',0);b:=b+1;
  ELSE
   st:='prepared';v:=nrs_bo_private.ai_calculate(r.package_id,r.package_version,r.records)||jsonb_build_object('source_kind',r.source_kind,'observed_on',r.observed_on,'source_independently_verified',false,'commercial_outcome_verified',false);n:=n+1;
  END IF;
  digest:=encode(sha256(convert_to(v::text,'UTF8')),'hex');
  INSERT INTO public.nrs_ai_results(run_id,workspace_id,state,result,output_sha256) VALUES(r.id,r.workspace_id,st,v,digest);
  INSERT INTO public.nrs_ai_events(workspace_id,run_id,kind,details) VALUES(r.workspace_id,r.id,st,jsonb_build_object('output_sha256',digest,'external_actions',0,'model_calls',0,'spend_cents',0));
 END LOOP;
 RETURN jsonb_build_object('processed',n,'blocked',b,'external_actions',0,'model_calls',0,'spend_cents',0,'stopped',false);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ai_validate(text,int,jsonb),nrs_bo_private.ai_calculate(text,int,jsonb),nrs_bo_private.ai_submit(uuid,uuid,text,date,jsonb,boolean),nrs_bo_private.ai_review(uuid,uuid,text,text),nrs_bo_private.ai_snapshot(uuid),nrs_bo_private.ai_tick() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.ai_submit(uuid,uuid,text,date,jsonb,boolean),nrs_bo_private.ai_review(uuid,uuid,text,text),nrs_bo_private.ai_snapshot(uuid) TO authenticated;
CREATE FUNCTION public.nrs_ai_submit(w uuid,p_key uuid,p_kind text,p_date date,p_records jsonb,p_consent boolean) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ai_submit(w,p_key,p_kind,p_date,p_records,p_consent) $$;
CREATE FUNCTION public.nrs_ai_review(w uuid,p_run uuid,p_decision text,p_reason text) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ai_review(w,p_run,p_decision,p_reason) $$;
CREATE FUNCTION public.nrs_ai_snapshot(w uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ai_snapshot(w) $$;
REVOKE ALL ON FUNCTION public.nrs_ai_submit(uuid,uuid,text,date,jsonb,boolean),public.nrs_ai_review(uuid,uuid,text,text),public.nrs_ai_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_ai_submit(uuid,uuid,text,date,jsonb,boolean),public.nrs_ai_review(uuid,uuid,text,text),public.nrs_ai_snapshot(uuid) TO authenticated;
DO $$ BEGIN IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN PERFORM cron.schedule('nrs-ai-native-intelligence','*/5 * * * *','SELECT nrs_bo_private.ai_tick();');END IF;END $$;
