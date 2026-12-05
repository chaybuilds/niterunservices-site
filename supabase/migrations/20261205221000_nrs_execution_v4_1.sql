-- v4.1: owner delivery reminders after fulfillment, personalization bookkeeping for the executive worker.
ALTER TABLE public.nrs_tasks DROP CONSTRAINT IF EXISTS nrs_tasks_kind_check;
ALTER TABLE public.nrs_tasks ADD CONSTRAINT nrs_tasks_kind_check CHECK (kind IN ('research.discover','production.audit','production.fulfill_order',
  'intelligence.proposals','sales.personalize','sales.followup_reminder','production.deliver_reminder'));

CREATE OR REPLACE FUNCTION public.nrs_exec_after_fulfill(p_task uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; o record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  SELECT * INTO o FROM public.nrs_orders WHERE id = (t.payload->>'order_id')::uuid AND workspace_id = t.workspace_id;
  IF NOT FOUND OR o.status <> 'delivered' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_delivered'); END IF;
  PERFORM public.nrs_enqueue(o.workspace_id, NULL, 'owner', 'Operations', 'production.deliver_reminder',
    'Send the finished deliverable to ' || o.client_name, jsonb_build_object('order_id', o.id), 'deliver:' || o.id);
  PERFORM public.nrs_memo(o.workspace_id, 'outcome', 'Paid order fulfilled for ' || o.client_name || '; delivery link pending.', 'order:' || o.id);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Mark delivery reminders done automatically when the owner creates the client link.
CREATE OR REPLACE FUNCTION public.nrs_create_delivery_link(p_order uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o record; v_uid uuid; tok text := public.nrs_token();
BEGIN
  SELECT * INTO o FROM public.nrs_orders WHERE id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(o.workspace_id);
  IF o.status <> 'delivered' THEN RAISE EXCEPTION 'order is not delivered yet' USING ERRCODE = '55000'; END IF;
  INSERT INTO public.nrs_deliveries(order_id, workspace_id, token_sha256) VALUES (o.id, o.workspace_id, public.nrs_sha(tok))
  ON CONFLICT (order_id) DO UPDATE SET token_sha256 = EXCLUDED.token_sha256;
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE workspace_id = o.workspace_id AND assignee = 'owner' AND status = 'open'
     AND kind = 'production.deliver_reminder' AND payload->>'order_id' = o.id::text;
  PERFORM public.nrs_audit(o.workspace_id, 'user', v_uid, 'delivery.link_created', 'order', o.id::text, o.client_name, 'user:' || v_uid);
  RETURN tok;
END $$;

-- Executive: record a personalized (or skipped) outreach draft. Only pending drafts change.
CREATE OR REPLACE FUNCTION public.nrs_exec_set_draft(p_task uuid, p_approval uuid, p_subject text, p_body text, p_meta jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.nrs_approvals SET payload = payload
      || CASE WHEN p_subject IS NOT NULL AND p_body IS NOT NULL THEN jsonb_build_object('subject', left(p_subject,200), 'body', left(p_body,4000)) ELSE '{}'::jsonb END
      || jsonb_build_object('personalized', p_meta)
   WHERE id = p_approval AND workspace_id = t.workspace_id AND status = 'pending';
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_context(p_task uuid, p_approval uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; a record; op record; p record; d record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  SELECT * INTO a FROM public.nrs_approvals WHERE id = p_approval AND workspace_id = t.workspace_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO op FROM public.nrs_opportunities WHERE id = a.opportunity_id;
  SELECT * INTO p FROM public.nrs_business_profiles WHERE workspace_id = t.workspace_id;
  SELECT v.score, v.report->'findings' AS findings INTO d FROM public.nrs_orders o JOIN public.nrs_deliverables v ON v.id = o.deliverable_id
   WHERE o.opportunity_id = op.id AND o.status = 'delivered' ORDER BY o.updated_at DESC LIMIT 1;
  RETURN jsonb_build_object('draft', a.payload, 'status', a.status, 'business', op.name, 'website', op.website, 'brand', p.brand_name,
    'audit_score', d.score, 'findings', COALESCE(d.findings, '[]'::jsonb),
    'lessons', (SELECT COALESCE(jsonb_agg(content ORDER BY created_at DESC), '[]') FROM (SELECT content, created_at FROM public.nrs_executive_memory
                 WHERE workspace_id = t.workspace_id AND kind IN ('lesson','outcome') ORDER BY created_at DESC LIMIT 5) m));
END $$;

REVOKE ALL ON FUNCTION public.nrs_exec_after_fulfill(uuid), public.nrs_exec_set_draft(uuid,uuid,text,text,jsonb), public.nrs_exec_context(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_exec_after_fulfill(uuid), public.nrs_exec_set_draft(uuid,uuid,text,text,jsonb), public.nrs_exec_context(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.nrs_create_delivery_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nrs_create_delivery_link(uuid) TO authenticated;
