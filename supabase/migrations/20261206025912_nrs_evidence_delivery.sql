-- Public evidence -> reviewable CRM intake -> existing managed operations -> outcome observation.
-- Fixed public GET sources; no credentials, messages, payment or customer-data transfers.
CREATE TABLE public.nrs_ed_fetches(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,source text NOT NULL CHECK(source IN ('guildgaragegroup','offshorelaunch')),
 requested_on date NOT NULL DEFAULT current_date,requested_at timestamptz NOT NULL DEFAULT now(),request_id bigint NOT NULL UNIQUE,
 UNIQUE(source,requested_on)
);
CREATE TABLE public.nrs_ed_briefs(
 fetch_id bigint PRIMARY KEY REFERENCES public.nrs_ed_fetches(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN ('observed','unavailable','invalid')),http_status int,source_sha256 text,
 observed_at timestamptz NOT NULL DEFAULT now(),job_count int CHECK(job_count>=0),candidates jsonb NOT NULL CHECK(jsonb_typeof(candidates)='array' AND jsonb_array_length(candidates)<=3),
 CHECK(status='observed' OR (job_count IS NULL AND candidates='[]'::jsonb)),
 CHECK(status<>'observed' OR (http_status=200 AND source_sha256 ~ '^[a-f0-9]{64}$' AND job_count IS NOT NULL))
);
CREATE TABLE public.nrs_ed_intakes(
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,fetch_id bigint NOT NULL REFERENCES public.nrs_ed_briefs(fetch_id) ON DELETE RESTRICT,
 batch_key uuid NOT NULL,payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),reviewed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,reviewed_at timestamptz NOT NULL DEFAULT now(),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),PRIMARY KEY(workspace_id,fetch_id),UNIQUE(workspace_id,batch_key)
);
CREATE TABLE public.nrs_ed_outcomes(
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,observed_on date NOT NULL DEFAULT current_date,observed_at timestamptz NOT NULL DEFAULT now(),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),PRIMARY KEY(workspace_id,observed_on)
);
CREATE TABLE public.nrs_ed_quality(
 task_id uuid PRIMARY KEY REFERENCES public.nrs_bo_tasks(id) ON DELETE RESTRICT,workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 input_sha256 text NOT NULL,output_sha256 text NOT NULL,passed boolean NOT NULL,observed_at timestamptz NOT NULL DEFAULT now(),
 CHECK(input_sha256 ~ '^[a-f0-9]{64}$' AND output_sha256 ~ '^[a-f0-9]{64}$')
);
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['nrs_ed_fetches','nrs_ed_briefs','nrs_ed_intakes','nrs_ed_outcomes','nrs_ed_quality'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation()',t||'_immutable',t);
 END LOOP;
END $$;
CREATE FUNCTION nrs_bo_private.ed_source(p_source text) RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE p_source WHEN 'guildgaragegroup' THEN '{"company":"Guild Garage Group","segment":"home_services"}'::jsonb WHEN 'offshorelaunch' THEN '{"company":"Offshore Launch","segment":"outsourcing_partner"}'::jsonb ELSE NULL END
$$;
CREATE FUNCTION nrs_bo_private.ed_parse(p_source text,p_body jsonb,p_now timestamptz) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j jsonb;title text;jid text;deadline text;candidate jsonb;items jsonb:='[]';src jsonb:=nrs_bo_private.ed_source(p_source);seen text[]:='{}';
BEGIN
 IF src IS NULL OR jsonb_typeof(p_body->'jobs') IS DISTINCT FROM 'array' OR jsonb_array_length(p_body->'jobs')>1000 THEN RAISE EXCEPTION 'unexpected public board response';END IF;
 FOR j IN SELECT value FROM jsonb_array_elements(p_body->'jobs') LOOP
  jid:=j->>'id';title:=btrim(j->>'title');deadline:=j->>'application_deadline';
  IF jid IS NULL OR jid !~ '^[1-9][0-9]{0,15}$' OR jid=ANY(seen) OR jsonb_typeof(j->'internal_job_id') IS DISTINCT FROM 'number' OR title IS NULL OR char_length(title) NOT BETWEEN 3 AND 120
   OR title !~ '^[[:alnum:] /&(),.:+_-]+$' OR title ~* '(https?[:/]|[0-9]{7,}|password|api key|access token)'
   OR title !~* '(dispatcher|dispatch coordinator|customer service|customer support|administrative assistant|office manager|operations coordinator|operations assistant|scheduling coordinator|virtual assistant)'
   OR title ~* '(technician|engineer|director|vice president|licensed|driver|nurse)' THEN CONTINUE;END IF;
  IF deadline IS NOT NULL THEN
   BEGIN IF deadline::timestamptz<p_now THEN CONTINUE;END IF;EXCEPTION WHEN others THEN CONTINUE;END;
  END IF;
  IF coalesce(j->>'absolute_url','') NOT IN ('https://boards.greenhouse.io/'||p_source||'/jobs/'||jid,'https://job-boards.greenhouse.io/'||p_source||'/jobs/'||jid) THEN CONTINUE;END IF;
  candidate:=jsonb_build_object('job_id',jid,'title',title,'source_url','https://job-boards.greenhouse.io/'||p_source||'/jobs/'||jid);
  items:=items||jsonb_build_array(candidate);seen:=array_append(seen,jid);
  EXIT WHEN jsonb_array_length(items)>=3;
 END LOOP;
 RETURN jsonb_build_object('job_count',jsonb_array_length(p_body->'jobs'),'candidates',items,'evidence_class','public_hiring_signal_not_purchase_intent');
END $$;
-- Fixed, daily public-source GET. No credentials or user-controlled URL. Never POST to external systems.
CREATE FUNCTION nrs_bo_private.ed_fetch() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE s text;n int:=0;rid bigint;
BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,4) THEN RETURN jsonb_build_object('busy',true,'requests',0);END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('stopped',true,'requests',0);END IF;
 FOREACH s IN ARRAY ARRAY['guildgaragegroup','offshorelaunch'] LOOP
  IF EXISTS(SELECT 1 FROM public.nrs_ed_fetches WHERE source=s AND requested_on=current_date) THEN CONTINUE;END IF;
  rid:=net.http_get('https://boards-api.greenhouse.io/v1/boards/'||s||'/jobs','{}'::jsonb,'{"accept":"application/json"}'::jsonb,10000);
  INSERT INTO public.nrs_ed_fetches(source,request_id) VALUES(s,rid);n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('requests',n,'commercial_actions',0,'spend_cents',0);
END $$;
CREATE FUNCTION nrs_bo_private.ed_collect() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x record;n int:=0;parsed jsonb;st text;hash text;
BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,4) THEN RETURN jsonb_build_object('busy',true,'processed',0);END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('stopped',true,'processed',0);END IF;
 FOR x IN SELECT f.id,f.source,f.requested_at,r.status_code,r.content,r.timed_out,r.error_msg,r.created
 FROM public.nrs_ed_fetches f LEFT JOIN LATERAL (SELECT a.status_code,a.content,a.timed_out,a.error_msg,a.created FROM net._http_response a WHERE a.id=f.request_id AND a.created>=f.requested_at ORDER BY a.created DESC LIMIT 1)r ON true
 WHERE NOT EXISTS(SELECT 1 FROM public.nrs_ed_briefs b WHERE b.fetch_id=f.id) AND (r.created IS NOT NULL OR f.requested_at<now()-interval '30 minutes') ORDER BY f.id LIMIT 10 LOOP
  parsed:=NULL;hash:=NULL;st:='unavailable';
  IF x.status_code=200 AND NOT coalesce(x.timed_out,false) AND x.error_msg IS NULL AND x.content IS NOT NULL THEN
   st:='invalid';
   IF octet_length(x.content)<=1048576 THEN
    BEGIN parsed:=nrs_bo_private.ed_parse(x.source,x.content::jsonb,coalesce(x.created,now()));hash:=encode(sha256(convert_to(x.content,'UTF8')),'hex');st:='observed';EXCEPTION WHEN others THEN parsed:=NULL;hash:=NULL;END;
   END IF;
  END IF;
  INSERT INTO public.nrs_ed_briefs(fetch_id,status,http_status,source_sha256,job_count,candidates) VALUES(x.id,st,x.status_code,hash,(parsed->>'job_count')::int,coalesce(parsed->'candidates','[]'::jsonb));n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('processed',n,'commercial_actions',0,'spend_cents',0);
END $$;
-- Exact reviewed source, one selected candidate per company/day, and the existing CRM import receipt.
CREATE FUNCTION nrs_bo_private.ed_intake(w uuid,p_fetch bigint,p_job text,p_batch uuid,p_estimates jsonb,p_consent boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;x record;j jsonb;src jsonb;packet jsonb;res jsonb;old public.nrs_ed_intakes%ROWTYPE;k text;v numeric;h text;
BEGIN
 u:=public.nrs_require_manager(w);
 IF p_consent IS DISTINCT FROM true OR p_batch IS NULL OR p_job IS NULL OR jsonb_typeof(p_estimates) IS DISTINCT FROM 'object' OR p_estimates-ARRAY['estimated_fee_cents','estimated_cost_cents','acquisition_cost_cents','downside_cents']<>'{}'::jsonb THEN RAISE EXCEPTION 'reviewed public evidence and explicit assumptions required';END IF;
 FOREACH k IN ARRAY ARRAY['estimated_fee_cents','estimated_cost_cents','acquisition_cost_cents','downside_cents'] LOOP
  IF jsonb_typeof(p_estimates->k) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'numeric estimates required';END IF;
  v:=(p_estimates->>k)::numeric;IF v<0 OR v<>trunc(v) OR v>(CASE WHEN k IN ('estimated_fee_cents','estimated_cost_cents') THEN 10000000 ELSE 1000000 END) THEN RAISE EXCEPTION 'estimate outside bounds';END IF;
 END LOOP;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'execution stopped';END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w AND NOT paused FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'workspace paused';END IF;
 PERFORM public.nrs_require_manager(w);
 h:=encode(sha256(convert_to(jsonb_build_object('job',p_job,'estimates',p_estimates)::text,'UTF8')),'hex');
 SELECT * INTO old FROM public.nrs_ed_intakes WHERE workspace_id=w AND fetch_id=p_fetch;
 IF FOUND THEN IF old.batch_key=p_batch AND old.payload_sha256=h THEN RETURN old.result;END IF;RAISE EXCEPTION 'source already imported to workspace';END IF;
 SELECT f.source,b.observed_at,b.candidates INTO x FROM public.nrs_ed_fetches f JOIN public.nrs_ed_briefs b ON b.fetch_id=f.id WHERE f.id=p_fetch AND b.status='observed' AND b.observed_at>=now()-interval '48 hours'
 AND NOT EXISTS(SELECT 1 FROM public.nrs_ed_fetches f2 JOIN public.nrs_ed_briefs b2 ON b2.fetch_id=f2.id WHERE f2.source=f.source AND f2.id>f.id);
 IF NOT FOUND THEN RAISE EXCEPTION 'current source evidence required';END IF;
 SELECT value INTO j FROM jsonb_array_elements(x.candidates) WHERE value->>'job_id'=p_job;
 IF NOT FOUND THEN RAISE EXCEPTION 'candidate missing';END IF;
 src:=nrs_bo_private.ed_source(x.source);
 packet:=jsonb_build_object('schema','nrs.business-research.v1','adapter_id','public.research.v1','records',jsonb_build_array(p_estimates||jsonb_build_object('company',src->>'company','segment',src->>'segment','signal_type','hiring_signal','source_url',j->>'source_url','observed_on',(x.observed_at AT TIME ZONE 'UTC')::date,'signal_summary','Public employer board lists '||(j->>'title')||'. Hiring signal only; no purchase intent or contact consent established.','possible_scope',jsonb_build_array('workload_report'))));
 res:=nrs_bo_private.import_research(w,p_batch,packet,'Manager reviewed current public board receipt '||p_fetch::text||'; pricing and conversion assumptions are not observed facts.');
 INSERT INTO public.nrs_ed_intakes(workspace_id,fetch_id,batch_key,payload_sha256,reviewed_by,result) VALUES(w,p_fetch,p_batch,h,u,res);
 RETURN res;
END $$;
-- Reproducibility check of already prepared deterministic results; never approves or releases.
CREATE FUNCTION nrs_bo_private.ed_check_task(p_kind text,p_input jsonb,p_result jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF p_kind NOT IN ('data_cleanup','workload_report','request_triage') OR p_result IS NULL THEN RETURN false;END IF;
 RETURN nrs_bo_private.prepare(p_kind,p_input)=p_result;
EXCEPTION WHEN others THEN RETURN false;END $$;
-- Harden the existing client release path, without changing existing deliveries or allowing any new held-unit action.
CREATE FUNCTION nrs_bo_private.ed_release_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t public.nrs_bo_tasks%ROWTYPE;j public.nrs_bo_frontier_jobs%ROWTYPE;p public.nrs_bo_periods%ROWTYPE;c public.nrs_bo_contracts%ROWTYPE;
BEGIN
 SELECT * INTO t FROM public.nrs_bo_tasks WHERE id=NEW.task_id AND workspace_id=NEW.workspace_id AND contract_id=NEW.contract_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'matching scoped task required';END IF;
 SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=t.contract_id AND workspace_id=t.workspace_id;
 IF NOT FOUND OR c.state<>'active' OR c.authorized_until<=now() OR NOT t.kind=ANY(c.scope) OR NOT nrs_bo_private.client_current(c.id,NEW.recipient_user_id) OR NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false) OR EXISTS(SELECT 1 FROM public.nrs_workspaces WHERE id=t.workspace_id AND paused) THEN RAISE EXCEPTION 'current customer authority and execution required';END IF;
 IF NEW.evidence_mode='deterministic_internal' THEN
  IF t.state<>'accepted' OR t.reviewed_by IS NULL OR t.reviewed_by=t.created_by OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=t.workspace_id AND user_id=t.reviewed_by AND role IN ('owner','admin')) OR NEW.result IS DISTINCT FROM t.result
   OR NOT nrs_bo_private.ed_check_task(t.kind,t.input,t.result) THEN RAISE EXCEPTION 'separate human review and reproducible result required';END IF;
 ELSIF NEW.evidence_mode='frontier_reviewed' THEN
  SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=NEW.frontier_job_id AND task_id=t.id AND workspace_id=t.workspace_id;
  IF NOT FOUND OR j.state<>'accepted' OR j.reviewed_by IS NULL OR j.reviewed_by IN (t.created_by,j.created_by) OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=t.workspace_id AND user_id=j.reviewed_by AND role IN ('owner','admin')) OR NEW.result IS DISTINCT FROM jsonb_build_object('draft',j.result->>'draft','status','reviewed draft; no external action') THEN RAISE EXCEPTION 'separate reviewed frontier draft required';END IF;
  SELECT * INTO p FROM public.nrs_bo_periods WHERE id=j.period_id AND workspace_id=t.workspace_id AND contract_id=c.id;
  IF NOT FOUND OR p.frozen OR NOT p.verified_live OR p.funding_state<>'funded' OR p.disputed OR p.refund_cents<>0 OR p.observed_at IS NULL OR p.observed_at<now()-interval '5 minutes' OR current_date<p.starts_on OR current_date>=p.ends_on THEN RAISE EXCEPTION 'fresh live funded evidence required';END IF;
 ELSE RAISE EXCEPTION 'unsupported evidence class';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ed_release_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nrs_ed_delivery_guard BEFORE INSERT ON public.nrs_bo_deliveries FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ed_release_guard();
CREATE FUNCTION nrs_bo_private.ed_measure(w uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('prospects',(SELECT count(*) FROM public.nrs_bo_prospects WHERE workspace_id=w),'contracted_prospects',(SELECT count(*) FROM public.nrs_bo_prospects WHERE workspace_id=w AND stage='contracted'),
 'closed_lost',(SELECT count(*) FROM public.nrs_bo_prospects WHERE workspace_id=w AND stage='closed_lost'),
 'funded_prospects',(SELECT count(*) FROM public.nrs_bo_prospects p WHERE p.workspace_id=w AND p.stage='contracted' AND EXISTS(SELECT 1 FROM public.nrs_bo_periods f WHERE f.workspace_id=w AND f.contract_id=p.linked_contract AND f.verified_live AND f.funding_state='funded' AND NOT f.frozen AND NOT f.disputed AND f.refund_cents=0)),
 'reviewed_imports',(SELECT count(*) FROM public.nrs_ed_intakes WHERE workspace_id=w),
 'qa_passed',(SELECT count(*) FROM public.nrs_ed_quality q JOIN public.nrs_bo_tasks t ON t.id=q.task_id WHERE q.workspace_id=w AND q.passed AND q.input_sha256=encode(sha256(convert_to(t.input::text,'UTF8')),'hex') AND q.output_sha256=encode(sha256(convert_to(t.result::text,'UTF8')),'hex')),
 'qa_failed',(SELECT count(*) FROM public.nrs_ed_quality WHERE workspace_id=w AND NOT passed),
 'deliveries',(SELECT count(*) FROM public.nrs_bo_deliveries WHERE workspace_id=w),
 'accepted_feedback',(SELECT count(*) FROM public.nrs_bo_feedback WHERE workspace_id=w AND outcome='accepted'),
 'rework_feedback',(SELECT count(*) FROM public.nrs_bo_feedback WHERE workspace_id=w AND outcome='rework'),
 'current_processor_funded_net_cents',(SELECT coalesce(sum(net_cents),0) FROM public.nrs_bo_periods WHERE workspace_id=w AND verified_live AND funding_state='funded' AND NOT frozen AND NOT disputed AND refund_cents=0 AND observed_at>=now()-interval '24 hours' AND starts_on<=current_date AND ends_on>current_date),
 'observed_model_cost_cents',(SELECT coalesce(sum(charged_cents),0) FROM public.nrs_bo_frontier_jobs WHERE workspace_id=w),
 'frontier_route',nrs_bo_private.ce_measure(w)->'remote','commercial_profit_verified',false,'observed_at',now())
$$;
CREATE FUNCTION nrs_bo_private.ed_tick() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x record;n int:=0;m int:=0;ok boolean;
BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,5) THEN RETURN jsonb_build_object('busy',true,'checked',0);END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;IF NOT FOUND THEN RETURN jsonb_build_object('stopped',true,'checked',0);END IF;
 FOR x IN SELECT t.id,t.workspace_id,t.kind,t.input,t.result FROM public.nrs_bo_tasks t JOIN public.nrs_workspaces w ON w.id=t.workspace_id WHERE NOT w.paused AND t.state IN ('review','accepted') AND t.evidence_mode='deterministic_internal' AND t.result IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.nrs_ed_quality q WHERE q.task_id=t.id) ORDER BY t.created_at,t.id LIMIT 20 LOOP
  ok:=nrs_bo_private.ed_check_task(x.kind,x.input,x.result);
  INSERT INTO public.nrs_ed_quality(task_id,workspace_id,input_sha256,output_sha256,passed) VALUES(x.id,x.workspace_id,encode(sha256(convert_to(x.input::text,'UTF8')),'hex'),encode(sha256(convert_to(x.result::text,'UTF8')),'hex'),ok) ON CONFLICT DO NOTHING;IF FOUND THEN n:=n+1;END IF;
 END LOOP;
 FOR x IN SELECT w.id FROM public.nrs_workspaces w WHERE NOT w.paused AND (EXISTS(SELECT 1 FROM public.nrs_ep_units e WHERE e.workspace_id=w.id) OR EXISTS(SELECT 1 FROM public.nrs_bo_contracts c WHERE c.workspace_id=w.id) OR EXISTS(SELECT 1 FROM public.nrs_bo_prospects p WHERE p.workspace_id=w.id)) AND NOT EXISTS(SELECT 1 FROM public.nrs_ed_outcomes o WHERE o.workspace_id=w.id AND o.observed_on=current_date) ORDER BY w.id LIMIT 20 LOOP
  INSERT INTO public.nrs_ed_outcomes(workspace_id,snapshot) VALUES(x.id,nrs_bo_private.ed_measure(x.id)) ON CONFLICT DO NOTHING;IF FOUND THEN m:=m+1;END IF;
 END LOOP;
 RETURN jsonb_build_object('checked',n,'outcomes',m,'external_actions',0,'spend_cents',0);
END $$;
CREATE FUNCTION nrs_bo_private.ed_snapshot(w uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();ws jsonb;briefs jsonb;detail jsonb:=NULL;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO ws FROM (SELECT w.id,w.name FROM public.nrs_workspaces w JOIN public.nrs_memberships m ON m.workspace_id=w.id WHERE m.user_id=u AND m.role IN ('owner','admin') ORDER BY w.name LIMIT 100)x;
 IF jsonb_array_length(ws)=0 AND NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'manager or platform reviewer required';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.observed_at DESC),'[]') INTO briefs FROM (SELECT f.id AS fetch_id,f.source,nrs_bo_private.ed_source(f.source)->>'company' company,b.observed_at,b.status,b.http_status,b.job_count,b.candidates,b.source_sha256 FROM public.nrs_ed_fetches f JOIN public.nrs_ed_briefs b ON b.fetch_id=f.id WHERE NOT EXISTS(SELECT 1 FROM public.nrs_ed_fetches f2 JOIN public.nrs_ed_briefs b2 ON b2.fetch_id=f2.id WHERE f2.source=f.source AND f2.id>f.id) ORDER BY f.id DESC LIMIT 2)x;
 IF w IS NOT NULL THEN
  PERFORM public.nrs_require_manager(w);
  SELECT jsonb_build_object('measurement',nrs_bo_private.ed_measure(w),'intakes',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (SELECT fetch_id,reviewed_at,result FROM public.nrs_ed_intakes WHERE workspace_id=w ORDER BY reviewed_at DESC LIMIT 20)x),
  'history',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (SELECT observed_on,snapshot FROM public.nrs_ed_outcomes WHERE workspace_id=w ORDER BY observed_on DESC LIMIT 30)x),
  'quality',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (SELECT task_id,passed,input_sha256,output_sha256,observed_at FROM public.nrs_ed_quality WHERE workspace_id=w ORDER BY observed_at DESC LIMIT 20)x)) INTO detail;
 END IF;
 RETURN jsonb_build_object('workspaces',ws,'briefs',briefs,'detail',detail,'external_outreach_enabled',false);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ed_source(text),nrs_bo_private.ed_parse(text,jsonb,timestamptz),nrs_bo_private.ed_fetch(),nrs_bo_private.ed_collect(),nrs_bo_private.ed_intake(uuid,bigint,text,uuid,jsonb,boolean),nrs_bo_private.ed_check_task(text,jsonb,jsonb),nrs_bo_private.ed_measure(uuid),nrs_bo_private.ed_tick(),nrs_bo_private.ed_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.ed_intake(uuid,bigint,text,uuid,jsonb,boolean),nrs_bo_private.ed_snapshot(uuid) TO authenticated;
CREATE FUNCTION public.nrs_ed_intake(w uuid,p_fetch bigint,p_job text,p_batch uuid,p_estimates jsonb,p_consent boolean) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ed_intake(w,p_fetch,p_job,p_batch,p_estimates,p_consent) $$;
CREATE FUNCTION public.nrs_ed_snapshot(w uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ed_snapshot(w) $$;
REVOKE ALL ON FUNCTION public.nrs_ed_intake(uuid,bigint,text,uuid,jsonb,boolean),public.nrs_ed_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_ed_intake(uuid,bigint,text,uuid,jsonb,boolean),public.nrs_ed_snapshot(uuid) TO authenticated;
DO $$ BEGIN IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
 PERFORM cron.schedule('nrs-evidence-fetch','13 13 * * *','SELECT nrs_bo_private.ed_fetch();');
 PERFORM cron.schedule('nrs-evidence-collect','*/5 * * * *','SELECT nrs_bo_private.ed_collect();');
 PERFORM cron.schedule('nrs-evidence-outcomes','*/15 * * * *','SELECT nrs_bo_private.ed_tick();');
END IF;END $$;
