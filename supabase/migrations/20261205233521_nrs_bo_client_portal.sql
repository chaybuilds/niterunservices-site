-- Explicit customer access, separate from operator workspace membership.
CREATE TABLE public.nrs_bo_client_grants(
 contract_id uuid NOT NULL,workspace_id uuid NOT NULL,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 granted_by uuid NOT NULL,consent_ref text NOT NULL CHECK(char_length(consent_ref) BETWEEN 8 AND 240),
 access_until timestamptz NOT NULL,revoked_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(contract_id,user_id),FOREIGN KEY(contract_id,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT
);
CREATE TABLE public.nrs_bo_deliveries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,contract_id uuid NOT NULL,
 task_id uuid NOT NULL REFERENCES public.nrs_bo_tasks(id) ON DELETE RESTRICT,
 frontier_job_id uuid REFERENCES public.nrs_bo_frontier_jobs(id) ON DELETE RESTRICT,recipient_user_id uuid NOT NULL,
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object' AND octet_length(result::text)<=20000),
 evidence_mode text NOT NULL CHECK(evidence_mode IN ('deterministic_internal','frontier_reviewed')),
 released_by uuid NOT NULL,released_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(contract_id,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT,
 FOREIGN KEY(contract_id,recipient_user_id) REFERENCES public.nrs_bo_client_grants(contract_id,user_id) ON DELETE RESTRICT,
 UNIQUE(task_id,recipient_user_id)
);
CREATE TABLE public.nrs_bo_feedback(
 delivery_id uuid PRIMARY KEY REFERENCES public.nrs_bo_deliveries(id) ON DELETE RESTRICT,workspace_id uuid NOT NULL,
 user_id uuid NOT NULL,rating int NOT NULL CHECK(rating BETWEEN 1 AND 5),outcome text NOT NULL CHECK(outcome IN ('accepted','rework_requested')),
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=500),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nrs_bo_portal_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL,contract_id uuid NOT NULL,
 actor uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('client.granted','client.revoked','client.submitted','delivery.released','delivery.feedback')),
 reference_id text NOT NULL,observed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(contract_id,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT
);
CREATE INDEX nrs_bo_client_grants_user ON public.nrs_bo_client_grants(user_id,access_until);
CREATE INDEX nrs_bo_deliveries_recipient ON public.nrs_bo_deliveries(recipient_user_id,released_at DESC);
CREATE INDEX nrs_bo_portal_events_ws ON public.nrs_bo_portal_events(workspace_id,observed_at DESC);
CREATE TRIGGER nrs_bo_deliveries_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_deliveries FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE TRIGGER nrs_bo_feedback_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_feedback FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE TRIGGER nrs_bo_portal_events_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_portal_events FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
ALTER TABLE public.nrs_bo_client_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_portal_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_bo_client_grants,public.nrs_bo_deliveries,public.nrs_bo_feedback,public.nrs_bo_portal_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nrs_bo_client_grants,public.nrs_bo_deliveries,public.nrs_bo_feedback,public.nrs_bo_portal_events TO authenticated;
CREATE POLICY nrs_bo_client_manager_read ON public.nrs_bo_client_grants FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_delivery_manager_read ON public.nrs_bo_deliveries FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_feedback_manager_read ON public.nrs_bo_feedback FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_portal_event_read ON public.nrs_bo_portal_events FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));

CREATE FUNCTION nrs_bo_private.client_current(p_contract uuid,p_user uuid) RETURNS bool LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.nrs_bo_client_grants g JOIN public.nrs_bo_contracts c ON c.id=g.contract_id AND c.workspace_id=g.workspace_id
 JOIN auth.users au ON au.id=g.user_id
 WHERE g.contract_id=p_contract AND g.user_id=p_user AND au.email_confirmed_at IS NOT NULL AND g.revoked_at IS NULL AND g.access_until>now()
 AND nrs_bo_private.contract_current(c) AND EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=g.workspace_id AND m.user_id=g.granted_by AND m.role IN ('owner','admin')))
$$;
REVOKE ALL ON FUNCTION nrs_bo_private.client_current(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION nrs_bo_private.portal_manage(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;c public.nrs_bo_contracts%ROWTYPE;t public.nrs_bo_tasks%ROWTYPE;j public.nrs_bo_frontier_jobs%ROWTYPE;p public.nrs_bo_periods%ROWTYPE;
 v_user uuid;v_id uuid;v_until timestamptz;v_note text;v_result jsonb;v_mode text;v_job uuid;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>3000 THEN RAISE EXCEPTION 'invalid payload'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
 PERFORM public.nrs_require_manager(p_workspace);
 IF p_action IN ('grant_client','revoke_client') THEN
  SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=(p_payload->>'contract_id')::uuid AND workspace_id=p_workspace;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract unavailable'; END IF;
  v_user:=(p_payload->>'user_id')::uuid;
  IF p_action='revoke_client' THEN
   UPDATE public.nrs_bo_client_grants SET revoked_at=now() WHERE contract_id=c.id AND user_id=v_user AND revoked_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'active grant not found'; END IF;
   INSERT INTO public.nrs_bo_portal_events(workspace_id,contract_id,actor,kind,reference_id) VALUES(p_workspace,c.id,u,'client.revoked',v_user::text);RETURN v_user;
  END IF;
  v_note:=btrim(coalesce(p_payload->>'consent_ref',''));
  IF NOT nrs_bo_private.contract_current(c) OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR char_length(v_note) NOT BETWEEN 8 AND 240 OR p_payload->>'days' IS NULL OR (p_payload->>'days')::int NOT BETWEEN 1 AND 30 OR v_user=u OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=v_user AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'verified separate customer and documented grant required'; END IF;
  v_until:=least(c.authorized_until,now()+make_interval(days=>(p_payload->>'days')::int));
  INSERT INTO public.nrs_bo_client_grants(contract_id,workspace_id,user_id,granted_by,consent_ref,access_until)
   VALUES(c.id,p_workspace,v_user,u,v_note,v_until)
  ON CONFLICT(contract_id,user_id) DO UPDATE SET granted_by=EXCLUDED.granted_by,consent_ref=EXCLUDED.consent_ref,access_until=EXCLUDED.access_until,revoked_at=NULL;
  INSERT INTO public.nrs_bo_portal_events(workspace_id,contract_id,actor,kind,reference_id) VALUES(p_workspace,c.id,u,'client.granted',v_user::text);RETURN v_user;
 ELSIF p_action='release_result' THEN
  SELECT * INTO t FROM public.nrs_bo_tasks WHERE id=(p_payload->>'task_id')::uuid AND workspace_id=p_workspace;
  IF NOT FOUND THEN RAISE EXCEPTION 'task unavailable'; END IF;
  SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=t.contract_id AND workspace_id=p_workspace;
  v_user:=(p_payload->>'user_id')::uuid;v_note:=btrim(coalesce(p_payload->>'note',''));
  IF char_length(v_note) NOT BETWEEN 5 AND 500 OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR NOT nrs_bo_private.client_current(c.id,v_user) OR EXISTS(SELECT 1 FROM public.nrs_workspaces WHERE id=p_workspace AND paused) OR NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false) THEN RAISE EXCEPTION 'active customer, execution and explicit delivery review required'; END IF;
  -- Customer-created work may only be released to its submitting customer.
  IF EXISTS(SELECT 1 FROM public.nrs_bo_client_grants g WHERE g.contract_id=c.id AND g.user_id=t.created_by) AND t.created_by<>v_user THEN RAISE EXCEPTION 'customer recipient mismatch'; END IF;
  IF p_payload->>'frontier_job_id' IS NOT NULL THEN
   SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=(p_payload->>'frontier_job_id')::uuid AND task_id=t.id AND workspace_id=p_workspace;
   IF NOT FOUND OR j.state<>'accepted' OR j.result IS NULL THEN RAISE EXCEPTION 'approved frontier result required'; END IF;
   SELECT * INTO p FROM public.nrs_bo_periods WHERE id=j.period_id AND contract_id=c.id;
   IF NOT FOUND OR p.frozen OR NOT p.verified_live OR p.funding_state<>'funded' THEN RAISE EXCEPTION 'funded period is unavailable'; END IF;
   v_result:=jsonb_build_object('draft',j.result->>'draft','status','reviewed draft; no external action');v_mode:='frontier_reviewed';v_job:=j.id;
  ELSE
   IF t.state<>'accepted' OR t.evidence_mode<>'deterministic_internal' OR t.result IS NULL THEN RAISE EXCEPTION 'approved deterministic result required'; END IF;
   v_result:=t.result;v_mode:='deterministic_internal';
  END IF;
  INSERT INTO public.nrs_bo_deliveries(workspace_id,contract_id,task_id,frontier_job_id,recipient_user_id,result,evidence_mode,released_by)
   VALUES(p_workspace,c.id,t.id,v_job,v_user,v_result,v_mode,u) ON CONFLICT(task_id,recipient_user_id) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN SELECT id INTO v_id FROM public.nrs_bo_deliveries WHERE task_id=t.id AND recipient_user_id=v_user;RETURN v_id; END IF;
  INSERT INTO public.nrs_bo_portal_events(workspace_id,contract_id,actor,kind,reference_id) VALUES(p_workspace,c.id,u,'delivery.released',v_id::text);RETURN v_id;
 END IF;
 RAISE EXCEPTION 'unsupported management command';
END $$;

CREATE FUNCTION nrs_bo_private.portal_snapshot() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();cs jsonb;ts jsonb;ds jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO cs FROM (
 SELECT c.id,c.client_label,c.scope,c.daily_task_cap,g.access_until FROM public.nrs_bo_client_grants g JOIN public.nrs_bo_contracts c ON c.id=g.contract_id WHERE g.user_id=u AND nrs_bo_private.client_current(c.id,u) ORDER BY g.created_at DESC LIMIT 30)x;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO ts FROM (
 SELECT t.id,t.contract_id,t.kind,t.title,CASE WHEN EXISTS(SELECT 1 FROM public.nrs_bo_deliveries d WHERE d.task_id=t.id AND d.recipient_user_id=u) THEN 'delivered' WHEN t.state='accepted' THEN 'awaiting_release' WHEN t.state='rejected' THEN 'closed' WHEN t.state IN ('review','escalated') THEN 'under_review' ELSE t.state END AS state,t.created_at
 FROM public.nrs_bo_tasks t WHERE t.created_by=u AND nrs_bo_private.client_current(t.contract_id,u) ORDER BY t.created_at DESC LIMIT 100)x;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO ds FROM (
 SELECT d.id,d.contract_id,d.task_id,t.title,d.result,d.evidence_mode,d.released_at,f.rating,f.outcome FROM public.nrs_bo_deliveries d JOIN public.nrs_bo_tasks t ON t.id=d.task_id
 LEFT JOIN public.nrs_bo_feedback f ON f.delivery_id=d.id WHERE d.recipient_user_id=u AND nrs_bo_private.client_current(d.contract_id,u) ORDER BY d.released_at DESC LIMIT 100)x;
 RETURN jsonb_build_object('contracts',cs,'requests',ts,'deliveries',ds);
END $$;

CREATE FUNCTION nrs_bo_private.portal_command(p_contract uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();c public.nrs_bo_contracts%ROWTYPE;t public.nrs_bo_tasks%ROWTYPE;d public.nrs_bo_deliveries%ROWTYPE;w uuid;k text;rk uuid;v_id uuid;v_note text;
BEGIN
 IF u IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>22000 OR NOT nrs_bo_private.client_current(p_contract,u) THEN RAISE EXCEPTION 'active customer authorization required' USING ERRCODE='42501'; END IF;
 SELECT workspace_id INTO w FROM public.nrs_bo_contracts WHERE id=p_contract;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w FOR UPDATE;
 IF NOT nrs_bo_private.client_current(p_contract,u) THEN RAISE EXCEPTION 'customer authorization changed'; END IF;
 SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=p_contract;
 IF p_action='submit_work' THEN
  IF EXISTS(SELECT 1 FROM public.nrs_workspaces WHERE id=w AND paused) OR NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false) THEN RAISE EXCEPTION 'execution paused'; END IF;
  k:=p_payload->>'kind';rk:=(p_payload->>'request_key')::uuid;
  IF NOT coalesce(k=ANY(c.scope),false) OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'unsupported scope or missing consent'; END IF;
  PERFORM nrs_bo_private.validate_input(k,p_payload->'input');
  IF (p_payload->'input')::text ~* '(sk_(live|test)_[a-z0-9_-]+|whsec_[a-z0-9_-]+|sb_secret_[a-z0-9_-]+|[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,})' THEN RAISE EXCEPTION 'do not submit personal or credential information'; END IF;
  SELECT * INTO t FROM public.nrs_bo_tasks WHERE workspace_id=w AND request_key=rk;
  IF FOUND THEN
   IF t.created_by=u AND t.contract_id=c.id AND t.kind=k AND t.title=btrim(p_payload->>'title') AND t.input=p_payload->'input' THEN RETURN t.id; END IF;
   RAISE EXCEPTION 'request key conflict';
  END IF;
  IF (SELECT count(*) FROM public.nrs_bo_tasks WHERE contract_id=c.id AND created_at>=now()-interval '24 hours')>=c.daily_task_cap THEN RAISE EXCEPTION 'daily task limit reached' USING ERRCODE='54000'; END IF;
  INSERT INTO public.nrs_bo_tasks(workspace_id,contract_id,request_key,kind,title,input,created_by) VALUES(w,c.id,rk,k,btrim(p_payload->>'title'),p_payload->'input',u) RETURNING id INTO v_id;
  INSERT INTO public.nrs_bo_receipts(workspace_id,contract_id,task_id,action,actor,evidence) VALUES(w,c.id,v_id,'task.queued',u,jsonb_build_object('kind',k,'customer_portal',true));
  INSERT INTO public.nrs_bo_portal_events(workspace_id,contract_id,actor,kind,reference_id) VALUES(w,c.id,u,'client.submitted',v_id::text);RETURN v_id;
 ELSIF p_action='feedback' THEN
  SELECT * INTO d FROM public.nrs_bo_deliveries WHERE id=(p_payload->>'delivery_id')::uuid AND contract_id=c.id AND recipient_user_id=u;
  IF NOT FOUND THEN RAISE EXCEPTION 'delivery not available'; END IF;
  v_note:=btrim(coalesce(p_payload->>'note',''));
  INSERT INTO public.nrs_bo_feedback(delivery_id,workspace_id,user_id,rating,outcome,note) VALUES(d.id,w,u,(p_payload->>'rating')::int,p_payload->>'outcome',v_note);
  INSERT INTO public.nrs_bo_portal_events(workspace_id,contract_id,actor,kind,reference_id) VALUES(w,c.id,u,'delivery.feedback',d.id::text);RETURN d.id;
 END IF;
 RAISE EXCEPTION 'unsupported client command';
END $$;

REVOKE ALL ON FUNCTION nrs_bo_private.portal_manage(uuid,text,jsonb),nrs_bo_private.portal_snapshot(),nrs_bo_private.portal_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.portal_manage(uuid,text,jsonb),nrs_bo_private.portal_snapshot(),nrs_bo_private.portal_command(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.nrs_bo_portal_manage(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.portal_manage(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_bo_portal_snapshot() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.portal_snapshot() $$;
CREATE FUNCTION public.nrs_bo_portal_command(p_contract uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.portal_command(p_contract,p_action,p_payload) $$;
REVOKE ALL ON FUNCTION public.nrs_bo_portal_manage(uuid,text,jsonb),public.nrs_bo_portal_snapshot(),public.nrs_bo_portal_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_bo_portal_manage(uuid,text,jsonb),public.nrs_bo_portal_snapshot(),public.nrs_bo_portal_command(uuid,text,jsonb) TO authenticated;
