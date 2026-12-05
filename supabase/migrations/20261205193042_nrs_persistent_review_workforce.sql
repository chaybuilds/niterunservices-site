-- Persistent, zero-spend review workforce. Additive NRS-only schema.
-- No model calls, emails, orders, charges or provider dispatch. Scheduler registration is separate.
CREATE SCHEMA IF NOT EXISTS nrs_runtime;
REVOKE ALL ON SCHEMA nrs_runtime FROM PUBLIC, anon, authenticated;

CREATE TABLE public.nrs_review_missions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 objective_id uuid NOT NULL REFERENCES public.nrs_objectives(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK (kind IN ('sales.review','fulfillment.review','finance.review','intelligence.review')),
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused','cancelled','completed','expired','revoked')),
 interval_minutes integer NOT NULL CHECK (interval_minutes BETWEEN 15 AND 1440),
 max_runs integer NOT NULL CHECK (max_runs BETWEEN 1 AND 24),
 completed_runs integer NOT NULL DEFAULT 0 CHECK (completed_runs BETWEEN 0 AND max_runs),
 created_at timestamptz NOT NULL DEFAULT now(),
 next_due_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now()+interval '7 days'),
 UNIQUE(workspace_id,kind)
);
CREATE INDEX nrs_review_missions_due ON public.nrs_review_missions(next_due_at,id) WHERE state='active';

CREATE TABLE public.nrs_review_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 mission_id uuid NOT NULL REFERENCES public.nrs_review_missions(id) ON DELETE RESTRICT,
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 sequence integer NOT NULL CHECK(sequence BETWEEN 1 AND 24),
 kind text NOT NULL CHECK(kind IN ('sales.review','fulfillment.review','finance.review','intelligence.review')),
 observed_at timestamptz NOT NULL DEFAULT now(),
 observations jsonb NOT NULL,
 recommendation text NOT NULL,
 evidence_mode text NOT NULL DEFAULT 'database_observations' CHECK(evidence_mode='database_observations'),
 external_actions integer NOT NULL DEFAULT 0 CHECK(external_actions=0),
 spend_cents integer NOT NULL DEFAULT 0 CHECK(spend_cents=0),
 UNIQUE(mission_id,sequence)
);
CREATE INDEX nrs_review_receipts_ws ON public.nrs_review_receipts(workspace_id,observed_at DESC);
CREATE TRIGGER nrs_review_receipts_append_only BEFORE UPDATE OR DELETE ON public.nrs_review_receipts
 FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();

ALTER TABLE public.nrs_review_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_review_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_review_missions, public.nrs_review_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.nrs_review_missions, public.nrs_review_receipts TO authenticated;
GRANT INSERT(workspace_id,objective_id,kind,interval_minutes,max_runs), UPDATE(state) ON public.nrs_review_missions TO authenticated;
CREATE POLICY nrs_review_missions_read ON public.nrs_review_missions FOR SELECT TO authenticated
 USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_review_receipts_read ON public.nrs_review_receipts FOR SELECT TO authenticated
 USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_review_missions_insert ON public.nrs_review_missions FOR INSERT TO authenticated
 WITH CHECK (
  created_by=(select auth.uid()) AND public.nrs_role(workspace_id) IN ('owner','admin')
  AND EXISTS (SELECT 1 FROM public.nrs_workspaces w WHERE w.id=workspace_id AND NOT w.paused)
  AND EXISTS (SELECT 1 FROM public.nrs_controls c WHERE c.id=1 AND c.global_execution_enabled)
  AND EXISTS (SELECT 1 FROM public.nrs_objectives o JOIN public.nrs_service_instances i ON i.id=o.instance_id
   WHERE o.id=objective_id AND o.workspace_id=nrs_review_missions.workspace_id AND i.workspace_id=o.workspace_id AND o.status='active' AND i.status='active')
 );
CREATE POLICY nrs_review_missions_update ON public.nrs_review_missions FOR UPDATE TO authenticated
 USING (public.nrs_role(workspace_id) IN ('owner','admin') AND state IN ('active','paused'))
 WITH CHECK (public.nrs_role(workspace_id) IN ('owner','admin') AND state IN ('active','paused','cancelled'));

-- Invoker RPCs rely on column grants + RLS. No caller can set receipt or scheduling counters.
CREATE FUNCTION public.nrs_schedule_review(p_workspace uuid,p_objective uuid,p_kind text,p_interval integer,p_max_runs integer)
 RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='28000'; END IF;
 INSERT INTO public.nrs_review_missions(workspace_id,objective_id,kind,interval_minutes,max_runs)
 VALUES(p_workspace,p_objective,p_kind,p_interval,p_max_runs) RETURNING id INTO v_id;
 RETURN v_id;
END $$;
CREATE FUNCTION public.nrs_control_review(p_mission uuid,p_state text)
 RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_state NOT IN ('active','paused','cancelled') THEN RAISE EXCEPTION 'invalid state' USING ERRCODE='22023'; END IF;
 UPDATE public.nrs_review_missions SET state=p_state WHERE id=p_mission AND state IN ('active','paused');
 IF NOT FOUND THEN RAISE EXCEPTION 'mission unavailable' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.nrs_schedule_review(uuid,uuid,text,integer,integer), public.nrs_control_review(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_schedule_review(uuid,uuid,text,integer,integer), public.nrs_control_review(uuid,text) TO authenticated;

-- Server-only transactional tick. One job per kind per workspace; max 8 per tick, 24 receipts per mission.
-- All reviews are workspace-scoped; objective is a revocable authorization anchor, not a forecast.
CREATE FUNCTION nrs_runtime.review_tick()
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE m record; v_seq integer; v_obs jsonb; v_rec text; v_done integer:=0; v_revoked integer:=0; v_expired integer:=0; v_now timestamptz:=now(); v_enabled boolean;
BEGIN
 SELECT global_execution_enabled INTO v_enabled FROM public.nrs_controls WHERE id=1 FOR SHARE;
 IF v_enabled IS DISTINCT FROM true THEN RETURN jsonb_build_object('processed',0,'stopped',true); END IF;
 FOR m IN SELECT r.* FROM public.nrs_review_missions r JOIN public.nrs_workspaces w ON w.id=r.workspace_id
  WHERE r.state='active' AND r.next_due_at<=v_now AND NOT w.paused
  ORDER BY r.next_due_at,r.id LIMIT 8 FOR UPDATE OF r SKIP LOCKED
 LOOP
  -- Serialize the decision with changes to current delegation and execution controls.
  PERFORM 1 FROM public.nrs_workspaces WHERE id=m.workspace_id AND NOT paused FOR SHARE;
  IF NOT FOUND THEN CONTINUE; END IF;
  IF m.expires_at<=v_now OR m.completed_runs>=m.max_runs THEN
   UPDATE public.nrs_review_missions SET state=CASE WHEN m.completed_runs>=m.max_runs THEN 'completed' ELSE 'expired' END WHERE id=m.id;
   v_expired:=v_expired+1; CONTINUE;
  END IF;
  PERFORM 1 FROM public.nrs_memberships WHERE workspace_id=m.workspace_id AND user_id=m.created_by AND role IN ('owner','admin') FOR SHARE;
  IF NOT FOUND THEN UPDATE public.nrs_review_missions SET state='revoked' WHERE id=m.id;v_revoked:=v_revoked+1;CONTINUE;END IF;
  PERFORM 1 FROM public.nrs_objectives o JOIN public.nrs_service_instances i ON i.id=o.instance_id
   WHERE o.id=m.objective_id AND o.workspace_id=m.workspace_id AND i.workspace_id=m.workspace_id AND o.status='active' AND i.status='active' FOR SHARE OF o,i;
  IF NOT FOUND THEN UPDATE public.nrs_review_missions SET state='revoked' WHERE id=m.id;v_revoked:=v_revoked+1;CONTINUE;END IF;
  IF m.kind='sales.review' THEN
   SELECT jsonb_build_object('prospect_records',count(*),'unreviewed',count(*) FILTER(WHERE status='new'),'qualified',count(*) FILTER(WHERE status='qualified'),
    'pending_drafts',(SELECT count(*) FROM public.nrs_approvals a WHERE a.workspace_id=m.workspace_id AND a.status='pending'),
    'approved_drafts',(SELECT count(*) FROM public.nrs_approvals a WHERE a.workspace_id=m.workspace_id AND a.status='approved'))
    INTO v_obs FROM public.nrs_opportunities WHERE workspace_id=m.workspace_id;
   v_rec:=CASE WHEN (v_obs->>'pending_drafts')::integer>0 THEN 'Review outreach drafts; approval is not sending.'
    WHEN (v_obs->>'unreviewed')::integer>0 THEN 'Review prospect evidence and qualify commercial fit.'
    ELSE 'Review research objectives and confirm actual buyer intent.' END;
  ELSIF m.kind='fulfillment.review' THEN
   SELECT jsonb_build_object('orders',count(*),'requested',count(*) FILTER(WHERE status='requested'),'producing',count(*) FILTER(WHERE status='producing'),
    'failed',count(*) FILTER(WHERE status='failed'),'delivered',count(*) FILTER(WHERE status='delivered' AND deliverable_id IS NOT NULL))
    INTO v_obs FROM public.nrs_orders WHERE workspace_id=m.workspace_id;
   v_rec:=CASE WHEN (v_obs->>'failed')::integer>0 THEN 'Inspect failed orders and verify retry authorization.'
    WHEN (v_obs->>'requested')::integer>0 THEN 'Review requested orders and fulfillment readiness.'
    ELSE 'Review delivery evidence and customer acceptance.' END;
  ELSIF m.kind='finance.review' THEN
   SELECT jsonb_build_object('verified_revenue_cents',coalesce(sum(amount_cents) FILTER(WHERE verification='verified' AND kind IN ('revenue','commission_income')),0),
    'verified_refunds_cents',coalesce(sum(amount_cents) FILTER(WHERE verification='verified' AND kind='refund'),0),
    'reported_revenue_cents',coalesce(sum(amount_cents) FILTER(WHERE verification='reported' AND kind IN ('revenue','commission_income')),0),
    'reported_refunds_cents',coalesce(sum(amount_cents) FILTER(WHERE verification='reported' AND kind='refund'),0),
    'verified_expenses_cents',coalesce(sum(amount_cents) FILTER(WHERE verification='verified' AND kind IN ('expense','wholesale_cost')),0))
    INTO v_obs FROM public.nrs_financial_entries WHERE workspace_id=m.workspace_id;
   v_rec:='Reconcile reported amounts against verified receipts and refunds; totals are not payouts or guaranteed profit.';
  ELSE
   SELECT jsonb_build_object('active_offerings', (SELECT count(*) FROM public.nrs_offerings WHERE workspace_id=m.workspace_id AND active),
    'open_proposals',(SELECT count(*) FROM public.nrs_proposals WHERE workspace_id=m.workspace_id AND status='proposed'),
    'completed_research',(SELECT count(*) FROM public.nrs_workflow_runs WHERE workspace_id=m.workspace_id AND state='succeeded'),
    'verified_entries',(SELECT count(*) FROM public.nrs_financial_entries WHERE workspace_id=m.workspace_id AND verification='verified')) INTO v_obs;
   v_rec:='Review measured outcomes and available capabilities before approving a new commercial experiment.';
  END IF;
  v_seq:=m.completed_runs+1;
  INSERT INTO public.nrs_review_receipts(mission_id,workspace_id,sequence,kind,observations,recommendation)
   VALUES(m.id,m.workspace_id,v_seq,m.kind,v_obs,v_rec);
  UPDATE public.nrs_review_missions SET completed_runs=v_seq,
   state=CASE WHEN v_seq>=m.max_runs THEN 'completed' ELSE 'active' END,
   next_due_at=v_now+make_interval(mins=>m.interval_minutes) WHERE id=m.id;
  v_done:=v_done+1;
 END LOOP;
 RETURN jsonb_build_object('processed',v_done,'revoked',v_revoked,'expired',v_expired,'stopped',false,'external_actions',0,'spend_cents',0);
END $$;
REVOKE ALL ON FUNCTION nrs_runtime.review_tick() FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION nrs_runtime.review_tick() IS 'Owner-only scheduled internal review; no external actions, model usage, payment, or order creation.';
