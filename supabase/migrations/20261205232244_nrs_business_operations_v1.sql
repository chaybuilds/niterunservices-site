-- AI-first managed operations: scoped, time-limited pilot contracts and bounded internal automation.
-- No external model calls, email, client-system access, automatic charges or delivery.
CREATE SCHEMA IF NOT EXISTS nrs_bo_private;
REVOKE ALL ON SCHEMA nrs_bo_private FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA nrs_bo_private TO authenticated;

CREATE TABLE public.nrs_bo_contracts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 client_label text NOT NULL CHECK(char_length(client_label) BETWEEN 2 AND 100),
 scope text[] NOT NULL CHECK(cardinality(scope) BETWEEN 1 AND 4 AND scope <@ ARRAY['data_cleanup','workload_report','request_triage','response_draft']::text[]),
 monthly_fee_cents int NOT NULL CHECK(monthly_fee_cents BETWEEN 0 AND 10000000),
 planned_monthly_cost_cents int NOT NULL CHECK(planned_monthly_cost_cents BETWEEN 0 AND 10000000),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','active','paused','ended')),
 authorization_ref text NOT NULL DEFAULT '' CHECK(char_length(authorization_ref)<=240),
 authorized_until timestamptz,authorized_by uuid,
 daily_task_cap int NOT NULL CHECK(daily_task_cap BETWEEN 1 AND 20),
 created_by uuid NOT NULL DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,workspace_id)
);
CREATE TABLE public.nrs_bo_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,contract_id uuid NOT NULL,
 request_key uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('data_cleanup','workload_report','request_triage','response_draft')),
 title text NOT NULL CHECK(char_length(title) BETWEEN 3 AND 120),
 input jsonb NOT NULL CHECK(jsonb_typeof(input)='object' AND octet_length(input::text)<=16000),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','review','escalated','accepted','rejected','cancelled')),
 result jsonb CHECK(result IS NULL OR (jsonb_typeof(result)='object' AND octet_length(result::text)<=20000)),
 evidence_mode text CHECK(evidence_mode IN ('deterministic_internal','model_not_qualified','scope_or_authority_blocked')),
 review_note text NOT NULL DEFAULT '' CHECK(char_length(review_note)<=500),
 reviewed_by uuid,reviewed_at timestamptz,prepared_at timestamptz,
 created_by uuid NOT NULL DEFAULT auth.uid(),created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(contract_id,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT,
 UNIQUE(workspace_id,request_key)
);
CREATE INDEX nrs_bo_tasks_queue ON public.nrs_bo_tasks(state,created_at);
CREATE INDEX nrs_bo_tasks_contract_time ON public.nrs_bo_tasks(contract_id,created_at);
CREATE INDEX nrs_bo_contracts_workspace ON public.nrs_bo_contracts(workspace_id);
CREATE TABLE public.nrs_bo_receipts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL,contract_id uuid NOT NULL,task_id uuid,
 action text NOT NULL CHECK(action IN ('contract.created','contract.authorized','contract.paused','contract.ended','task.queued','task.prepared','task.escalated','task.accepted','task.rejected','task.cancelled')),
 evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=4000),
 actor uuid,observed_at timestamptz NOT NULL DEFAULT now(),external_actions integer NOT NULL DEFAULT 0 CHECK(external_actions=0),model_calls integer NOT NULL DEFAULT 0 CHECK(model_calls=0),spend_cents integer NOT NULL DEFAULT 0 CHECK(spend_cents=0),
 FOREIGN KEY(contract_id,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT
);
CREATE INDEX nrs_bo_receipts_workspace ON public.nrs_bo_receipts(workspace_id,observed_at DESC);
CREATE TRIGGER nrs_bo_receipts_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_receipts FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
ALTER TABLE public.nrs_bo_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_bo_contracts,public.nrs_bo_tasks,public.nrs_bo_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nrs_bo_contracts,public.nrs_bo_tasks,public.nrs_bo_receipts TO authenticated;
CREATE POLICY nrs_bo_contract_read ON public.nrs_bo_contracts FOR SELECT TO authenticated USING (coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_task_read ON public.nrs_bo_tasks FOR SELECT TO authenticated USING (coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_receipt_read ON public.nrs_bo_receipts FOR SELECT TO authenticated USING (coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));

-- Structured input is deliberately bounded. No instructions here authorize external actions.
CREATE FUNCTION nrs_bo_private.validate_input(p_kind text,p jsonb) RETURNS void LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v jsonb;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text)>16000 THEN RAISE EXCEPTION 'invalid input'; END IF;
 IF p_kind='data_cleanup' THEN
  IF p - 'items' <> '{}'::jsonb OR jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'provide 1-100 non-sensitive labels'; END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(p->'items') LOOP
   IF jsonb_typeof(v)<>'string' OR char_length(v#>>'{}')>200 THEN RAISE EXCEPTION 'labels must be strings up to 200 characters'; END IF;
  END LOOP;
 ELSIF p_kind='workload_report' THEN
  IF p - 'items' <> '{}'::jsonb OR jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'provide 1-50 workload categories'; END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(p->'items') LOOP
   IF jsonb_typeof(v)<>'object' OR v - ARRAY['label','open','completed','blocked'] <> '{}'::jsonb OR jsonb_typeof(v->'label') IS DISTINCT FROM 'string' OR char_length(btrim(v->>'label')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid workload label'; END IF;
   IF NOT (coalesce(v->>'open','') ~ '^[0-9]{1,5}$' AND coalesce(v->>'completed','') ~ '^[0-9]{1,5}$' AND coalesce(v->>'blocked','') ~ '^[0-9]{1,5}$') THEN RAISE EXCEPTION 'invalid workload counts'; END IF;
  END LOOP;
 ELSIF p_kind='request_triage' THEN
  IF p - ARRAY['topic','urgency','description'] <> '{}'::jsonb OR coalesce(p->>'topic','') NOT IN ('scheduling','status','administrative','complaint','billing','security','other') OR coalesce(p->>'urgency','') NOT IN ('normal','urgent') OR jsonb_typeof(p->'description') IS DISTINCT FROM 'string' OR char_length(btrim(p->>'description')) NOT BETWEEN 5 AND 1200 THEN RAISE EXCEPTION 'invalid triage input'; END IF;
 ELSIF p_kind='response_draft' THEN
  IF p - 'brief' <> '{}'::jsonb OR jsonb_typeof(p->'brief') IS DISTINCT FROM 'string' OR char_length(btrim(p->>'brief')) NOT BETWEEN 10 AND 1200 THEN RAISE EXCEPTION 'invalid draft brief'; END IF;
 ELSE RAISE EXCEPTION 'unsupported task'; END IF;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.validate_input(text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION nrs_bo_private.command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid; c public.nrs_bo_contracts%ROWTYPE; t public.nrs_bo_tasks%ROWTYPE; v_id uuid; v_scope text[]; v_kind text; v_key uuid; v_note text; v_status text; v_enabled boolean;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>22000 THEN RAISE EXCEPTION 'invalid payload'; END IF;
 -- A single workspace lock orders submissions and revocations consistently with the scheduler.
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workspace missing'; END IF;
 -- Recheck authority after acquiring the workspace lock.
 PERFORM public.nrs_require_manager(p_workspace);
 IF p_action='create_contract' THEN
  IF jsonb_typeof(p_payload->'scope') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'scope required'; END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_scope FROM jsonb_array_elements_text(p_payload->'scope') AS z(x);
  INSERT INTO public.nrs_bo_contracts(workspace_id,client_label,scope,monthly_fee_cents,planned_monthly_cost_cents,daily_task_cap,created_by)
   VALUES(p_workspace,btrim(p_payload->>'client_label'),v_scope,(p_payload->>'monthly_fee_cents')::int,(p_payload->>'planned_monthly_cost_cents')::int,(p_payload->>'daily_task_cap')::int,u) RETURNING id INTO v_id;
  INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,action,actor) VALUES(p_workspace,v_id,'contract.created',u); RETURN v_id;
 ELSIF p_action IN ('authorize_contract','pause_contract','end_contract','submit_task') THEN
  SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=(p_payload->>'contract_id')::uuid AND workspace_id=p_workspace FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract not found in workspace' USING ERRCODE='42501'; END IF;
  IF p_action='authorize_contract' THEN
   v_note:=btrim(coalesce(p_payload->>'authorization_ref',''));
   IF c.state='ended' OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR char_length(v_note) NOT BETWEEN 8 AND 240 OR (p_payload->>'days')::int NOT BETWEEN 1 AND 30 OR p_payload->>'days' IS NULL THEN RAISE EXCEPTION 'documented authorization and bounded duration required'; END IF;
   UPDATE public.nrs_bo_contracts SET state='active',authorization_ref=v_note,authorized_by=u,authorized_until=now()+make_interval(days=>(p_payload->>'days')::int) WHERE id=c.id;
   INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,action,actor,evidence) VALUES(p_workspace,c.id,'contract.authorized',u,jsonb_build_object('days',(p_payload->>'days')::int,'scope',c.scope,'internal_only',true)); RETURN c.id;
  ELSIF p_action IN ('pause_contract','end_contract') THEN
   IF c.state='ended' THEN RAISE EXCEPTION 'contract ended'; END IF;
   UPDATE public.nrs_bo_contracts SET state=CASE WHEN p_action='pause_contract' THEN 'paused' ELSE 'ended' END,authorized_until=NULL WHERE id=c.id;
   INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,action,actor) VALUES(p_workspace,c.id,CASE WHEN p_action='pause_contract' THEN 'contract.paused' ELSE 'contract.ended' END,u);
   RETURN c.id;
  ELSE
   v_kind:=p_payload->>'kind';v_key:=(p_payload->>'request_key')::uuid;
   IF c.state<>'active' OR c.authorized_until IS NULL OR c.authorized_until<=now() OR NOT coalesce(v_kind=ANY(c.scope),false) OR c.authorized_by IS NULL OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=p_workspace AND user_id=c.authorized_by AND role IN ('owner','admin')) THEN RAISE EXCEPTION 'active scoped authority required' USING ERRCODE='42501'; END IF;
   SELECT global_execution_enabled INTO v_enabled FROM public.nrs_controls WHERE id=1;
   IF NOT coalesce(v_enabled,false) OR EXISTS(SELECT 1 FROM public.nrs_workspaces WHERE id=p_workspace AND paused) THEN RAISE EXCEPTION 'execution paused'; END IF;
   PERFORM nrs_bo_private.validate_input(v_kind,p_payload->'input');
   SELECT * INTO t FROM public.nrs_bo_tasks WHERE workspace_id=p_workspace AND request_key=v_key;
   IF FOUND THEN
    IF t.contract_id=c.id AND t.kind=v_kind AND t.title=btrim(p_payload->>'title') AND t.input=p_payload->'input' THEN RETURN t.id; END IF;
    RAISE EXCEPTION 'request key conflict';
   END IF;
   IF (SELECT count(*) FROM public.nrs_bo_tasks WHERE contract_id=c.id AND created_at>=now()-interval '24 hours')>=c.daily_task_cap THEN RAISE EXCEPTION 'daily contract task limit reached' USING ERRCODE='54000'; END IF;
   INSERT INTO public.nrs_bo_tasks(workspace_id,contract_id,request_key,kind,title,input,created_by) VALUES(p_workspace,c.id,v_key,v_kind,btrim(p_payload->>'title'),p_payload->'input',u) RETURNING id INTO v_id;
   INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,task_id,action,actor,evidence) VALUES(p_workspace,c.id,v_id,'task.queued',u,jsonb_build_object('kind',v_kind));RETURN v_id;
  END IF;
 ELSIF p_action IN ('accept_task','reject_task','cancel_task') THEN
  SELECT * INTO t FROM public.nrs_bo_tasks WHERE id=(p_payload->>'task_id')::uuid AND workspace_id=p_workspace FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found in workspace' USING ERRCODE='42501'; END IF;
  v_note:=btrim(coalesce(p_payload->>'note',''));
  IF char_length(v_note) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'review reason required'; END IF;
  IF p_action='accept_task' THEN
   SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=t.contract_id AND workspace_id=p_workspace;
   IF t.state<>'review' OR t.evidence_mode<>'deterministic_internal' OR c.state<>'active' OR c.authorized_until IS NULL OR c.authorized_until<=now() OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=p_workspace AND user_id=c.authorized_by AND role IN ('owner','admin')) THEN RAISE EXCEPTION 'reviewable prepared work and current authority required'; END IF;
   v_status:='accepted';
  ELSIF p_action='reject_task' AND t.state IN ('review','escalated') THEN v_status:='rejected';
  ELSIF p_action='cancel_task' AND t.state='queued' THEN v_status:='cancelled';
  ELSE RAISE EXCEPTION 'invalid task transition'; END IF;
  UPDATE public.nrs_bo_tasks SET state=v_status,review_note=v_note,reviewed_by=u,reviewed_at=now() WHERE id=t.id;
  INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,task_id,action,actor) VALUES(p_workspace,t.contract_id,t.id,'task.'||v_status,u); RETURN t.id;
 ELSE RAISE EXCEPTION 'unsupported operation'; END IF;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION nrs_bo_private.command(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.nrs_bo_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT nrs_bo_private.command(p_workspace,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.nrs_bo_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_bo_command(uuid,text,jsonb) TO authenticated;

-- Real bounded work preparation from customer-supplied structured input. No model claim.
CREATE FUNCTION nrs_bo_private.prepare(p_kind text,p jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r jsonb; n int; u int; o bigint; c bigint; b bigint;
BEGIN
 PERFORM nrs_bo_private.validate_input(p_kind,p);
 IF p_kind='data_cleanup' THEN
  n:=jsonb_array_length(p->'items');
  WITH normalized AS (SELECT btrim(regexp_replace(value,'[[:space:]]+',' ','g')) label FROM jsonb_array_elements_text(p->'items')),
   dedup AS (SELECT min(label) label FROM normalized WHERE label<>'' GROUP BY lower(label))
  SELECT coalesce(jsonb_agg(label ORDER BY lower(label),label),'[]'::jsonb),count(*) INTO r,u FROM dedup;
  RETURN jsonb_build_object('items',r,'input_count',n,'output_count',u,'removed_blank_or_duplicate',n-u,'source','submitted labels','quality','Human must confirm duplicate interpretation before use');
 ELSIF p_kind='workload_report' THEN
  SELECT sum((x->>'open')::bigint),sum((x->>'completed')::bigint),sum((x->>'blocked')::bigint) INTO o,c,b FROM jsonb_array_elements(p->'items') a(x);
  RETURN jsonb_build_object('open',o,'completed',c,'blocked',b,'categories',p->'items','source','submitted counts; not independently verified','quality','Check the source counts and ensure categories do not overlap');
 ELSIF p_kind='request_triage' THEN
  RETURN jsonb_build_object('topic',p->>'topic','urgency',p->>'urgency','queue',CASE WHEN p->>'topic' IN ('billing','security','complaint') OR p->>'urgency'='urgent' THEN 'human_priority' ELSE 'routine_review' END,'next_step','Review the submitted description and confirm the appropriate response with the client','source','operator-selected fields','quality','No independent classification of free text, no response sent');
 ELSE RETURN jsonb_build_object('reason','No production-qualified model or authorized customer inference','next_step','Human drafting or synthetic model qualification required'); END IF;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.prepare(text,jsonb) FROM PUBLIC,anon,authenticated;

-- Atomic queue processing; no network; no side effects beyond the task and its receipt.
CREATE FUNCTION nrs_bo_private.tick() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE w record; t public.nrs_bo_tasks%ROWTYPE; c public.nrs_bo_contracts%ROWTYPE; r jsonb; mode text; dest text; processed int:=0; escalated int:=0; enabled boolean;
BEGIN
 SELECT global_execution_enabled INTO enabled FROM public.nrs_controls WHERE id=1 FOR SHARE;
 IF NOT coalesce(enabled,false) THEN RETURN jsonb_build_object('processed',0,'escalated',0,'stopped',true,'external_actions',0,'model_calls',0,'spend_cents',0); END IF;
 FOR w IN SELECT ws.id FROM public.nrs_workspaces ws WHERE NOT ws.paused AND EXISTS(SELECT 1 FROM public.nrs_bo_tasks q WHERE q.workspace_id=ws.id AND q.state='queued') ORDER BY ws.id LIMIT 8 FOR UPDATE SKIP LOCKED LOOP
  FOR t IN SELECT * FROM public.nrs_bo_tasks q WHERE q.workspace_id=w.id AND q.state='queued' ORDER BY q.created_at,q.id LIMIT (8-processed) FOR UPDATE SKIP LOCKED LOOP
   SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=t.contract_id AND workspace_id=w.id;
   IF NOT FOUND OR c.state<>'active' OR c.authorized_until IS NULL OR c.authorized_until<=now() OR NOT t.kind=ANY(c.scope) OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=w.id AND user_id=c.authorized_by AND role IN ('owner','admin')) THEN
    mode:='scope_or_authority_blocked';dest:='escalated';r:=jsonb_build_object('reason','Contract scope or authorization is no longer active');
   ELSIF t.kind='response_draft' THEN mode:='model_not_qualified';dest:='escalated';r:=nrs_bo_private.prepare(t.kind,t.input);
   ELSE
    mode:='deterministic_internal';r:=nrs_bo_private.prepare(t.kind,t.input);
    dest:=CASE WHEN t.kind='request_triage' AND r->>'queue'='human_priority' THEN 'escalated' ELSE 'review' END;
   END IF;
   UPDATE public.nrs_bo_tasks SET state=dest,evidence_mode=mode,result=r,prepared_at=now() WHERE id=t.id;
   INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,task_id,action,evidence) VALUES(w.id,t.contract_id,t.id,CASE WHEN dest='review' THEN 'task.prepared' ELSE 'task.escalated' END,jsonb_build_object('mode',mode,'kind',t.kind));
   processed:=processed+1;IF dest='escalated' THEN escalated:=escalated+1; END IF;
   EXIT WHEN processed>=8;
  END LOOP;
  EXIT WHEN processed>=8;
 END LOOP;
 RETURN jsonb_build_object('processed',processed,'escalated',escalated,'stopped',false,'external_actions',0,'model_calls',0,'spend_cents',0);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.tick() FROM PUBLIC,anon,authenticated;
