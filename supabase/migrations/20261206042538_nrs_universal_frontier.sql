-- Universal frontier control plane. Same existing funded-period and job ledger; no independent wallet.
-- Initially qualified for NO model, NO workspace and NO spending. Text-only draft pilot implementation.
CREATE TABLE public.nrs_uf_catalog(
 model text NOT NULL,provider text NOT NULL,lab text NOT NULL CHECK(lab IN ('openai','anthropic','google')),
 input_microusd_per_token numeric NOT NULL CHECK(input_microusd_per_token>0),output_microusd_per_token numeric NOT NULL CHECK(output_microusd_per_token>0),
 modalities text[] NOT NULL,observed_at timestamptz NOT NULL,PRIMARY KEY(model,provider)
);
INSERT INTO public.nrs_uf_catalog VALUES
 ('openai/gpt-5','openai','openai',1.25,10,ARRAY['text','vision','file-input'],'2026-12-06 04:25:00+00'),
 ('anthropic/claude-sonnet-5.5','anthropic','anthropic',2,10,ARRAY['text','vision','file-input'],'2026-12-06 04:25:00+00'),
 ('google/gemini-3-flash','vertex','google',0.5,3,ARRAY['text','vision','file-input'],'2026-12-06 04:25:00+00');
CREATE TABLE nrs_bo_private.uf_control(
 id int PRIMARY KEY CHECK(id=1),enabled boolean NOT NULL DEFAULT false,budget_verified_until timestamptz,
 budget_evidence_sha256 text CHECK(budget_evidence_sha256 ~ '^[a-f0-9]{64}$'),
 CHECK(NOT enabled OR (budget_verified_until IS NOT NULL AND budget_evidence_sha256 IS NOT NULL))
);
INSERT INTO nrs_bo_private.uf_control(id) VALUES(1);
CREATE TABLE nrs_bo_private.uf_routes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id),
 model text NOT NULL,provider text NOT NULL,lab text NOT NULL CHECK(lab IN ('openai','anthropic','google')),
 role text NOT NULL CHECK(role IN ('draft','critic')),quality_bps int NOT NULL CHECK(quality_bps BETWEEN 9000 AND 10000),
 input_microusd_per_token numeric NOT NULL CHECK(input_microusd_per_token>0 AND input_microusd_per_token<=1000),
 output_microusd_per_token numeric NOT NULL CHECK(output_microusd_per_token>0 AND output_microusd_per_token<=1000),
 max_input_tokens int NOT NULL CHECK(max_input_tokens BETWEEN 4096 AND 16384),max_output_tokens int NOT NULL CHECK(max_output_tokens BETWEEN 256 AND 4096),
 qualification_sha256 text NOT NULL CHECK(qualification_sha256 ~ '^[a-f0-9]{64}$'),qualified_until timestamptz NOT NULL,
 revoked_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(model,provider) REFERENCES public.nrs_uf_catalog(model,provider),
 CHECK(qualified_until>created_at AND qualified_until<=created_at+interval '30 days')
);
-- Model qualification is privileged deployment evidence, not a user-selectable score.
ALTER TABLE nrs_bo_private.uf_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE nrs_bo_private.uf_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nrs_bo_private.uf_control,nrs_bo_private.uf_routes FROM PUBLIC,anon,authenticated,service_role;
-- Privileged, separately reviewed evidence of customer consent for multi-provider processing.
CREATE TABLE nrs_bo_private.uf_period_grants(
 period_id uuid PRIMARY KEY REFERENCES public.nrs_bo_periods(id),labs text[] NOT NULL CHECK(cardinality(labs) BETWEEN 2 AND 3 AND labs <@ ARRAY['openai','anthropic','google']::text[]),
 consent_sha256 text NOT NULL CHECK(consent_sha256 ~ '^[a-f0-9]{64}$'),granted_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,revoked_at timestamptz,CHECK(expires_at>granted_at AND expires_at<=granted_at+interval '31 days')
);
ALTER TABLE nrs_bo_private.uf_period_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nrs_bo_private.uf_period_grants FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.nrs_uf_councils(
 job_id uuid PRIMARY KEY REFERENCES public.nrs_bo_frontier_jobs(id) ON DELETE RESTRICT,workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id),
 period_id uuid NOT NULL REFERENCES public.nrs_bo_periods(id),fence uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),lease_until timestamptz NOT NULL,
 authority_until timestamptz NOT NULL,authority_actor uuid NOT NULL,authority_hash text NOT NULL CHECK(authority_hash ~ '^[a-f0-9]{64}$'),input_hash text NOT NULL CHECK(input_hash ~ '^[a-f0-9]{64}$'),
 primary_route uuid NOT NULL REFERENCES nrs_bo_private.uf_routes(id),critic_route uuid NOT NULL REFERENCES nrs_bo_private.uf_routes(id),
 primary_reserve_cents int NOT NULL CHECK(primary_reserve_cents BETWEEN 1 AND 5000),critic_reserve_cents int NOT NULL CHECK(critic_reserve_cents BETWEEN 1 AND 5000),CHECK(primary_route<>critic_route)
);
CREATE TABLE public.nrs_uf_leg_starts(
 job_id uuid NOT NULL REFERENCES public.nrs_uf_councils(job_id),leg int NOT NULL CHECK(leg IN (1,2)),started_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(job_id,leg)
);
CREATE TABLE public.nrs_uf_leg_results(
 job_id uuid NOT NULL,leg int NOT NULL,generation_id text UNIQUE NOT NULL CHECK(char_length(generation_id) BETWEEN 3 AND 200),
 charged_cents int NOT NULL CHECK(charged_cents>=0),result jsonb CHECK(result IS NULL OR (jsonb_typeof(result)='object' AND octet_length(result::text)<=12000)),
 observed_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(job_id,leg),FOREIGN KEY(job_id,leg) REFERENCES public.nrs_uf_leg_starts(job_id,leg)
);
CREATE TABLE public.nrs_uf_settlements(
 job_id uuid PRIMARY KEY REFERENCES public.nrs_uf_councils(job_id),state text NOT NULL CHECK(state IN ('review','blocked','uncertain')),
 charged_cents int NOT NULL CHECK(charged_cents>=0),reason text NOT NULL CHECK(reason IN ('council_agreed','council_disagreed','authority_changed','provider_cost_overrun','unresolved_attempt','no_dispatch','lease_expired')),observed_at timestamptz NOT NULL DEFAULT now()
);
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['nrs_uf_catalog','nrs_uf_councils','nrs_uf_leg_starts','nrs_uf_leg_results','nrs_uf_settlements'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation()',t||'_immutable',t);
 END LOOP;
END $$;
-- Qualifications and grants are append-only except for a one-way revocation.
CREATE FUNCTION nrs_bo_private.uf_revoke_only() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'qualification/grant history immutable';END IF;
 IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR to_jsonb(OLD)-'revoked_at' IS DISTINCT FROM to_jsonb(NEW)-'revoked_at' THEN RAISE EXCEPTION 'only one-way revocation allowed';END IF;RETURN NEW;
END $$;
CREATE TRIGGER nrs_uf_routes_revoke_only BEFORE UPDATE OR DELETE ON nrs_bo_private.uf_routes FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.uf_revoke_only();
CREATE TRIGGER nrs_uf_period_grants_revoke_only BEFORE UPDATE OR DELETE ON nrs_bo_private.uf_period_grants FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.uf_revoke_only();
REVOKE ALL ON FUNCTION nrs_bo_private.uf_revoke_only() FROM PUBLIC,anon,authenticated,service_role;
-- A council result does not bypass the existing independent human review/delivery guard.
CREATE FUNCTION nrs_bo_private.uf_release_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u public.nrs_uf_councils%ROWTYPE;
BEGIN
 IF NEW.frontier_job_id IS NULL THEN RETURN NEW;END IF;
 SELECT * INTO u FROM public.nrs_uf_councils WHERE job_id=NEW.frontier_job_id;
 IF NOT FOUND THEN RETURN NEW;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.nrs_uf_settlements s WHERE s.job_id=u.job_id AND s.state='review') OR NOT EXISTS(
 SELECT 1 FROM nrs_bo_private.uf_period_grants g JOIN nrs_bo_private.uf_routes a ON a.id=u.primary_route JOIN nrs_bo_private.uf_routes b ON b.id=u.critic_route
 JOIN public.nrs_bo_periods p ON p.id=u.period_id JOIN public.nrs_bo_contracts c ON c.id=p.contract_id AND c.workspace_id=p.workspace_id
 WHERE g.period_id=u.period_id AND g.revoked_at IS NULL AND g.expires_at>now() AND a.lab=ANY(g.labs) AND b.lab=ANY(g.labs)
 AND a.revoked_at IS NULL AND b.revoked_at IS NULL AND c.authorized_until=u.authority_until AND c.authorized_by=u.authority_actor
 AND u.authority_hash=encode(sha256(convert_to(jsonb_build_object('ref',c.authorization_ref,'scope',c.scope,'hosted',p.hosted_consent_ref)::text,'UTF8')),'hex')
 ) THEN RAISE EXCEPTION 'current council authorization and review receipt required';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.uf_release_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nrs_uf_delivery_guard BEFORE INSERT ON public.nrs_bo_deliveries FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.uf_release_guard();
CREATE FUNCTION nrs_bo_private.uf_reserve(r nrs_bo_private.uf_routes) RETURNS int LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT greatest(1,ceil((r.max_input_tokens*r.input_microusd_per_token+r.max_output_tokens*r.output_microusd_per_token)/10000)::int)
$$;
-- Best evidence score first, then bounded total token cost; distinct model labs required for the council.
CREATE FUNCTION nrs_bo_private.uf_choose(w uuid,p_period uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('primary',a.id,'critic',b.id,'primary_model',a.model,'critic_model',b.model,'primary_reserve',nrs_bo_private.uf_reserve(a),'critic_reserve',nrs_bo_private.uf_reserve(b),'quality_floor_bps',least(a.quality_bps,b.quality_bps))
 FROM nrs_bo_private.uf_routes a JOIN nrs_bo_private.uf_routes b ON b.workspace_id=a.workspace_id AND b.lab<>a.lab AND b.model<>a.model
 JOIN public.nrs_uf_catalog ca ON ca.model=a.model AND ca.provider=a.provider AND ca.lab=a.lab
 JOIN public.nrs_uf_catalog cb ON cb.model=b.model AND cb.provider=b.provider AND cb.lab=b.lab
 WHERE a.workspace_id=w AND (p_period IS NULL OR EXISTS(SELECT 1 FROM nrs_bo_private.uf_period_grants g WHERE g.period_id=p_period AND g.revoked_at IS NULL AND g.expires_at>now() AND a.lab=ANY(g.labs) AND b.lab=ANY(g.labs))) AND a.role='draft' AND b.role='critic' AND a.revoked_at IS NULL AND b.revoked_at IS NULL AND a.qualified_until>now() AND b.qualified_until>now()
 ORDER BY least(a.quality_bps,b.quality_bps) DESC,nrs_bo_private.uf_reserve(a)+nrs_bo_private.uf_reserve(b),a.id,b.id LIMIT 1
$$;
CREATE FUNCTION nrs_bo_private.uf_current(j public.nrs_bo_frontier_jobs,u public.nrs_uf_councils) RETURNS bool LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(EXISTS(
 SELECT 1 FROM public.nrs_bo_periods p JOIN public.nrs_bo_contracts c ON c.id=p.contract_id AND c.workspace_id=p.workspace_id
 JOIN public.nrs_bo_tasks t ON t.id=j.task_id AND t.contract_id=c.id AND t.workspace_id=p.workspace_id
 JOIN public.nrs_workspaces w ON w.id=p.workspace_id
 JOIN nrs_bo_private.uf_control g ON g.id=1
 JOIN nrs_bo_private.uf_routes a ON a.id=u.primary_route AND a.workspace_id=w.id
 JOIN nrs_bo_private.uf_routes b ON b.id=u.critic_route AND b.workspace_id=w.id
 WHERE p.id=j.period_id AND p.id=u.period_id AND w.id=j.workspace_id AND w.id=u.workspace_id AND NOT w.paused
 AND g.enabled AND g.budget_verified_until>now() AND NOT EXISTS(SELECT 1 FROM nrs_bo_private.runtime_policy WHERE id=1 AND enabled)
 AND coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false)
 AND p.verified_live AND p.funding_state='funded' AND NOT p.frozen AND NOT p.disputed AND p.refund_cents=0
 AND p.observed_at>=now()-interval '5 minutes' AND current_date>=p.starts_on AND current_date<p.ends_on
 AND nrs_bo_private.contract_current(c) AND c.authorized_until=u.authority_until AND c.authorized_by=u.authority_actor
 AND u.authority_hash=encode(sha256(convert_to(jsonb_build_object('ref',c.authorization_ref,'scope',c.scope,'hosted',p.hosted_consent_ref)::text,'UTF8')),'hex')
 AND t.kind='response_draft' AND t.state='escalated' AND t.evidence_mode='model_not_qualified' AND t.kind=ANY(c.scope)
 AND u.input_hash=encode(sha256(convert_to(t.input::text,'UTF8')),'hex')
 AND EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=w.id AND m.user_id=j.created_by AND m.role IN ('owner','admin'))
 AND a.revoked_at IS NULL AND b.revoked_at IS NULL AND a.qualified_until>now() AND b.qualified_until>now()
 AND EXISTS(SELECT 1 FROM nrs_bo_private.uf_period_grants g WHERE g.period_id=p.id AND g.revoked_at IS NULL AND g.expires_at>now() AND a.lab=ANY(g.labs) AND b.lab=ANY(g.labs))
 AND u.lease_until>now() AND j.state='dispatched' AND j.fence=u.fence
 AND (SELECT coalesce(sum(CASE WHEN x.state IN ('dispatched','uncertain') THEN greatest(x.reserved_cents,x.charged_cents) ELSE x.charged_cents END),0) FROM public.nrs_bo_frontier_jobs x WHERE x.period_id=p.id)<=least(p.model_cap_cents,greatest(0,p.net_cents-p.other_reserve_cents))
 ),false)
$$;
CREATE FUNCTION nrs_bo_private.uf_claim(p_job uuid,p_period uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j public.nrs_bo_frontier_jobs%ROWTYPE;p public.nrs_bo_periods%ROWTYPE;c public.nrs_bo_contracts%ROWTYPE;t public.nrs_bo_tasks%ROWTYPE;u public.nrs_uf_councils%ROWTYPE;w uuid;choice jsonb;used bigint;cap int;reservation int;f uuid;
BEGIN
 SELECT workspace_id INTO w FROM public.nrs_bo_frontier_jobs WHERE id=p_job;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','missing job');END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','global stop');END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w AND NOT paused FOR UPDATE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','workspace pause');END IF;
 PERFORM 1 FROM nrs_bo_private.uf_control WHERE id=1 AND enabled AND budget_verified_until>now() FOR SHARE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','gateway budget and deployment unverified');END IF;
 PERFORM 1 FROM nrs_bo_private.runtime_policy WHERE id=1 AND NOT enabled FOR SHARE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','legacy worker must be disabled');END IF;
 SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=p_job AND period_id=p_period AND workspace_id=w AND state='queued' FOR UPDATE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','not queued');END IF;
 SELECT * INTO p FROM public.nrs_bo_periods WHERE id=p_period AND workspace_id=w FOR UPDATE;
 IF NOT FOUND OR p.frozen OR NOT p.verified_live OR p.funding_state<>'funded' OR p.disputed OR p.refund_cents<>0 OR p.observed_at IS NULL OR p.observed_at<now()-interval '5 minutes' OR current_date<p.starts_on OR current_date>=p.ends_on THEN RETURN jsonb_build_object('ok',false,'reason','fresh verified customer funds required');END IF;
 SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=p.contract_id AND workspace_id=w;
 SELECT * INTO t FROM public.nrs_bo_tasks WHERE id=j.task_id AND contract_id=c.id AND workspace_id=w;
 IF NOT FOUND OR NOT nrs_bo_private.contract_current(c) OR t.state<>'escalated' OR t.kind<>'response_draft' OR t.evidence_mode<>'model_not_qualified' OR NOT t.kind=ANY(c.scope) OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=w AND m.user_id=j.created_by AND m.role IN ('owner','admin')) THEN RETURN jsonb_build_object('ok',false,'reason','scope or manager no longer authorized');END IF;
 IF octet_length(t.input->>'brief') NOT BETWEEN 10 AND 1200 OR t.input->>'brief' ~* '(https?://|[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}|sk_(live|test)_|whsec_|sb_secret_|password[[:space:]]*:|api key[[:space:]]*:)' THEN RETURN jsonb_build_object('ok',false,'reason','non-sensitive bounded brief required');END IF;
 choice:=nrs_bo_private.uf_choose(w,p_period);IF choice IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','no two independently qualified frontier routes');END IF;
 reservation:=(choice->>'primary_reserve')::int+(choice->>'critic_reserve')::int;
 cap:=least(p.model_cap_cents,greatest(0,p.net_cents-p.other_reserve_cents));
 SELECT coalesce(sum(CASE WHEN state IN ('dispatched','uncertain') THEN greatest(reserved_cents,charged_cents) ELSE charged_cents END),0) INTO used FROM public.nrs_bo_frontier_jobs WHERE period_id=p.id;
 IF EXISTS(SELECT 1 FROM public.nrs_bo_frontier_jobs WHERE period_id=p.id AND state IN ('dispatched','uncertain')) THEN RETURN jsonb_build_object('ok',false,'reason','another unresolved dispatch');END IF;
 IF reservation+used>cap THEN RETURN jsonb_build_object('ok',false,'reason','insufficient unreserved customer-funded compute');END IF;
 f:=gen_random_uuid();
 UPDATE public.nrs_bo_frontier_jobs SET state='dispatched',reserved_cents=reservation,model_id=choice->>'primary_model',fence=f,dispatched_at=now() WHERE id=j.id;
 INSERT INTO public.nrs_uf_councils(job_id,workspace_id,period_id,fence,lease_until,authority_until,authority_actor,authority_hash,input_hash,primary_route,critic_route,primary_reserve_cents,critic_reserve_cents)
 VALUES(j.id,w,p.id,f,least(now()+interval '4 minutes',c.authorized_until),c.authorized_until,c.authorized_by,encode(sha256(convert_to(jsonb_build_object('ref',c.authorization_ref,'scope',c.scope,'hosted',p.hosted_consent_ref)::text,'UTF8')),'hex'),encode(sha256(convert_to(t.input::text,'UTF8')),'hex'),(choice->>'primary')::uuid,(choice->>'critic')::uuid,(choice->>'primary_reserve')::int,(choice->>'critic_reserve')::int);
 INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,evidence) VALUES(w,p.id,j.id,'job.dispatched',jsonb_build_object('runtime','universal_council','reservation_cents',reservation,'route',choice,'cap_cents',cap));
 RETURN jsonb_build_object('ok',true,'job_id',j.id,'period_id',p.id,'fence',f,'reserved_cents',reservation);
END $$;
CREATE FUNCTION nrs_bo_private.uf_start(p_job uuid,p_fence uuid,p_leg int,p_dispatch boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j public.nrs_bo_frontier_jobs%ROWTYPE;u public.nrs_uf_councils%ROWTYPE;r nrs_bo_private.uf_routes%ROWTYPE;brief text;draft jsonb;
BEGIN
 SELECT * INTO u FROM public.nrs_uf_councils WHERE job_id=p_job AND fence=p_fence;IF NOT FOUND OR p_leg IS NULL OR p_leg NOT IN (1,2) OR p_dispatch IS NULL THEN RETURN jsonb_build_object('ok',false);END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false);END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=u.workspace_id AND NOT paused FOR UPDATE;IF NOT FOUND THEN RETURN jsonb_build_object('ok',false);END IF;
 SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=p_job FOR UPDATE;
 PERFORM 1 FROM public.nrs_bo_periods WHERE id=j.period_id FOR SHARE;
 PERFORM 1 FROM nrs_bo_private.uf_control WHERE id=1 FOR SHARE;
 PERFORM 1 FROM nrs_bo_private.runtime_policy WHERE id=1 FOR SHARE;
 IF NOT nrs_bo_private.uf_current(j,u) OR EXISTS(SELECT 1 FROM public.nrs_uf_leg_starts WHERE job_id=p_job AND leg=p_leg) THEN RETURN jsonb_build_object('ok',false);END IF;
 IF p_leg=2 THEN
  SELECT result INTO draft FROM public.nrs_uf_leg_results WHERE job_id=p_job AND leg=1 AND charged_cents<=u.primary_reserve_cents;
  IF NOT FOUND OR draft IS NULL OR draft->'needs_review' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('ok',false);END IF;
 END IF;
 SELECT * INTO r FROM nrs_bo_private.uf_routes WHERE id=CASE p_leg WHEN 1 THEN u.primary_route ELSE u.critic_route END FOR SHARE;
 IF NOT FOUND OR r.revoked_at IS NOT NULL OR r.qualified_until<=now() THEN RETURN jsonb_build_object('ok',false);END IF;
 SELECT input->>'brief' INTO brief FROM public.nrs_bo_tasks WHERE id=j.task_id;
 IF p_dispatch THEN INSERT INTO public.nrs_uf_leg_starts(job_id,leg) VALUES(p_job,p_leg);END IF;
 RETURN jsonb_build_object('ok',true,'job_id',p_job,'leg',p_leg,'model',r.model,'provider',r.provider,'input_limit',r.max_input_tokens,'output_limit',r.max_output_tokens,'input_microusd',r.input_microusd_per_token,'output_microusd',r.output_microusd_per_token,'reserve_cents',nrs_bo_private.uf_reserve(r),'brief',brief,'draft',draft);
END $$;
CREATE FUNCTION nrs_bo_private.uf_record(p_job uuid,p_fence uuid,p_leg int,p_generation text,p_cost int,p_result jsonb) RETURNS bool LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u public.nrs_uf_councils%ROWTYPE;j public.nrs_bo_frontier_jobs%ROWTYPE;old public.nrs_uf_leg_results%ROWTYPE;
BEGIN
 SELECT * INTO u FROM public.nrs_uf_councils WHERE job_id=p_job AND fence=p_fence;IF NOT FOUND THEN RAISE EXCEPTION 'invalid fence';END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=u.workspace_id FOR UPDATE;
 SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=p_job AND state='dispatched' AND fence=p_fence FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'dispatch no longer open';END IF;
 SELECT * INTO old FROM public.nrs_uf_leg_results WHERE job_id=p_job AND leg=p_leg;
 IF FOUND THEN IF old.generation_id=p_generation AND old.charged_cents=p_cost AND old.result IS NOT DISTINCT FROM p_result THEN RETURN true;END IF;RAISE EXCEPTION 'conflicting generation receipt';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.nrs_uf_leg_starts WHERE job_id=p_job AND leg=p_leg) OR p_cost IS NULL OR p_cost<0 OR p_cost>1000000 OR p_generation IS NULL OR char_length(p_generation) NOT BETWEEN 3 AND 200 OR EXISTS(SELECT 1 FROM public.nrs_bo_frontier_jobs WHERE provider_generation_id=p_generation) THEN RAISE EXCEPTION 'valid reconciled generation required';END IF;
 IF p_result IS NOT NULL AND (jsonb_typeof(p_result) IS DISTINCT FROM 'object' OR (p_leg=1 AND (p_result-ARRAY['draft','needs_review','review_reason']<>'{}'::jsonb OR jsonb_typeof(p_result->'draft') IS DISTINCT FROM 'string' OR char_length(btrim(p_result->>'draft')) NOT BETWEEN 1 AND 2000 OR p_result->'needs_review' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p_result->'review_reason') IS DISTINCT FROM 'string' OR char_length(btrim(p_result->>'review_reason')) NOT BETWEEN 5 AND 500)) OR (p_leg=2 AND (p_result-ARRAY['verdict','reason']<>'{}'::jsonb OR coalesce(p_result->>'verdict','') NOT IN ('agree','disagree') OR jsonb_typeof(p_result->'reason') IS DISTINCT FROM 'string' OR char_length(btrim(p_result->>'reason')) NOT BETWEEN 5 AND 500))) THEN RAISE EXCEPTION 'invalid bounded council output';END IF;
 INSERT INTO public.nrs_uf_leg_results(job_id,leg,generation_id,charged_cents,result) VALUES(p_job,p_leg,p_generation,p_cost,p_result);
 RETURN true;
END $$;
CREATE FUNCTION nrs_bo_private.uf_settle(p_job uuid,p_fence uuid,p_expired bool DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u public.nrs_uf_councils%ROWTYPE;j public.nrs_bo_frontier_jobs%ROWTYPE;a public.nrs_uf_leg_results%ROWTYPE;b public.nrs_uf_leg_results%ROWTYPE;old public.nrs_uf_settlements%ROWTYPE;cost int;st text;reason text;unresolved bool;
BEGIN
 SELECT * INTO u FROM public.nrs_uf_councils WHERE job_id=p_job AND fence=p_fence;IF NOT FOUND THEN RAISE EXCEPTION 'invalid fence';END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=u.workspace_id FOR UPDATE;
 SELECT * INTO j FROM public.nrs_bo_frontier_jobs WHERE id=p_job FOR UPDATE;
 SELECT * INTO old FROM public.nrs_uf_settlements WHERE job_id=p_job;IF FOUND THEN RETURN jsonb_build_object('state',old.state,'charged_cents',old.charged_cents,'reason',old.reason);END IF;
 IF j.state<>'dispatched' OR j.fence<>p_fence THEN RAISE EXCEPTION 'dispatch unavailable';END IF;
 PERFORM 1 FROM public.nrs_bo_periods WHERE id=j.period_id FOR UPDATE;
 SELECT * INTO a FROM public.nrs_uf_leg_results WHERE job_id=p_job AND leg=1;SELECT * INTO b FROM public.nrs_uf_leg_results WHERE job_id=p_job AND leg=2;
 cost:=coalesce(a.charged_cents,0)+coalesce(b.charged_cents,0);
 unresolved:=EXISTS(SELECT 1 FROM public.nrs_uf_leg_starts s WHERE s.job_id=p_job AND NOT EXISTS(SELECT 1 FROM public.nrs_uf_leg_results r WHERE r.job_id=s.job_id AND r.leg=s.leg));
 IF unresolved THEN st:='uncertain';reason:=CASE WHEN p_expired THEN 'lease_expired' ELSE 'unresolved_attempt' END;
 ELSIF coalesce(a.charged_cents,0)>u.primary_reserve_cents OR coalesce(b.charged_cents,0)>u.critic_reserve_cents THEN st:='blocked';reason:='provider_cost_overrun';
 ELSIF a.job_id IS NULL THEN st:='blocked';reason:='no_dispatch';
 ELSIF NOT nrs_bo_private.uf_current(j,u) THEN st:='blocked';reason:='authority_changed';
 ELSIF a.result IS NOT NULL AND b.result->>'verdict'='agree' THEN st:='review';reason:='council_agreed';
 ELSE st:='blocked';reason:='council_disagreed';END IF;
 IF st='uncertain' OR reason='provider_cost_overrun' THEN UPDATE public.nrs_bo_periods SET frozen=true,funding_reason='Universal frontier reconciliation required' WHERE id=j.period_id;END IF;
 INSERT INTO public.nrs_uf_settlements(job_id,state,charged_cents,reason) VALUES(p_job,st,cost,reason);
 UPDATE public.nrs_bo_frontier_jobs SET state=st,charged_cents=cost,provider_generation_id=a.generation_id,result=CASE WHEN st='review' THEN a.result ELSE NULL END,finished_at=now() WHERE id=p_job;
 INSERT INTO public.nrs_bo_intel_receipts(workspace_id,period_id,job_id,kind,evidence) VALUES(j.workspace_id,j.period_id,j.id,CASE WHEN st='uncertain' THEN 'job.uncertain' ELSE 'job.finished' END,jsonb_build_object('runtime','universal_council','state',st,'reason',reason,'charged_cents',cost,'reserved_cents',j.reserved_cents));
 RETURN jsonb_build_object('state',st,'charged_cents',cost,'reason',reason);
END $$;
-- Existing single-model finish must never settle a council or bypass its receipts.
CREATE FUNCTION nrs_bo_private.uf_ledger_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF OLD.state='dispatched' AND NEW.state<>'dispatched' AND EXISTS(SELECT 1 FROM public.nrs_uf_councils WHERE job_id=OLD.id) AND NOT EXISTS(SELECT 1 FROM public.nrs_uf_settlements s WHERE s.job_id=OLD.id AND s.state=NEW.state AND s.charged_cents=NEW.charged_cents) THEN RAISE EXCEPTION 'council settlement required';END IF;
 IF NEW.provider_generation_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.nrs_uf_leg_results r WHERE r.generation_id=NEW.provider_generation_id AND r.job_id<>NEW.id) THEN RAISE EXCEPTION 'generation already accounted for';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nrs_uf_ledger_guard BEFORE UPDATE ON public.nrs_bo_frontier_jobs FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.uf_ledger_guard();
CREATE FUNCTION nrs_bo_private.uf_watchdog() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x record;n int:=0;BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,6) THEN RETURN jsonb_build_object('busy',true,'settled',0);END IF;
 FOR x IN SELECT u.job_id,u.fence FROM public.nrs_uf_councils u JOIN public.nrs_bo_frontier_jobs j ON j.id=u.job_id WHERE j.state='dispatched' AND u.lease_until<=now() AND NOT EXISTS(SELECT 1 FROM public.nrs_uf_settlements WHERE job_id=u.job_id) ORDER BY u.lease_until LIMIT 10 LOOP
  PERFORM nrs_bo_private.uf_settle(x.job_id,x.fence,true);n:=n+1;
 END LOOP;RETURN jsonb_build_object('settled',n,'model_calls',0,'spend_cents',0);
END $$;
CREATE FUNCTION nrs_bo_private.uf_candidates(p_limit int) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT j.id job_id,j.period_id FROM public.nrs_bo_frontier_jobs j JOIN public.nrs_bo_periods p ON p.id=j.period_id JOIN public.nrs_workspaces w ON w.id=j.workspace_id WHERE j.state='queued' AND NOT w.paused AND NOT p.frozen AND EXISTS(SELECT 1 FROM nrs_bo_private.uf_control WHERE id=1 AND enabled AND budget_verified_until>now()) AND NOT EXISTS(SELECT 1 FROM nrs_bo_private.runtime_policy WHERE id=1 AND enabled) AND nrs_bo_private.uf_choose(w.id,p.id) IS NOT NULL ORDER BY j.created_at,j.id LIMIT greatest(1,least(coalesce(p_limit,1),3)))x
$$;
CREATE FUNCTION nrs_bo_private.uf_snapshot(w uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();v jsonb:=NULL;ws jsonb;BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO ws FROM (SELECT w.id,w.name FROM public.nrs_workspaces w JOIN public.nrs_memberships m ON m.workspace_id=w.id WHERE m.user_id=u AND m.role IN ('owner','admin') ORDER BY w.name LIMIT 100)x;
 IF w IS NOT NULL THEN PERFORM public.nrs_require_manager(w);
  SELECT jsonb_build_object('qualified_routes',(SELECT count(*) FROM nrs_bo_private.uf_routes WHERE workspace_id=w AND revoked_at IS NULL AND qualified_until>now()),'route_plan',nrs_bo_private.uf_choose(w),'authorized_periods',(SELECT count(*) FROM nrs_bo_private.uf_period_grants g JOIN public.nrs_bo_periods p ON p.id=g.period_id WHERE p.workspace_id=w AND g.revoked_at IS NULL AND g.expires_at>now()),'gateway_enabled',(SELECT enabled AND budget_verified_until>now() FROM nrs_bo_private.uf_control WHERE id=1),'legacy_enabled',(SELECT enabled FROM nrs_bo_private.runtime_policy WHERE id=1),
   'current_funded_headroom_cents',(SELECT coalesce(sum(greatest(0,least(p.model_cap_cents,greatest(0,p.net_cents-p.other_reserve_cents))-(SELECT coalesce(sum(CASE WHEN j.state IN ('dispatched','uncertain') THEN greatest(j.reserved_cents,j.charged_cents) ELSE j.charged_cents END),0) FROM public.nrs_bo_frontier_jobs j WHERE j.period_id=p.id))),0) FROM public.nrs_bo_periods p WHERE p.workspace_id=w AND p.verified_live AND p.funding_state='funded' AND NOT p.frozen AND NOT p.disputed AND p.refund_cents=0 AND p.observed_at>=now()-interval '5 minutes' AND current_date>=p.starts_on AND current_date<p.ends_on),
   'queued_jobs',(SELECT count(*) FROM public.nrs_bo_frontier_jobs WHERE workspace_id=w AND state='queued'),'council_runs',(SELECT count(*) FROM public.nrs_uf_councils WHERE workspace_id=w),'review_ready',(SELECT count(*) FROM public.nrs_uf_councils c JOIN public.nrs_uf_settlements s ON s.job_id=c.job_id WHERE c.workspace_id=w AND s.state='review'),'uncertain',(SELECT count(*) FROM public.nrs_uf_councils c JOIN public.nrs_uf_settlements s ON s.job_id=c.job_id WHERE c.workspace_id=w AND s.state='uncertain'),'recorded_council_cost_cents',(SELECT coalesce(sum(j.charged_cents),0) FROM public.nrs_bo_frontier_jobs j JOIN public.nrs_uf_councils c ON c.job_id=j.id WHERE j.workspace_id=w),'latest',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (SELECT c.job_id,c.created_at,c.lease_until,j.state,j.reserved_cents,j.charged_cents,s.reason FROM public.nrs_uf_councils c JOIN public.nrs_bo_frontier_jobs j ON j.id=c.job_id LEFT JOIN public.nrs_uf_settlements s ON s.job_id=c.job_id WHERE c.workspace_id=w ORDER BY c.created_at DESC LIMIT 20)x),'profit_verified',false) INTO v;
 END IF;
 RETURN jsonb_build_object('workspaces',ws,'detail',v,'catalog',(SELECT jsonb_agg(to_jsonb(c) ORDER BY lab) FROM public.nrs_uf_catalog c),'scope','text_only_review_draft_pilot','commercial_release',false);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.uf_reserve(nrs_bo_private.uf_routes),nrs_bo_private.uf_choose(uuid,uuid),nrs_bo_private.uf_current(public.nrs_bo_frontier_jobs,public.nrs_uf_councils),nrs_bo_private.uf_claim(uuid,uuid),nrs_bo_private.uf_start(uuid,uuid,int,bool),nrs_bo_private.uf_record(uuid,uuid,int,text,int,jsonb),nrs_bo_private.uf_settle(uuid,uuid,bool),nrs_bo_private.uf_ledger_guard(),nrs_bo_private.uf_watchdog(),nrs_bo_private.uf_candidates(int),nrs_bo_private.uf_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.uf_claim(uuid,uuid),nrs_bo_private.uf_start(uuid,uuid,int,bool),nrs_bo_private.uf_record(uuid,uuid,int,text,int,jsonb),nrs_bo_private.uf_settle(uuid,uuid,bool),nrs_bo_private.uf_candidates(int) TO service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.uf_snapshot(uuid) TO authenticated;
CREATE FUNCTION public.nrs_uf_claim(p_job uuid,p_period uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.uf_claim(p_job,p_period) $$;
CREATE FUNCTION public.nrs_uf_start(p_job uuid,p_fence uuid,p_leg int,p_dispatch boolean) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.uf_start(p_job,p_fence,p_leg,p_dispatch) $$;
CREATE FUNCTION public.nrs_uf_record(p_job uuid,p_fence uuid,p_leg int,p_generation text,p_cost int,p_result jsonb) RETURNS bool LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.uf_record(p_job,p_fence,p_leg,p_generation,p_cost,p_result) $$;
CREATE FUNCTION public.nrs_uf_settle(p_job uuid,p_fence uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.uf_settle(p_job,p_fence,false) $$;
CREATE FUNCTION public.nrs_uf_candidates(p_limit int DEFAULT 1) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.uf_candidates(p_limit) $$;
CREATE FUNCTION public.nrs_uf_snapshot(w uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.uf_snapshot(w) $$;
REVOKE ALL ON FUNCTION public.nrs_uf_claim(uuid,uuid),public.nrs_uf_start(uuid,uuid,int,bool),public.nrs_uf_record(uuid,uuid,int,text,int,jsonb),public.nrs_uf_settle(uuid,uuid),public.nrs_uf_candidates(int),public.nrs_uf_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_uf_claim(uuid,uuid),public.nrs_uf_start(uuid,uuid,int,bool),public.nrs_uf_record(uuid,uuid,int,text,int,jsonb),public.nrs_uf_settle(uuid,uuid),public.nrs_uf_candidates(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.nrs_uf_snapshot(uuid) TO authenticated;
DO $$ BEGIN IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN PERFORM cron.schedule('nrs-universal-frontier-watchdog','*/5 * * * *','SELECT nrs_bo_private.uf_watchdog();');END IF;END $$;
