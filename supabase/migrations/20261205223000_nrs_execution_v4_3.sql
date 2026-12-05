-- v4.3: each executive attempt gets its own discovery run; stale queued runs from earlier attempts are cancelled.
CREATE OR REPLACE FUNCTION public.nrs_exec_request_run(p_task uuid, p_objective uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; o record; r record; g record; base text := 'task_' || replace(p_task::text,'-',''); k text;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'task_not_running'); END IF;
  k := base || '_' || t.attempts;
  SELECT * INTO o FROM public.nrs_objectives WHERE id = p_objective AND workspace_id = t.workspace_id AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'objective_inactive'); END IF;
  SELECT * INTO g FROM public.nrs_executive_grants WHERE id = t.grant_id;
  UPDATE public.nrs_workflow_runs SET state = 'cancelled', error = 'superseded by a later executive attempt', finished_at = now()
   WHERE workspace_id = t.workspace_id AND idempotency_key LIKE base || '%' AND idempotency_key <> k AND state = 'queued';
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
  PERFORM public.nrs_audit(t.workspace_id, 'system', NULL, 'run.requested', 'workflow_run', r.id::text, 'AI executive (persistent authorization), attempt ' || t.attempts, 'grant:' || g.id);
  RETURN jsonb_build_object('ok', true, 'run_id', r.id, 'claim_token', public.nrs_new_token(r.id));
END $$;
REVOKE ALL ON FUNCTION public.nrs_exec_request_run(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_exec_request_run(uuid,uuid) TO service_role;
