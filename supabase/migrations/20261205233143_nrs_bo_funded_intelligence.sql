-- Managed Operations v2: distinct processor funding and fail-closed frontier budget.
-- Existing quote ledger includes sandbox "verified" entries; NEVER use it for spend authorization.
CREATE TABLE public.nrs_bo_periods (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,contract_id uuid NOT NULL,
 starts_on date NOT NULL,ends_on date NOT NULL CHECK(ends_on>starts_on AND ends_on<=starts_on+31),
 agreed_cents int NOT NULL CHECK(agreed_cents BETWEEN 100 AND 10000000),
 other_reserve_cents int NOT NULL CHECK(other_reserve_cents>=0),
 model_cap_cents int NOT NULL CHECK(model_cap_cents BETWEEN 1 AND 500000),
 hosted_consent_ref text NOT NULL CHECK(char_length(hosted_consent_ref) BETWEEN 8 AND 240),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 session_id text UNIQUE CHECK(session_id IS NULL OR session_id ~ '^cs_(test|live)_[a-zA-Z0-9]+$'),
 intent_id text UNIQUE CHECK(intent_id IS NULL OR intent_id ~ '^pi_[a-zA-Z0-9]+$'),
 charge_id text UNIQUE CHECK(charge_id IS NULL OR charge_id ~ '^ch_[a-zA-Z0-9]+$'),
 funding_state text NOT NULL DEFAULT 'unverified' CHECK(funding_state IN ('unverified','sandbox','funded','blocked')),
 verified_live bool NOT NULL DEFAULT false, net_cents int NOT NULL DEFAULT 0 CHECK(net_cents>=0),
 paid_cents int NOT NULL DEFAULT 0 CHECK(paid_cents>=0),fee_cents int NOT NULL DEFAULT 0 CHECK(fee_cents>=0),
 refund_cents int NOT NULL DEFAULT 0 CHECK(refund_cents>=0),disputed bool NOT NULL DEFAULT false,
 observed_at timestamptz,funding_reason text NOT NULL DEFAULT 'No processor evidence',
 frozen bool NOT NULL DEFAULT false,
 CHECK(other_reserve_cents+model_cap_cents<=agreed_cents),
 FOREIGN KEY(contract_id,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT,
 UNIQUE(id,workspace_id),UNIQUE(contract_id,starts_on)
);
CREATE TABLE public.nrs_bo_frontier_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,period_id uuid NOT NULL,
 task_id uuid NOT NULL UNIQUE REFERENCES public.nrs_bo_tasks(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','dispatched','review','accepted','rejected','blocked','uncertain','cancelled')),
 reserved_cents int NOT NULL DEFAULT 0 CHECK(reserved_cents>=0),charged_cents int NOT NULL DEFAULT 0 CHECK(charged_cents>=0),
 model_id text,fence uuid,provider_generation_id text UNIQUE,
 result jsonb CHECK(result IS NULL OR (jsonb_typeof(result)='object' AND octet_length(result::text)<=12000)),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),dispatched_at timestamptz,finished_at timestamptz,
 review_note text NOT NULL DEFAULT '' CHECK(char_length(review_note)<=500),reviewed_at timestamptz,reviewed_by uuid,
 FOREIGN KEY(period_id,workspace_id) REFERENCES public.nrs_bo_periods(id,workspace_id) ON DELETE RESTRICT
);
CREATE INDEX nrs_bo_frontier_period ON public.nrs_bo_frontier_jobs(period_id,state);
CREATE INDEX nrs_bo_period_workspace ON public.nrs_bo_periods(workspace_id,contract_id);
CREATE TABLE public.nrs_bo_intel_receipts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL,
 period_id uuid NOT NULL,job_id uuid,kind text NOT NULL CHECK(kind IN ('period.created','checkout.bound','funding.observed','job.queued','job.dispatched','job.finished','job.uncertain','job.reviewed','job.cancelled')),
 evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=6000),
 actor uuid,observed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(period_id,workspace_id) REFERENCES public.nrs_bo_periods(id,workspace_id) ON DELETE RESTRICT
);
CREATE TRIGGER nrs_bo_intel_receipts_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_intel_receipts FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE INDEX nrs_bo_intel_receipts_ws ON public.nrs_bo_intel_receipts(workspace_id,observed_at DESC);

-- Private deployment policy. No authenticated user may promote a model or enable spending.
CREATE TABLE nrs_bo_private.runtime_policy(
 id integer PRIMARY KEY CHECK(id=1),enabled bool NOT NULL DEFAULT false,
 allowed_workspace uuid REFERENCES public.nrs_workspaces(id),model_id text,
 reservation_cents int NOT NULL DEFAULT 0 CHECK(reservation_cents BETWEEN 0 AND 5000),
 max_completion_tokens int NOT NULL DEFAULT 800 CHECK(max_completion_tokens BETWEEN 100 AND 4096),
 qualification_ref text,qualification_expires timestamptz,
 CHECK(NOT enabled OR (allowed_workspace IS NOT NULL AND model_id IS NOT NULL AND qualification_ref IS NOT NULL AND model_id ~ '^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.:-]+$' AND reservation_cents>0 AND char_length(qualification_ref)>=8 AND qualification_expires IS NOT NULL))
);
INSERT INTO nrs_bo_private.runtime_policy(id) VALUES(1);
ALTER TABLE nrs_bo_private.runtime_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nrs_bo_private.runtime_policy FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.nrs_bo_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_frontier_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_intel_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_bo_periods,public.nrs_bo_frontier_jobs,public.nrs_bo_intel_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nrs_bo_periods,public.nrs_bo_intel_receipts TO authenticated;
-- A dispatch fence is not a UI credential.
GRANT SELECT(id,workspace_id,period_id,task_id,state,reserved_cents,charged_cents,model_id,provider_generation_id,result,created_by,created_at,dispatched_at,finished_at,review_note,reviewed_at,reviewed_by) ON public.nrs_bo_frontier_jobs TO authenticated;
CREATE POLICY nrs_bo_period_manager_read ON public.nrs_bo_periods FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_frontier_manager_read ON public.nrs_bo_frontier_jobs FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_intel_receipt_read ON public.nrs_bo_intel_receipts FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));

-- Shared predicates always use current authority, not model output or stale client claims.
CREATE FUNCTION nrs_bo_private.contract_current(c public.nrs_bo_contracts) RETURNS bool
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(c.state='active' AND c.authorized_until>now() AND EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=c.workspace_id AND m.user_id=c.authorized_by AND m.role IN ('owner','admin')),false)
$$;
REVOKE ALL ON FUNCTION nrs_bo_private.contract_current(public.nrs_bo_contracts) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION nrs_bo_private.intel_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;c public.nrs_bo_contracts%ROWTYPE;p public.nrs_bo_periods%ROWTYPE;t public.nrs_bo_tasks%ROWTYPE;j public.nrs_bo_frontier_jobs%ROWTYPE;v uuid;s date;e date;note text;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>10000 THEN RAISE EXCEPTION 'invalid payload'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
 PERFORM public.nrs_require_manager(p_workspace);
 IF p_action='create_period' THEN
  SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=(p_payload->>'contract_id')::uuid AND workspace_id=p_workspace;
  IF NOT FOUND OR NOT nrs_bo_private.contract_current(c) OR c.monthly_fee_cents<100 OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'current contract and documented hosted processing consent required'; END IF;
  s:=(p_payload->>'starts_on')::date;e:=(p_payload->>'ends_on')::date;
  IF s IS NULL OR e IS NULL OR s<current_date OR s>current_date+30 OR e>s+31 OR e<=s OR e::timestamptz>c.authorized_until THEN RAISE EXCEPTION 'service period must be within current written authority'; END IF;
  IF EXISTS(SELECT 1 FROM public.nrs_bo_periods b WHERE b.contract_id=c.id AND daterange(b.starts_on,b.ends_on,'[)') && daterange(s,e,'[)')) THEN RAISE EXCEPTION 'overlapping service period'; END IF;
  INSERT INTO public.nrs_bo_periods(workspace_id,contract_id,starts_on,ends_on,agreed_cents,other_reserve_cents,model_cap_cents,hosted_consent_ref,created_by)
  VALUES(p_workspace,c.id,s,e,c.monthly_fee_cents,(p_payload->>'other_reserve_cents')::int,(p_payload->>'model_cap_cents')::int,btrim(p_payload->>'consent_ref'),u) RETURNING id INTO v;
  INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,kind,actor) VALUES(p_workspace,v,'period.created',u);RETURN v;
 ELSIF p_action='queue_frontier' THEN
  SELECT * INTO p FROM public.nrs_bo_periods WHERE id=(p_payload->>'period_id')::uuid AND workspace_id=p_workspace;
  IF NOT FOUND OR p.frozen THEN RAISE EXCEPTION 'period unavailable'; END IF;
  SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=p.contract_id AND workspace_id=p_workspace;
  SELECT * INTO t FROM public.nrs_bo_tasks WHERE id=(p_payload->>'task_id')::uuid AND workspace_id=p_workspace AND contract_id=p.contract_id;
  IF NOT FOUND OR t.kind<>'response_draft' OR t.state<>'escalated' OR t.evidence_mode<>'model_not_qualified' OR NOT nrs_bo_private.contract_current(c) OR NOT ('response_draft'=ANY(c.scope)) THEN RAISE EXCEPTION 'scoped escalated draft required'; END IF;
  SELECT id INTO v FROM public.nrs_bo_frontier_jobs WHERE task_id=t.id AND period_id=p.id;
  IF FOUND THEN RETURN v; END IF;
  INSERT INTO public.nrs_bo_frontier_jobs(workspace_id,period_id,task_id,created_by) VALUES(p_workspace,p.id,t.id,u) RETURNING id INTO v;
  INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,actor) VALUES(p_workspace,p.id,v,'job.queued',u);RETURN v;
 ELSIF p_action IN ('accept_frontier','reject_frontier','cancel_frontier') THEN
  SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=(p_payload->>'job_id')::uuid AND workspace_id=p_workspace FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'job not found'; END IF;
  note:=btrim(coalesce(p_payload->>'note',''));
  IF char_length(note) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'review reason required'; END IF;
  SELECT * INTO p FROM public.nrs_bo_periods WHERE id=j.period_id;
  SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=p.contract_id;
  IF p_action='accept_frontier' AND (j.state<>'review' OR NOT nrs_bo_private.contract_current(c) OR p.frozen OR p.funding_state<>'funded') THEN RAISE EXCEPTION 'reviewable funded result and current authority required'; END IF;
  IF p_action='reject_frontier' AND j.state<>'review' THEN RAISE EXCEPTION 'reviewable result required'; END IF;
  IF p_action='cancel_frontier' AND j.state<>'queued' THEN RAISE EXCEPTION 'only undisbursed queued jobs can be cancelled'; END IF;
  UPDATE public.nrs_bo_frontier_jobs SET state=CASE p_action WHEN 'accept_frontier' THEN 'accepted' WHEN 'reject_frontier' THEN 'rejected' ELSE 'cancelled' END,review_note=note,reviewed_by=u,reviewed_at=now() WHERE id=j.id;
  INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,actor,evidence) VALUES(p_workspace,p.id,j.id,CASE WHEN p_action='cancel_frontier' THEN 'job.cancelled' ELSE 'job.reviewed' END,u,jsonb_build_object('action',p_action));RETURN j.id;
 END IF;
 RAISE EXCEPTION 'unsupported command';
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.intel_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.intel_command(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.nrs_bo_intel_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.intel_command(p_workspace,p_action,p_payload) $$;
REVOKE ALL ON FUNCTION public.nrs_bo_intel_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_bo_intel_command(uuid,text,jsonb) TO authenticated;

-- Service-role RPCs called exclusively by the trusted server adapter, never by a browser.
-- The adapter MUST independently retrieve Stripe objects, not trust incoming webhook/event body.
CREATE FUNCTION nrs_bo_private.processor_context(p_period uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('id',p.id,'workspace_id',p.workspace_id,'contract_id',p.contract_id,'agreed_cents',p.agreed_cents,'session_id',p.session_id,'intent_id',p.intent_id,'funding_state',p.funding_state,'frozen',p.frozen,'starts_on',p.starts_on,'ends_on',p.ends_on)
 FROM public.nrs_bo_periods p WHERE p.id=p_period
$$;
CREATE FUNCTION nrs_bo_private.bind_checkout(p_period uuid,p_session text) RETURNS bool
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE p public.nrs_bo_periods%ROWTYPE;w uuid;
BEGIN
 SELECT workspace_id INTO w FROM public.nrs_bo_periods WHERE id=p_period;
 IF NOT FOUND THEN RAISE EXCEPTION 'period not found'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w FOR UPDATE;
 SELECT * INTO p FROM public.nrs_bo_periods WHERE id=p_period FOR UPDATE;
 IF p_session IS NULL OR p_session !~ '^cs_(test|live)_[a-zA-Z0-9]+$' OR p.frozen OR (p.session_id IS NOT NULL AND p.session_id<>p_session) THEN RAISE EXCEPTION 'invalid or conflicting checkout'; END IF;
 IF p.session_id=p_session THEN RETURN true; END IF;
 UPDATE public.nrs_bo_periods SET session_id=p_session WHERE id=p_period;
 INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,kind,evidence) VALUES(w,p_period,'checkout.bound',jsonb_build_object('mode',CASE WHEN p_session LIKE 'cs_test_%' THEN 'sandbox' ELSE 'live' END));RETURN true;
END $$;

CREATE FUNCTION nrs_bo_private.observe_funding(p_period uuid,p_snapshot jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE p public.nrs_bo_periods%ROWTYPE;w uuid;v_live bool;v_valid bool;v_paid int;v_fee int;v_net int;v_refund int;v_dispute bool;v_state text;v_intent text;v_charge text;v_reason text;
BEGIN
 IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' OR octet_length(p_snapshot::text)>4000 THEN RAISE EXCEPTION 'invalid processor observation'; END IF;
 SELECT workspace_id INTO w FROM public.nrs_bo_periods WHERE id=p_period;
 IF NOT FOUND THEN RAISE EXCEPTION 'period not found'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w FOR UPDATE;
 SELECT * INTO p FROM public.nrs_bo_periods WHERE id=p_period FOR UPDATE;
 IF p.session_id IS NULL OR p_snapshot->>'session_id' IS DISTINCT FROM p.session_id THEN RAISE EXCEPTION 'checkout mismatch'; END IF;
 v_live:=coalesce((p_snapshot->>'livemode')::bool,false);
 v_paid:=coalesce((p_snapshot->>'paid_cents')::int,0);v_fee:=coalesce((p_snapshot->>'fee_cents')::int,0);v_net:=coalesce((p_snapshot->>'net_cents')::int,0);
 v_refund:=coalesce((p_snapshot->>'refund_cents')::int,0);v_dispute:=coalesce((p_snapshot->>'disputed')::bool,false);
 v_intent:=nullif(p_snapshot->>'intent_id','');v_charge:=nullif(p_snapshot->>'charge_id','');
 v_valid:=coalesce(p_snapshot->'processor_confirmed'='true'::jsonb AND p_snapshot->'available'='true'::jsonb AND p_snapshot->>'currency'='usd'
  AND v_paid=p.agreed_cents AND v_fee>=0 AND v_net=v_paid-v_fee AND v_net>0 AND v_refund=0 AND NOT v_dispute
  AND v_intent ~ '^pi_[a-zA-Z0-9]+$' AND v_charge ~ '^ch_[a-zA-Z0-9]+$' AND (p.intent_id IS NULL OR p.intent_id=v_intent) AND (p.charge_id IS NULL OR p.charge_id=v_charge),false);
 v_state:=CASE WHEN v_valid AND v_live AND p.session_id LIKE 'cs_live_%' AND NOT p.frozen THEN 'funded'
  WHEN v_valid AND NOT v_live AND p.session_id LIKE 'cs_test_%' THEN 'sandbox' ELSE 'blocked' END;
 v_reason:=CASE v_state WHEN 'funded' THEN 'Live available processor funds observed' WHEN 'sandbox' THEN 'Sandbox receipt cannot fund live work' ELSE 'Payment not confirmed, available, matching or undisputed' END;
 -- Once a real payment is disputed/refunded, never unfreeze by later generic observation.
 UPDATE public.nrs_bo_periods SET funding_state=v_state,verified_live=(v_state='funded'),paid_cents=greatest(0,v_paid),fee_cents=greatest(0,v_fee),net_cents=CASE WHEN v_state IN ('funded','sandbox') THEN v_net ELSE 0 END,refund_cents=greatest(0,v_refund),disputed=v_dispute,
 intent_id=coalesce(intent_id,CASE WHEN v_valid THEN v_intent END),charge_id=coalesce(charge_id,CASE WHEN v_valid THEN v_charge END),observed_at=now(),funding_reason=v_reason,
 frozen=frozen OR v_refund>0 OR v_dispute OR (verified_live AND v_state<>'funded')
 WHERE id=p_period;
 INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,kind,evidence) VALUES(w,p_period,'funding.observed',jsonb_build_object('state',v_state,'livemode',v_live,'paid_cents',v_paid,'fee_cents',v_fee,'net_cents',v_net,'refund_cents',v_refund,'disputed',v_dispute));
 RETURN jsonb_build_object('state',v_state,'reason',v_reason);
END $$;

CREATE FUNCTION nrs_bo_private.claim_frontier(p_job uuid,p_period uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j public.nrs_bo_frontier_jobs%ROWTYPE;p public.nrs_bo_periods%ROWTYPE;c public.nrs_bo_contracts%ROWTYPE;t public.nrs_bo_tasks%ROWTYPE;pol nrs_bo_private.runtime_policy%ROWTYPE;w uuid;enabled bool;used bigint;cap int;f uuid;
BEGIN
 SELECT workspace_id INTO w FROM public.nrs_bo_frontier_jobs WHERE id=p_job;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','missing job'); END IF;
 SELECT global_execution_enabled INTO enabled FROM public.nrs_controls WHERE id=1 FOR SHARE;
 IF NOT coalesce(enabled,false) THEN RETURN jsonb_build_object('ok',false,'reason','global stop'); END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w AND NOT paused FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','workspace paused'); END IF;
 SELECT * INTO pol FROM nrs_bo_private.runtime_policy WHERE id=1 FOR SHARE;
 IF NOT coalesce(pol.enabled,false) OR pol.allowed_workspace IS DISTINCT FROM w OR pol.qualification_expires IS NULL OR pol.qualification_expires<=now() THEN RETURN jsonb_build_object('ok',false,'reason','frontier deployment/qualification disabled'); END IF;
 SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=p_job AND period_id=p_period FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','period mismatch'); END IF;
 IF j.state<>'queued' THEN RETURN jsonb_build_object('ok',false,'reason','not queued; never automatically retry dispatched work'); END IF;
 SELECT * INTO p FROM public.nrs_bo_periods WHERE id=j.period_id AND workspace_id=w FOR UPDATE;
 SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=p.contract_id AND workspace_id=w;
 SELECT * INTO t FROM public.nrs_bo_tasks WHERE id=j.task_id AND contract_id=c.id AND workspace_id=w;
 IF NOT FOUND OR t.state<>'escalated' OR t.kind<>'response_draft' OR t.evidence_mode<>'model_not_qualified' OR NOT nrs_bo_private.contract_current(c) OR NOT ('response_draft'=ANY(c.scope)) THEN RETURN jsonb_build_object('ok',false,'reason','authority or scoped task unavailable'); END IF;
 IF p.frozen OR p.funding_state<>'funded' OR NOT p.verified_live OR p.observed_at IS NULL OR p.observed_at<now()-interval '5 minutes' OR current_date<p.starts_on OR current_date>=p.ends_on THEN RETURN jsonb_build_object('ok',false,'reason','fresh live available funds and current period required'); END IF;
 IF EXISTS(SELECT 1 FROM public.nrs_bo_frontier_jobs x WHERE x.period_id=p.id AND x.state='dispatched' AND x.dispatched_at<now()-interval '5 minutes') THEN
  UPDATE public.nrs_bo_periods SET frozen=true,funding_reason='Stale dispatched work requires manual provider reconciliation' WHERE id=p.id;
  RETURN jsonb_build_object('ok',false,'reason','stale unresolved dispatch');
 END IF;
 cap:=least(p.model_cap_cents,greatest(0,p.net_cents-p.other_reserve_cents));
 SELECT coalesce(sum(CASE WHEN state IN ('dispatched','uncertain') THEN greatest(reserved_cents,charged_cents) ELSE charged_cents END),0) INTO used FROM public.nrs_bo_frontier_jobs WHERE period_id=p.id;
 IF used+pol.reservation_cents>cap THEN RETURN jsonb_build_object('ok',false,'reason','insufficient unreserved customer-funded budget'); END IF;
 f:=gen_random_uuid();
 UPDATE public.nrs_bo_frontier_jobs SET state='dispatched',reserved_cents=pol.reservation_cents,model_id=pol.model_id,fence=f,dispatched_at=now() WHERE id=j.id;
 INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,evidence) VALUES(w,p.id,j.id,'job.dispatched',jsonb_build_object('reservation_cents',pol.reservation_cents,'model_id',pol.model_id,'cap_cents',cap));
 RETURN jsonb_build_object('ok',true,'job_id',j.id,'fence',f,'model_id',pol.model_id,'max_completion_tokens',pol.max_completion_tokens,'reserved_cents',pol.reservation_cents,'brief',t.input->>'brief');
END $$;

CREATE FUNCTION nrs_bo_private.finish_frontier(p_job uuid,p_fence uuid,p_generation text,p_cost_cents int,p_result jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j public.nrs_bo_frontier_jobs%ROWTYPE;p public.nrs_bo_periods%ROWTYPE;c public.nrs_bo_contracts%ROWTYPE;w uuid;v_state text;valid bool;
BEGIN
 SELECT workspace_id INTO w FROM public.nrs_bo_frontier_jobs WHERE id=p_job;
 IF NOT FOUND THEN RAISE EXCEPTION 'job not found'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w FOR UPDATE;
 SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=p_job FOR UPDATE;
 IF j.state<>'dispatched' OR j.fence IS DISTINCT FROM p_fence THEN RAISE EXCEPTION 'stale dispatch fence'; END IF;
 SELECT * INTO p FROM public.nrs_bo_periods WHERE id=j.period_id FOR UPDATE;
 SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=p.contract_id;
 -- Do not release a reservation on lost/ambiguous provider response. No automatic second call.
 IF p_cost_cents IS NULL OR p_cost_cents<0 OR p_generation IS NULL OR char_length(p_generation) NOT BETWEEN 3 AND 200 THEN
  UPDATE public.nrs_bo_frontier_jobs SET state='uncertain',finished_at=now(),provider_generation_id=CASE WHEN char_length(p_generation) BETWEEN 3 AND 200 THEN p_generation ELSE NULL END WHERE id=p_job;
  UPDATE public.nrs_bo_periods SET frozen=true,funding_reason='Unreconciled provider dispatch; manual cost reconciliation required' WHERE id=p.id;
  INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,evidence) VALUES(w,p.id,j.id,'job.uncertain',jsonb_build_object('reserved_cents',j.reserved_cents));
  RETURN jsonb_build_object('state','uncertain');
 END IF;
 valid:=coalesce(jsonb_typeof(p_result)='object' AND p_result-'draft'-'needs_review'-'review_reason'='{}'::jsonb AND p_result->'needs_review'='true'::jsonb
  AND jsonb_typeof(p_result->'draft')='string' AND char_length(btrim(p_result->>'draft')) BETWEEN 1 AND 5000
  AND jsonb_typeof(p_result->'review_reason')='string' AND char_length(btrim(p_result->>'review_reason')) BETWEEN 5 AND 1000 AND octet_length(p_result::text)<=12000,false);
 v_state:=CASE WHEN p_cost_cents>j.reserved_cents OR NOT valid OR p.frozen OR p.funding_state<>'funded' OR NOT nrs_bo_private.contract_current(c) OR NOT EXISTS(SELECT 1 FROM public.nrs_bo_tasks t WHERE t.id=j.task_id AND t.state='escalated') OR EXISTS(SELECT 1 FROM public.nrs_workspaces WHERE id=w AND paused) OR NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false) THEN 'blocked' ELSE 'review' END;
 IF p_cost_cents>j.reserved_cents THEN UPDATE public.nrs_bo_periods SET frozen=true,funding_reason='Provider cost exceeded reservation; manual reconciliation required' WHERE id=p.id; END IF;
 UPDATE public.nrs_bo_frontier_jobs SET state=v_state,charged_cents=p_cost_cents,provider_generation_id=p_generation,result=CASE WHEN v_state='review' THEN p_result ELSE NULL END,finished_at=now() WHERE id=p_job;
 INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,evidence) VALUES(w,p.id,j.id,'job.finished',jsonb_build_object('state',v_state,'charged_cents',p_cost_cents,'reserved_cents',j.reserved_cents,'schema_valid',valid));
 RETURN jsonb_build_object('state',v_state,'charged_cents',p_cost_cents);
END $$;

-- Service role gets narrow entrypoints, not private policy write access.
GRANT USAGE ON SCHEMA nrs_bo_private TO service_role;
REVOKE ALL ON FUNCTION nrs_bo_private.processor_context(uuid),nrs_bo_private.bind_checkout(uuid,text),nrs_bo_private.observe_funding(uuid,jsonb),nrs_bo_private.claim_frontier(uuid,uuid),nrs_bo_private.finish_frontier(uuid,uuid,text,int,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.processor_context(uuid),nrs_bo_private.bind_checkout(uuid,text),nrs_bo_private.observe_funding(uuid,jsonb),nrs_bo_private.claim_frontier(uuid,uuid),nrs_bo_private.finish_frontier(uuid,uuid,text,int,jsonb) TO service_role;
CREATE FUNCTION public.nrs_bo_processor_context(p_period uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.processor_context(p_period) $$;
CREATE FUNCTION public.nrs_bo_bind_checkout(p_period uuid,p_session text) RETURNS bool LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.bind_checkout(p_period,p_session) $$;
CREATE FUNCTION public.nrs_bo_observe_funding(p_period uuid,p_snapshot jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.observe_funding(p_period,p_snapshot) $$;
CREATE FUNCTION public.nrs_bo_claim_frontier(p_job uuid,p_period uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.claim_frontier(p_job,p_period) $$;
CREATE FUNCTION public.nrs_bo_finish_frontier(p_job uuid,p_fence uuid,p_generation text,p_cost_cents int,p_result jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.finish_frontier(p_job,p_fence,p_generation,p_cost_cents,p_result) $$;
REVOKE ALL ON FUNCTION public.nrs_bo_processor_context(uuid),public.nrs_bo_bind_checkout(uuid,text),public.nrs_bo_observe_funding(uuid,jsonb),public.nrs_bo_claim_frontier(uuid,uuid),public.nrs_bo_finish_frontier(uuid,uuid,text,int,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_bo_processor_context(uuid),public.nrs_bo_bind_checkout(uuid,text),public.nrs_bo_observe_funding(uuid,jsonb),public.nrs_bo_claim_frontier(uuid,uuid),public.nrs_bo_finish_frontier(uuid,uuid,text,int,jsonb) TO service_role;
