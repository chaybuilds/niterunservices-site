-- v4.2: a retried discovery task resumes its own queued run (fresh claim token) instead of being blocked by it;
-- personalization is re-planned after an audit refreshes the draft.
CREATE OR REPLACE FUNCTION public.nrs_exec_request_run(p_task uuid, p_objective uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; o record; r record; g record; k text := 'task_' || replace(p_task::text,'-','');
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'task_not_running'); END IF;
  SELECT * INTO o FROM public.nrs_objectives WHERE id = p_objective AND workspace_id = t.workspace_id AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'objective_inactive'); END IF;
  SELECT * INTO g FROM public.nrs_executive_grants WHERE id = t.grant_id;
  SELECT * INTO r FROM public.nrs_workflow_runs WHERE workspace_id = t.workspace_id AND idempotency_key = k;
  IF FOUND THEN
    IF r.state = 'queued' THEN RETURN jsonb_build_object('ok', true, 'run_id', r.id, 'claim_token', public.nrs_new_token(r.id), 'resumed', true); END IF;
    IF r.state = 'running' THEN RETURN jsonb_build_object('ok', false, 'reason', 'run_in_progress'); END IF;
    RETURN jsonb_build_object('ok', true, 'run_id', r.id, 'already', r.state);
  END IF;
  IF EXISTS (SELECT 1 FROM public.nrs_workflow_runs WHERE objective_id = o.id AND state IN ('queued','running') AND created_at > now() - interval '30 minutes') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'run_in_progress'); END IF;
  IF (SELECT count(*) FROM public.nrs_workflow_runs WHERE workspace_id = t.workspace_id AND created_at > now() - interval '24 hours') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'daily_run_limit'); END IF;
  INSERT INTO public.nrs_workflow_runs(workspace_id, objective_id, workflow_key, idempotency_key, requested_by)
  VALUES (t.workspace_id, o.id, 'acquisition.discover_v1', k, g.granted_by) RETURNING * INTO r;
  PERFORM public.nrs_audit(t.workspace_id, 'system', NULL, 'run.requested', 'workflow_run', r.id::text, 'AI executive (persistent authorization)', 'grant:' || g.id);
  RETURN jsonb_build_object('ok', true, 'run_id', r.id, 'claim_token', public.nrs_new_token(r.id));
END $$;
REVOKE ALL ON FUNCTION public.nrs_exec_request_run(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_exec_request_run(uuid,uuid) TO service_role;

-- Planner: personalization key includes the audit that last refreshed the draft, so a new audit gets a new rewrite.
CREATE OR REPLACE FUNCTION public.nrs_executive_plan(p_ws uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g record; n integer := 0; today text := to_char(now() AT TIME ZONE 'utc','YYYYMMDD'); o record; op record; a record; used integer;
BEGIN
  SELECT * INTO g FROM public.nrs_executive_grants WHERE workspace_id = p_ws AND status = 'active';
  IF NOT FOUND THEN RETURN 0; END IF;
  IF g.expires_at <= now() THEN UPDATE public.nrs_executive_grants SET status = 'expired' WHERE id = g.id; RETURN 0; END IF;
  IF (SELECT paused FROM public.nrs_workspaces WHERE id = p_ws) OR NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RETURN 0; END IF;
  SELECT count(*) INTO used FROM public.nrs_tasks WHERE workspace_id = p_ws AND assignee = 'system' AND created_at > now() - interval '24 hours';
  IF 'research.discover' = ANY(g.scopes) THEN
    FOR o IN SELECT ob.* FROM public.nrs_objectives ob JOIN public.nrs_service_instances i ON i.id = ob.instance_id
              WHERE ob.workspace_id = p_ws AND ob.status = 'active' AND i.status = 'active'
                AND NOT EXISTS (SELECT 1 FROM public.nrs_workflow_runs r WHERE r.objective_id = ob.id AND r.state = 'succeeded' AND r.created_at > now() - make_interval(hours => g.cadence_hours)) LOOP
      EXIT WHEN used >= g.daily_task_cap;
      IF public.nrs_enqueue(p_ws, g.id, 'system', 'Research', 'research.discover', 'Discover prospects: ' || o.title, jsonb_build_object('objective_id', o.id), 'disc:' || o.id || ':' || today) THEN n := n + 1; used := used + 1; END IF;
    END LOOP;
  END IF;
  IF 'production.audit' = ANY(g.scopes) THEN
    FOR op IN SELECT x.* FROM public.nrs_opportunities x WHERE x.workspace_id = p_ws AND x.website_verified AND x.status IN ('new','qualified')
               AND NOT EXISTS (SELECT 1 FROM public.nrs_orders r WHERE r.opportunity_id = x.id AND r.item_id = 'website-audit')
               ORDER BY x.score DESC, x.name LIMIT 3 LOOP
      EXIT WHEN used >= g.daily_task_cap;
      IF public.nrs_enqueue(p_ws, g.id, 'system', 'Production', 'production.audit', 'Audit website: ' || op.name, jsonb_build_object('opportunity_id', op.id), 'audit:' || op.id) THEN n := n + 1; used := used + 1; END IF;
    END LOOP;
  END IF;
  IF 'intelligence.proposals' = ANY(g.scopes) AND used < g.daily_task_cap THEN
    IF public.nrs_enqueue(p_ws, g.id, 'system', 'Intelligence', 'intelligence.proposals', 'Daily economic review', '{}'::jsonb, 'intel:' || today) THEN n := n + 1; used := used + 1; END IF;
  END IF;
  IF 'sales.personalize' = ANY(g.scopes) THEN
    FOR a IN SELECT ap.* FROM public.nrs_approvals ap WHERE ap.workspace_id = p_ws AND ap.status = 'pending' AND NOT (ap.payload ? 'personalized') LIMIT 3 LOOP
      EXIT WHEN used >= g.daily_task_cap;
      IF public.nrs_enqueue(p_ws, g.id, 'system', 'Sales', 'sales.personalize', 'Personalize outreach draft', jsonb_build_object('approval_id', a.id),
           'pers:' || a.id || ':' || COALESCE(a.payload->>'audit_order_id','none')) THEN n := n + 1; used := used + 1; END IF;
    END LOOP;
  END IF;
  IF 'sales.followups' = ANY(g.scopes) THEN
    FOR a IN SELECT ap.*, x.name FROM public.nrs_approvals ap JOIN public.nrs_opportunities x ON x.id = ap.opportunity_id
              WHERE ap.workspace_id = p_ws AND ap.status = 'approved' AND ap.decided_at < now() - interval '3 days'
                AND NOT EXISTS (SELECT 1 FROM public.nrs_conversations c WHERE c.opportunity_id = ap.opportunity_id AND c.occurred_at > ap.decided_at) LOOP
      IF public.nrs_enqueue(p_ws, g.id, 'owner', 'Sales', 'sales.followup_reminder', 'Follow up with ' || a.name, jsonb_build_object('opportunity_id', a.opportunity_id), 'fu:' || a.id) THEN n := n + 1; END IF;
    END LOOP;
  END IF;
  IF n > 0 THEN PERFORM public.nrs_audit(p_ws, 'system', NULL, 'executive.planned', 'workspace', p_ws::text, n || ' task(s) planned', 'grant:' || g.id); END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.nrs_executive_plan(uuid) FROM PUBLIC, anon, authenticated;
