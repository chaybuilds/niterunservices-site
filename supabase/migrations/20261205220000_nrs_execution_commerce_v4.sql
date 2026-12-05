-- NiteRun Services v4: persistent execution, commerce, delivery, CRM, buyer exchange, economic intelligence, readiness.
-- Additive only. Requires pg_net (enabled separately) and pg_cron (already present).

-- ================================================================ persistent authorization + durable tasks
CREATE TABLE IF NOT EXISTS public.nrs_executive_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  granted_by uuid NOT NULL,
  scopes text[] NOT NULL CHECK (scopes <@ ARRAY['research.discover','production.audit','intelligence.proposals','sales.personalize','sales.followups']::text[] AND cardinality(scopes) >= 1),
  daily_task_cap integer NOT NULL DEFAULT 10 CHECK (daily_task_cap BETWEEN 1 AND 50),
  monthly_ai_budget_cents integer NOT NULL DEFAULT 500 CHECK (monthly_ai_budget_cents BETWEEN 0 AND 100000),
  cadence_hours integer NOT NULL DEFAULT 24 CHECK (cadence_hours BETWEEN 6 AND 168),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS nrs_grants_one_active ON public.nrs_executive_grants(workspace_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.nrs_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  grant_id uuid REFERENCES public.nrs_executive_grants(id) ON DELETE SET NULL,
  assignee text NOT NULL DEFAULT 'system' CHECK (assignee IN ('system','owner')),
  department text NOT NULL CHECK (department IN ('Research','Sales','Marketing','Production','Procurement','Operations','Financial','Intelligence')),
  kind text NOT NULL CHECK (kind IN ('research.discover','production.audit','production.fulfill_order','intelligence.proposals','sales.personalize','sales.followup_reminder')),
  title text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed','cancelled','open','done')),
  run_after timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  lease_expires_at timestamptz,
  idempotency_key text NOT NULL,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (workspace_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS nrs_tasks_due ON public.nrs_tasks(status, run_after) WHERE assignee = 'system';
CREATE INDEX IF NOT EXISTS nrs_tasks_ws ON public.nrs_tasks(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.nrs_executive_memory (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('fact','decision','outcome','lesson')),
  content text NOT NULL CHECK (char_length(content) <= 1000),
  source text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER nrs_memory_append_only BEFORE UPDATE OR DELETE ON public.nrs_executive_memory
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.nrs_forbid_mutation();

CREATE TABLE IF NOT EXISTS public.nrs_model_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.nrs_tasks(id) ON DELETE SET NULL,
  provider text NOT NULL, model text NOT NULL, purpose text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0, output_tokens integer NOT NULL DEFAULT 0,
  cost_cents integer NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  status text NOT NULL CHECK (status IN ('ok','error','refused_budget','not_configured')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER nrs_model_calls_append_only BEFORE UPDATE OR DELETE ON public.nrs_model_calls
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.nrs_forbid_mutation();

CREATE TABLE IF NOT EXISTS public.nrs_runtime_keys (name text PRIMARY KEY, sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT now());

-- ================================================================ commerce
CREATE TABLE IF NOT EXISTS public.nrs_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES public.nrs_opportunities(id) ON DELETE SET NULL,
  client_name text NOT NULL CHECK (char_length(client_name) BETWEEN 1 AND 200),
  client_email text CHECK (client_email IS NULL OR client_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  subject_url text CHECK (subject_url IS NULL OR char_length(subject_url) BETWEEN 4 AND 300),
  scope text NOT NULL CHECK (char_length(scope) BETWEEN 10 AND 3000),
  items jsonb NOT NULL,
  total_cents integer NOT NULL CHECK (total_cents BETWEEN 50 AND 5000000),
  currency text NOT NULL DEFAULT 'usd' CHECK (currency = 'usd'),
  collect_via text NOT NULL CHECK (collect_via IN ('stripe','external')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','paid','declined','expired','cancelled','refunded')),
  public_token_sha256 text NOT NULL CHECK (public_token_sha256 ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz, accepted_by_name text,
  stripe_session_id text, stripe_payment_intent text, paid_at timestamptz, paid_cents integer,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_quotes_ws ON public.nrs_quotes(workspace_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS nrs_quotes_token ON public.nrs_quotes(public_token_sha256);
ALTER TABLE public.nrs_orders ADD COLUMN IF NOT EXISTS quote_id uuid REFERENCES public.nrs_quotes(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.nrs_payment_events (
  event_id text PRIMARY KEY CHECK (event_id ~ '^evt_[A-Za-z0-9]+$'),
  type text NOT NULL, livemode boolean NOT NULL, outcome text, received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nrs_deliveries (
  order_id uuid PRIMARY KEY REFERENCES public.nrs_orders(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  token_sha256 text NOT NULL UNIQUE CHECK (token_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  first_viewed_at timestamptz, last_viewed_at timestamptz, view_count integer NOT NULL DEFAULT 0
);

-- ================================================================ CRM + buyer exchange
CREATE TABLE IF NOT EXISTS public.nrs_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES public.nrs_opportunities(id) ON DELETE SET NULL,
  quote_id uuid REFERENCES public.nrs_quotes(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('email','phone','in_person','text','other')),
  direction text NOT NULL CHECK (direction IN ('outbound','inbound')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 2 AND 2000),
  qualified boolean NOT NULL DEFAULT false,
  occurred_at timestamptz NOT NULL,
  logged_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_conv_ws ON public.nrs_conversations(workspace_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.nrs_buyer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company text NOT NULL CHECK (char_length(company) BETWEEN 2 AND 160),
  contact_name text NOT NULL CHECK (char_length(contact_name) BETWEEN 2 AND 120),
  contact_email text NOT NULL CHECK (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  category text NOT NULL CHECK (category IN ('website','audit','automation','content','research','other')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 20 AND 2000),
  budget_text text NOT NULL DEFAULT '' CHECK (char_length(budget_text) <= 120),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 120),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','declined','matched','fulfilled')),
  matched_workspace uuid REFERENCES public.nrs_workspaces(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_buyer_interest (
  request_id uuid NOT NULL REFERENCES public.nrs_buyer_requests(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 600),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, workspace_id)
);

-- ================================================================ helpers
CREATE OR REPLACE FUNCTION public.nrs_sha(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = extensions, pg_temp AS
$$ SELECT encode(extensions.digest(p, 'sha256'), 'hex') $$;
CREATE OR REPLACE FUNCTION public.nrs_token() RETURNS text LANGUAGE sql VOLATILE SET search_path = extensions, pg_temp AS
$$ SELECT encode(extensions.gen_random_bytes(24), 'hex') $$;
CREATE OR REPLACE FUNCTION public.nrs_memo(p_ws uuid, p_kind text, p_content text, p_source text, p_data jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ INSERT INTO public.nrs_executive_memory(workspace_id, kind, content, source, data) VALUES (p_ws, p_kind, left(p_content,1000), p_source, p_data) $$;

-- ================================================================ executive: grant, plan, dispatch
CREATE OR REPLACE FUNCTION public.nrs_grant_executive(p_workspace uuid, p_scopes text[], p_daily_cap integer, p_budget_cents integer, p_cadence_hours integer, p_days integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_id uuid;
BEGIN
  IF p_days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'authorization lasts 1-90 days' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_executive_grants SET status = 'revoked', revoked_at = now() WHERE workspace_id = p_workspace AND status = 'active';
  INSERT INTO public.nrs_executive_grants(workspace_id, granted_by, scopes, daily_task_cap, monthly_ai_budget_cents, cadence_hours, expires_at)
  VALUES (p_workspace, v_uid, p_scopes, p_daily_cap, p_budget_cents, p_cadence_hours, now() + make_interval(days => p_days)) RETURNING id INTO v_id;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'executive.authorized', 'executive_grant', v_id::text,
    array_to_string(p_scopes, ', '), 'user:' || v_uid, jsonb_build_object('daily_cap', p_daily_cap, 'ai_budget_cents', p_budget_cents, 'days', p_days));
  PERFORM public.nrs_memo(p_workspace, 'decision', 'Owner authorized the AI executive: ' || array_to_string(p_scopes, ', '), 'user:' || v_uid);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_revoke_executive(p_workspace uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace);
BEGIN
  UPDATE public.nrs_executive_grants SET status = 'revoked', revoked_at = now() WHERE workspace_id = p_workspace AND status = 'active';
  UPDATE public.nrs_tasks SET status = 'cancelled', finished_at = now(), error = 'authorization revoked' WHERE workspace_id = p_workspace AND assignee = 'system' AND status = 'queued';
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'executive.revoked', 'workspace', p_workspace::text, '', 'user:' || v_uid);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_enqueue(p_ws uuid, p_grant uuid, p_assignee text, p_dept text, p_kind text, p_title text, p_payload jsonb, p_key text, p_after timestamptz DEFAULT now())
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.nrs_tasks(workspace_id, grant_id, assignee, department, kind, title, payload, idempotency_key, run_after, status)
  VALUES (p_ws, p_grant, p_assignee, p_dept, p_kind, p_title, p_payload, p_key, p_after, CASE WHEN p_assignee = 'owner' THEN 'open' ELSE 'queued' END)
  ON CONFLICT (workspace_id, idempotency_key) DO NOTHING;
  RETURN FOUND;
END $$;

-- Deterministic planner: decides what the workforce should do next for one workspace.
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
                AND NOT EXISTS (SELECT 1 FROM public.nrs_workflow_runs r WHERE r.objective_id = ob.id AND r.created_at > now() - make_interval(hours => g.cadence_hours)) LOOP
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
      IF public.nrs_enqueue(p_ws, g.id, 'system', 'Sales', 'sales.personalize', 'Personalize outreach draft', jsonb_build_object('approval_id', a.id), 'pers:' || a.id) THEN n := n + 1; used := used + 1; END IF;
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

-- Dispatch due system tasks to the executive worker via pg_net. Leases make delivery at-least-once; workers are idempotent.
CREATE OR REPLACE FUNCTION public.nrs_executive_dispatch(p_ws uuid DEFAULT NULL, p_limit integer DEFAULT 8)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE t record; k text; n integer := 0;
BEGIN
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RETURN 0; END IF;
  SELECT decrypted_secret INTO k FROM vault.decrypted_secrets WHERE name = 'nrs_executive_dispatch_key';
  IF k IS NULL THEN RETURN 0; END IF;
  UPDATE public.nrs_tasks SET status = 'failed', finished_at = now(), error = COALESCE(error, 'lease expired after final attempt')
   WHERE assignee = 'system' AND status = 'running' AND lease_expires_at < now() AND attempts >= max_attempts;
  FOR t IN
    UPDATE public.nrs_tasks x SET status = 'running', attempts = attempts + 1, lease_expires_at = now() + interval '5 minutes'
     WHERE x.id IN (SELECT y.id FROM public.nrs_tasks y JOIN public.nrs_workspaces w ON w.id = y.workspace_id
                     WHERE y.assignee = 'system' AND NOT w.paused AND (p_ws IS NULL OR y.workspace_id = p_ws)
                       AND ((y.status = 'queued' AND y.run_after <= now()) OR (y.status = 'running' AND y.lease_expires_at < now()))
                       AND y.attempts < y.max_attempts
                     ORDER BY y.run_after LIMIT p_limit FOR UPDATE SKIP LOCKED)
    RETURNING x.id
  LOOP
    PERFORM net.http_post(url := 'https://vliouhmiaoxxdwlrrhnd.supabase.co/functions/v1/nrs-executive',
      body := jsonb_build_object('task_id', t.id), headers := jsonb_build_object('content-type','application/json','x-nrs-executive', k),
      timeout_milliseconds := 120000);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_executive_tick()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w record; planned integer := 0; sent integer;
BEGIN
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RETURN jsonb_build_object('stopped', true); END IF;
  FOR w IN SELECT DISTINCT workspace_id FROM public.nrs_executive_grants WHERE status = 'active' LOOP
    planned := planned + public.nrs_executive_plan(w.workspace_id);
  END LOOP;
  sent := public.nrs_executive_dispatch(NULL, 8);
  RETURN jsonb_build_object('planned', planned, 'dispatched', sent);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_executive_run_now(p_workspace uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); p integer; d integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.nrs_executive_grants WHERE workspace_id = p_workspace AND status = 'active') THEN
    RAISE EXCEPTION 'authorize the AI executive first' USING ERRCODE = '55000'; END IF;
  p := public.nrs_executive_plan(p_workspace); d := public.nrs_executive_dispatch(p_workspace, 5);
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'executive.run_now', 'workspace', p_workspace::text, p || ' planned, ' || d || ' dispatched', 'user:' || v_uid);
  RETURN jsonb_build_object('planned', p, 'dispatched', d);
END $$;

-- Worker-side (service_role) helpers
CREATE OR REPLACE FUNCTION public.nrs_exec_verify_key(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT EXISTS (SELECT 1 FROM public.nrs_runtime_keys WHERE name = 'executive_dispatch' AND sha256 = public.nrs_sha(COALESCE(p_key,''))) $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_load(p_task uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; g record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running' AND assignee = 'system';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_running'); END IF;
  SELECT * INTO g FROM public.nrs_executive_grants WHERE id = t.grant_id;
  IF t.grant_id IS NOT NULL AND (g.status <> 'active' OR g.expires_at <= now() OR NOT (t.kind = ANY(g.scopes) OR t.kind = 'production.fulfill_order')) THEN
    UPDATE public.nrs_tasks SET status = 'cancelled', finished_at = now(), error = 'authorization no longer covers this task' WHERE id = p_task;
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authorized');
  END IF;
  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(t), 'granted_by', g.granted_by, 'ai_budget_cents', COALESCE(g.monthly_ai_budget_cents, 0),
    'ai_spent_cents', (SELECT COALESCE(sum(cost_cents),0) FROM public.nrs_model_calls WHERE workspace_id = t.workspace_id AND created_at > date_trunc('month', now())));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_finish(p_task uuid, p_ok boolean, p_result jsonb, p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF p_ok THEN
    UPDATE public.nrs_tasks SET status = 'succeeded', result = COALESCE(p_result,'{}'), error = NULL, finished_at = now(), lease_expires_at = NULL WHERE id = p_task;
  ELSIF t.attempts < t.max_attempts THEN
    UPDATE public.nrs_tasks SET status = 'queued', error = left(p_error,500), lease_expires_at = NULL,
      run_after = now() + make_interval(mins => (5 * power(2, t.attempts))::int) WHERE id = p_task;
  ELSE
    UPDATE public.nrs_tasks SET status = 'failed', error = left(p_error,500), finished_at = now(), lease_expires_at = NULL WHERE id = p_task;
  END IF;
  PERFORM public.nrs_audit(t.workspace_id, 'system', NULL, CASE WHEN p_ok THEN 'task.succeeded' ELSE 'task.failed' END, 'task', p_task::text,
    t.title || CASE WHEN p_ok THEN '' ELSE ': ' || COALESCE(p_error,'') END, COALESCE('grant:' || t.grant_id, 'system'), COALESCE(p_result,'{}'));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_request_run(p_task uuid, p_objective uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; o record; r record; g record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  SELECT * INTO o FROM public.nrs_objectives WHERE id = p_objective AND workspace_id = t.workspace_id AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'objective_inactive'); END IF;
  SELECT * INTO g FROM public.nrs_executive_grants WHERE id = t.grant_id;
  IF EXISTS (SELECT 1 FROM public.nrs_workflow_runs WHERE objective_id = o.id AND state IN ('queued','running')) THEN RETURN jsonb_build_object('ok', false, 'reason', 'run_in_progress'); END IF;
  IF (SELECT count(*) FROM public.nrs_workflow_runs WHERE workspace_id = t.workspace_id AND created_at > now() - interval '24 hours') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'daily_run_limit'); END IF;
  INSERT INTO public.nrs_workflow_runs(workspace_id, objective_id, workflow_key, idempotency_key, requested_by)
  VALUES (t.workspace_id, o.id, 'acquisition.discover_v1', 'task_' || replace(p_task::text,'-',''), g.granted_by)
  ON CONFLICT (workspace_id, idempotency_key) DO UPDATE SET state = public.nrs_workflow_runs.state RETURNING * INTO r;
  IF r.state NOT IN ('queued','running') THEN RETURN jsonb_build_object('ok', true, 'run_id', r.id, 'already', r.state); END IF;
  PERFORM public.nrs_audit(t.workspace_id, 'system', NULL, 'run.requested', 'workflow_run', r.id::text, 'AI executive (persistent authorization)', 'grant:' || g.id);
  RETURN jsonb_build_object('ok', true, 'run_id', r.id, 'claim_token', public.nrs_new_token(r.id));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_audit_order(p_task uuid, p_opportunity uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; op record; g record; v_id uuid; i record; off record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  SELECT * INTO g FROM public.nrs_executive_grants WHERE id = t.grant_id;
  SELECT * INTO op FROM public.nrs_opportunities WHERE id = p_opportunity AND workspace_id = t.workspace_id;
  IF NOT FOUND OR op.website IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_website'); END IF;
  SELECT id INTO v_id FROM public.nrs_orders WHERE opportunity_id = op.id AND item_id = 'website-audit' ORDER BY created_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'order_id', v_id, 'existing', true); END IF;
  IF (SELECT count(*) FROM public.nrs_orders WHERE workspace_id = t.workspace_id AND created_at > now() - interval '24 hours') >= 30 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'daily_order_limit'); END IF;
  SELECT * INTO i FROM public.nrs_catalog_items WHERE id = 'website-audit';
  SELECT * INTO off FROM public.nrs_offerings WHERE workspace_id = t.workspace_id AND item_id = 'website-audit' AND active;
  INSERT INTO public.nrs_orders(workspace_id, item_id, opportunity_id, client_name, subject_url, wholesale_cents, retail_cents, created_by)
  VALUES (t.workspace_id, 'website-audit', op.id, op.name, op.website, i.wholesale_cents, COALESCE(off.retail_cents, i.retail_cents), g.granted_by) RETURNING id INTO v_id;
  PERFORM public.nrs_audit(t.workspace_id, 'system', NULL, 'order.requested', 'order', v_id::text, 'Prospect audit by AI executive: ' || op.name, 'grant:' || g.id);
  RETURN jsonb_build_object('ok', true, 'order_id', v_id);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_proposals(p_task uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; g record; n integer;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  SELECT * INTO g FROM public.nrs_executive_grants WHERE id = t.grant_id;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', g.granted_by, 'role', 'authenticated')::text, true);
  n := public.nrs_generate_proposals(t.workspace_id);
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_exec_ai_log(p_ws uuid, p_task uuid, p_provider text, p_model text, p_purpose text, p_in integer, p_out integer, p_cost integer, p_status text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ INSERT INTO public.nrs_model_calls(workspace_id, task_id, provider, model, purpose, input_tokens, output_tokens, cost_cents, status)
   VALUES (p_ws, p_task, p_provider, p_model, p_purpose, p_in, p_out, p_cost, p_status) $$;

-- ================================================================ commerce RPCs
CREATE OR REPLACE FUNCTION public.nrs_create_quote(p_workspace uuid, p_opportunity uuid, p_client_name text, p_client_email text, p_subject_url text,
  p_scope text, p_items jsonb, p_valid_days integer, p_collect_via text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); it jsonb; total integer := 0; c record; clean jsonb := '[]'::jsonb; q uuid; tok text := public.nrs_token(); needs_url boolean := false;
BEGIN
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'add 1-10 line items' USING ERRCODE = '22023'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF COALESCE((it->>'qty')::int,0) NOT BETWEEN 1 AND 100 OR COALESCE((it->>'unit_cents')::int,-1) NOT BETWEEN 0 AND 5000000 THEN RAISE EXCEPTION 'invalid quantity or price' USING ERRCODE = '22023'; END IF;
    IF it->>'item_id' IS NOT NULL THEN
      SELECT * INTO c FROM public.nrs_catalog_items WHERE id = it->>'item_id';
      IF NOT FOUND OR NOT c.open THEN RAISE EXCEPTION '% cannot be quoted: production is not open', COALESCE(c.name, it->>'item_id') USING ERRCODE = '55000'; END IF;
      IF c.id = 'website-audit' THEN needs_url := true; END IF;
      clean := clean || jsonb_build_array(jsonb_build_object('item_id', c.id, 'description', c.name, 'qty', (it->>'qty')::int, 'unit_cents', (it->>'unit_cents')::int, 'fulfilled_by', 'niterun_production'));
    ELSE
      IF char_length(COALESCE(it->>'description','')) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'describe each custom line' USING ERRCODE = '22023'; END IF;
      clean := clean || jsonb_build_array(jsonb_build_object('item_id', NULL, 'description', it->>'description', 'qty', (it->>'qty')::int, 'unit_cents', (it->>'unit_cents')::int, 'fulfilled_by', 'operator'));
    END IF;
    total := total + (it->>'qty')::int * (it->>'unit_cents')::int;
  END LOOP;
  IF needs_url AND (p_subject_url IS NULL OR btrim(p_subject_url) !~* '^(https?://)?[a-z0-9.-]+\.[a-z]{2,}(/.*)?$') THEN RAISE EXCEPTION 'website audits need the client website' USING ERRCODE = '22023'; END IF;
  IF p_collect_via NOT IN ('stripe','external') THEN RAISE EXCEPTION 'bad collection method' USING ERRCODE = '22023'; END IF;
  -- Card collection settles into NITE Run Delivery LLC's Stripe account, so it is limited to platform-operated pilot workspaces.
  IF p_collect_via = 'stripe' AND NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'card collection is available to platform pilot workspaces only; choose external payment' USING ERRCODE = '55000'; END IF;
  IF p_opportunity IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.nrs_opportunities WHERE id = p_opportunity AND workspace_id = p_workspace) THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.nrs_quotes(workspace_id, opportunity_id, client_name, client_email, subject_url, scope, items, total_cents, collect_via, public_token_sha256, expires_at, created_by)
  VALUES (p_workspace, p_opportunity, btrim(p_client_name), NULLIF(btrim(p_client_email),''), NULLIF(btrim(p_subject_url),''), btrim(p_scope), clean, total, p_collect_via,
    public.nrs_sha(tok), now() + make_interval(days => GREATEST(1, LEAST(COALESCE(p_valid_days,14), 60))), v_uid) RETURNING id INTO q;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'quote.created', 'quote', q::text, btrim(p_client_name) || ' ' || (total::numeric/100)::text, 'user:' || v_uid);
  RETURN jsonb_build_object('quote_id', q, 'public_token', tok, 'total_cents', total);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_quote_set_status(p_quote uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q record; v_uid uuid;
BEGIN
  SELECT * INTO q FROM public.nrs_quotes WHERE id = p_quote;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(q.workspace_id);
  IF p_status NOT IN ('sent','cancelled','declined') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  IF q.status IN ('paid','refunded') THEN RAISE EXCEPTION 'quote is %', q.status USING ERRCODE = '55000'; END IF;
  UPDATE public.nrs_quotes SET status = p_status, updated_at = now() WHERE id = p_quote;
  PERFORM public.nrs_audit(q.workspace_id, 'user', v_uid, 'quote.' || p_status, 'quote', p_quote::text, q.client_name, 'user:' || v_uid);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_quote_new_link(p_quote uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q record; tok text := public.nrs_token();
BEGIN
  SELECT * INTO q FROM public.nrs_quotes WHERE id = p_quote;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  PERFORM public.nrs_require_manager(q.workspace_id);
  UPDATE public.nrs_quotes SET public_token_sha256 = public.nrs_sha(tok), updated_at = now() WHERE id = p_quote;
  RETURN tok;
END $$;

-- Public (via commerce function, service_role): read and accept a quote by token.
CREATE OR REPLACE FUNCTION public.nrs_public_quote(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q record; p record;
BEGIN
  SELECT * INTO q FROM public.nrs_quotes WHERE public_token_sha256 = public.nrs_sha(COALESCE(p_token,''));
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF q.status IN ('draft','sent') AND q.expires_at < now() THEN UPDATE public.nrs_quotes SET status = 'expired' WHERE id = q.id; q.status := 'expired'; END IF;
  SELECT * INTO p FROM public.nrs_business_profiles WHERE workspace_id = q.workspace_id;
  RETURN jsonb_build_object('id', q.id, 'workspace_id', q.workspace_id, 'brand', COALESCE(p.brand_name, (SELECT name FROM public.nrs_workspaces WHERE id = q.workspace_id)),
    'contact_email', p.contact_email, 'client_name', q.client_name, 'scope', q.scope, 'items', q.items, 'total_cents', q.total_cents, 'currency', q.currency,
    'status', q.status, 'expires_at', q.expires_at, 'collect_via', q.collect_via, 'accepted_at', q.accepted_at, 'paid_at', q.paid_at, 'client_email', q.client_email);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_public_accept_quote(p_token text, p_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q record;
BEGIN
  SELECT * INTO q FROM public.nrs_quotes WHERE public_token_sha256 = public.nrs_sha(COALESCE(p_token,'')) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF q.expires_at < now() AND q.status IN ('draft','sent') THEN UPDATE public.nrs_quotes SET status = 'expired' WHERE id = q.id; RETURN jsonb_build_object('ok', false, 'reason', 'expired'); END IF;
  IF q.status = 'accepted' OR q.status = 'paid' THEN RETURN jsonb_build_object('ok', true, 'already', q.status, 'id', q.id); END IF;
  IF q.status NOT IN ('draft','sent') THEN RETURN jsonb_build_object('ok', false, 'reason', q.status); END IF;
  IF char_length(btrim(COALESCE(p_name,''))) NOT BETWEEN 2 AND 120 THEN RETURN jsonb_build_object('ok', false, 'reason', 'name_required'); END IF;
  UPDATE public.nrs_quotes SET status = 'accepted', accepted_at = now(), accepted_by_name = btrim(p_name), updated_at = now() WHERE id = q.id;
  PERFORM public.nrs_audit(q.workspace_id, 'system', NULL, 'quote.accepted', 'quote', q.id::text, 'Accepted by ' || btrim(p_name), 'client:quote_link');
  PERFORM public.nrs_memo(q.workspace_id, 'outcome', q.client_name || ' accepted a quote for ' || (q.total_cents::numeric/100)::text || ' USD', 'quote:' || q.id);
  RETURN jsonb_build_object('ok', true, 'id', q.id);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_quote_bind_session(p_quote uuid, p_session text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ UPDATE public.nrs_quotes SET stripe_session_id = p_session, updated_at = now() WHERE id = p_quote AND status = 'accepted' $$;

CREATE OR REPLACE FUNCTION public.nrs_payment_begin(p_event text, p_type text, p_live boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.nrs_payment_events(event_id, type, livemode) VALUES (p_event, p_type, p_live) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_payment_finish(p_event text, p_outcome text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$ UPDATE public.nrs_payment_events SET outcome = left(p_outcome,200) WHERE event_id = p_event $$;

-- Verified payment: idempotent. Records verified revenue + processing fee, creates production orders, plans fulfillment.
CREATE OR REPLACE FUNCTION public.nrs_quote_paid(p_quote uuid, p_session text, p_intent text, p_amount integer, p_fee integer, p_live boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q record; it jsonb; c record; o uuid; orders jsonb := '[]'::jsonb; k integer;
BEGIN
  SELECT * INTO q FROM public.nrs_quotes WHERE id = p_quote FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'quote_not_found'); END IF;
  IF q.status = 'paid' THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;
  IF q.status <> 'accepted' OR q.stripe_session_id IS DISTINCT FROM p_session THEN RETURN jsonb_build_object('ok', false, 'reason', 'session_mismatch'); END IF;
  IF p_amount <> q.total_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'amount_mismatch'); END IF;
  UPDATE public.nrs_quotes SET status = 'paid', paid_at = now(), paid_cents = p_amount, stripe_payment_intent = p_intent, updated_at = now() WHERE id = q.id;
  INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
  VALUES (q.workspace_id, 'revenue', p_amount, current_date, 'Stripe payment ' || p_intent || ' for quote to ' || q.client_name || CASE WHEN p_live THEN '' ELSE ' (TEST MODE)' END, 'verified', 'stripe');
  IF COALESCE(p_fee,0) > 0 THEN
    INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
    VALUES (q.workspace_id, 'expense', p_fee, current_date, 'Stripe processing fee ' || p_intent, 'verified', 'stripe');
  END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(q.items) LOOP
    IF it->>'item_id' IS NOT NULL THEN
      SELECT * INTO c FROM public.nrs_catalog_items WHERE id = it->>'item_id';
      FOR k IN 1..(it->>'qty')::int LOOP
        INSERT INTO public.nrs_orders(workspace_id, item_id, opportunity_id, client_name, subject_url, wholesale_cents, retail_cents, created_by, quote_id, billing_status)
        VALUES (q.workspace_id, c.id, q.opportunity_id, q.client_name, COALESCE(q.subject_url, 'n/a'), c.wholesale_cents, (it->>'unit_cents')::int, q.created_by, q.id, 'pilot_no_charge') RETURNING id INTO o;
        orders := orders || to_jsonb(o::text);
        PERFORM public.nrs_enqueue(q.workspace_id, NULL, 'system', 'Production', 'production.fulfill_order', 'Fulfill paid order: ' || c.name || ' for ' || q.client_name,
          jsonb_build_object('order_id', o), 'fulfill:' || o);
      END LOOP;
    END IF;
  END LOOP;
  PERFORM public.nrs_audit(q.workspace_id, 'system', NULL, 'payment.verified', 'quote', q.id::text, (p_amount::numeric/100)::text || ' USD via Stripe' || CASE WHEN p_live THEN '' ELSE ' (test mode)' END,
    'stripe:' || p_intent, jsonb_build_object('orders', orders, 'fee_cents', p_fee, 'livemode', p_live));
  PERFORM public.nrs_memo(q.workspace_id, 'outcome', 'Verified payment of ' || (p_amount::numeric/100)::text || ' USD from ' || q.client_name || CASE WHEN p_live THEN '' ELSE ' (test mode)' END, 'stripe:' || p_intent,
    jsonb_build_object('quote_id', q.id, 'opportunity_id', q.opportunity_id));
  IF q.opportunity_id IS NOT NULL THEN UPDATE public.nrs_opportunities SET status = 'qualified', updated_at = now() WHERE id = q.opportunity_id AND status IN ('new','approved_for_outreach'); END IF;
  PERFORM public.nrs_executive_dispatch(q.workspace_id, 5);
  RETURN jsonb_build_object('ok', true, 'orders', orders);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_payment_refunded(p_intent text, p_refunded_total integer, p_live boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q record; already integer;
BEGIN
  SELECT * INTO q FROM public.nrs_quotes WHERE stripe_payment_intent = p_intent FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_payment'); END IF;
  SELECT COALESCE(sum(amount_cents),0) INTO already FROM public.nrs_financial_entries WHERE workspace_id = q.workspace_id AND kind = 'refund' AND source = 'stripe' AND memo LIKE '%' || p_intent || '%';
  IF p_refunded_total <= already THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;
  INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
  VALUES (q.workspace_id, 'refund', p_refunded_total - already, current_date, 'Stripe refund ' || p_intent, 'verified', 'stripe');
  IF p_refunded_total >= q.total_cents THEN UPDATE public.nrs_quotes SET status = 'refunded', updated_at = now() WHERE id = q.id; END IF;
  PERFORM public.nrs_audit(q.workspace_id, 'system', NULL, 'payment.refunded', 'quote', q.id::text, ((p_refunded_total - already)::numeric/100)::text || ' USD', 'stripe:' || p_intent);
  PERFORM public.nrs_memo(q.workspace_id, 'lesson', 'Refund issued to ' || q.client_name || '. Review what went wrong before quoting similar work.', 'stripe:' || p_intent);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Fulfillment (executive worker): returns order data for a paid order and links any existing delivery.
CREATE OR REPLACE FUNCTION public.nrs_exec_fulfill_order(p_task uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; o record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND status = 'running';
  SELECT * INTO o FROM public.nrs_orders WHERE id = (t.payload->>'order_id')::uuid AND workspace_id = t.workspace_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'order_not_found'); END IF;
  RETURN jsonb_build_object('ok', true, 'order_id', o.id, 'status', o.status, 'item_id', o.item_id);
END $$;

-- Delivery receipts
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
  PERFORM public.nrs_audit(o.workspace_id, 'user', v_uid, 'delivery.link_created', 'order', o.id::text, o.client_name, 'user:' || v_uid);
  RETURN tok;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_public_deliverable(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d record; o record; v record; p record; first boolean;
BEGIN
  SELECT * INTO d FROM public.nrs_deliveries WHERE token_sha256 = public.nrs_sha(COALESCE(p_token,'')) FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO o FROM public.nrs_orders WHERE id = d.order_id;
  SELECT * INTO v FROM public.nrs_deliverables WHERE id = o.deliverable_id;
  SELECT * INTO p FROM public.nrs_business_profiles WHERE workspace_id = o.workspace_id;
  first := d.first_viewed_at IS NULL;
  UPDATE public.nrs_deliveries SET first_viewed_at = COALESCE(first_viewed_at, now()), last_viewed_at = now(), view_count = view_count + 1 WHERE order_id = d.order_id;
  IF first THEN
    PERFORM public.nrs_audit(o.workspace_id, 'system', NULL, 'delivery.received', 'order', o.id::text, o.client_name || ' opened the deliverable', 'client:delivery_link');
  END IF;
  RETURN jsonb_build_object('brand', COALESCE(p.brand_name, ''), 'contact_email', p.contact_email, 'client_name', o.client_name, 'item', o.item_id,
    'score', v.score, 'report', v.report, 'delivered_at', v.created_at);
END $$;

-- CRM + buyers
CREATE OR REPLACE FUNCTION public.nrs_log_conversation(p_workspace uuid, p_opportunity uuid, p_quote uuid, p_channel text, p_direction text, p_summary text, p_qualified boolean, p_occurred timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_id uuid;
BEGIN
  IF p_opportunity IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.nrs_opportunities WHERE id = p_opportunity AND workspace_id = p_workspace) THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  IF p_quote IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.nrs_quotes WHERE id = p_quote AND workspace_id = p_workspace) THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.nrs_conversations(workspace_id, opportunity_id, quote_id, channel, direction, summary, qualified, occurred_at, logged_by)
  VALUES (p_workspace, p_opportunity, p_quote, p_channel, p_direction, btrim(p_summary), COALESCE(p_qualified,false), COALESCE(p_occurred, now()), v_uid) RETURNING id INTO v_id;
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE workspace_id = p_workspace AND assignee = 'owner' AND status = 'open'
     AND kind = 'sales.followup_reminder' AND payload->>'opportunity_id' = p_opportunity::text;
  IF p_qualified AND p_opportunity IS NOT NULL THEN UPDATE public.nrs_opportunities SET status = 'qualified', updated_at = now() WHERE id = p_opportunity AND status = 'new'; END IF;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'crm.conversation_logged', 'conversation', v_id::text, p_channel || ' ' || p_direction || CASE WHEN p_qualified THEN ' (qualified)' ELSE '' END, 'user:' || v_uid);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_complete_owner_task(p_task uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record;
BEGIN
  SELECT * INTO t FROM public.nrs_tasks WHERE id = p_task AND assignee = 'owner';
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  PERFORM public.nrs_require_manager(t.workspace_id);
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE id = p_task;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_submit_buyer_request(p_company text, p_contact text, p_email text, p_category text, p_description text, p_budget text, p_location text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM public.nrs_buyer_requests WHERE created_at > now() - interval '24 hours') >= 50
     OR (SELECT count(*) FROM public.nrs_buyer_requests WHERE lower(contact_email) = lower(btrim(p_email)) AND created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'too many requests today; please email us' USING ERRCODE = '54000'; END IF;
  INSERT INTO public.nrs_buyer_requests(company, contact_name, contact_email, category, description, budget_text, location)
  VALUES (btrim(p_company), btrim(p_contact), lower(btrim(p_email)), p_category, btrim(p_description), COALESCE(btrim(p_budget),''), COALESCE(btrim(p_location),''));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_admin_review_buyer_request(p_request uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('approved','declined','matched','fulfilled') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_buyer_requests SET status = p_status WHERE id = p_request;
  PERFORM public.nrs_audit(NULL, 'admin', auth.uid(), 'buyer.' || p_status, 'buyer_request', p_request::text, '', 'admin:' || auth.uid());
END $$;

CREATE OR REPLACE FUNCTION public.nrs_buyer_board()
RETURNS TABLE(id uuid, category text, description text, budget_text text, location text, created_at timestamptz, interested boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT b.id, b.category, b.description, b.budget_text, b.location, b.created_at,
    EXISTS (SELECT 1 FROM public.nrs_buyer_interest i JOIN public.nrs_memberships m ON m.workspace_id = i.workspace_id AND m.user_id = auth.uid() WHERE i.request_id = b.id)
  FROM public.nrs_buyer_requests b WHERE b.status = 'approved' AND auth.uid() IS NOT NULL ORDER BY b.created_at DESC LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.nrs_buyer_express_interest(p_request uuid, p_workspace uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.nrs_buyer_requests WHERE id = p_request AND status = 'approved') THEN RAISE EXCEPTION 'request not available' USING ERRCODE = '55000'; END IF;
  INSERT INTO public.nrs_buyer_interest(request_id, workspace_id, note) VALUES (p_request, p_workspace, COALESCE(left(p_note,600),'')) ON CONFLICT DO NOTHING;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'buyer.interest', 'buyer_request', p_request::text, '', 'user:' || v_uid);
END $$;

-- ================================================================ economic intelligence
-- EV = P(sale) × contribution − acquisition cost − expected downside, learned from this workspace's verified history.
CREATE OR REPLACE FUNCTION public.nrs_opportunity_ev(p_workspace uuid)
RETURNS TABLE(opportunity_id uuid, p_sale numeric, contribution_cents integer, acquisition_cents integer, downside_cents integer, ev_cents integer, basis text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE sent integer; paid integer; refunded integer; ai integer; opps integer; price integer; wholesale integer; base numeric; refund_rate numeric; fee integer;
BEGIN
  IF NOT public.nrs_can_read(p_workspace) THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;
  SELECT count(*) FILTER (WHERE status IN ('sent','accepted','paid','declined','expired','refunded')), count(*) FILTER (WHERE status IN ('paid','refunded')), count(*) FILTER (WHERE status = 'refunded')
    INTO sent, paid, refunded FROM public.nrs_quotes WHERE workspace_id = p_workspace;
  SELECT COALESCE(sum(cost_cents),0) INTO ai FROM public.nrs_model_calls WHERE workspace_id = p_workspace;
  SELECT GREATEST(count(*),1) INTO opps FROM public.nrs_opportunities WHERE workspace_id = p_workspace;
  SELECT COALESCE(o.retail_cents, c.retail_cents), c.wholesale_cents INTO price, wholesale
    FROM public.nrs_catalog_items c LEFT JOIN public.nrs_offerings o ON o.item_id = c.id AND o.workspace_id = p_workspace AND o.active WHERE c.id = 'website-audit';
  base := (paid + 1.0) / (sent + 50.0);             -- Laplace-smoothed, prior ≈ 2%
  refund_rate := (refunded + 0.5) / (paid + 10.0);
  fee := round(price * 0.029 + 30);
  RETURN QUERY SELECT o.id, round(LEAST(0.95, base * (0.5 + o.score / 100.0)), 4),
    (price - wholesale - fee)::int, (ai / opps)::int, round(refund_rate * price)::int,
    round(LEAST(0.95, base * (0.5 + o.score / 100.0)) * (price - wholesale - fee) - (ai / opps) - LEAST(0.95, base * (0.5 + o.score / 100.0)) * refund_rate * price)::int,
    format('P(sale) from %s paid of %s quoted (prior 2%%) × score factor; contribution = %s price − %s wholesale − est. card fee', paid, sent, price, wholesale)
  FROM public.nrs_opportunities o WHERE o.workspace_id = p_workspace;
END $$;

-- ================================================================ commercial readiness: the 12-step transaction test, computed from records
CREATE OR REPLACE FUNCTION public.nrs_readiness(p_workspace uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r jsonb := '[]'::jsonb; pq record; od record; ok boolean; ev text;
BEGIN
  IF NOT public.nrs_can_read(p_workspace) THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO pq FROM public.nrs_quotes WHERE workspace_id = p_workspace AND status IN ('paid','refunded') ORDER BY paid_at LIMIT 1;
  SELECT * INTO od FROM public.nrs_orders WHERE quote_id = pq.id AND status = 'delivered' ORDER BY updated_at LIMIT 1;
  r := r || jsonb_build_object('n',1,'name','Customer creates an independent business','ok',EXISTS(SELECT 1 FROM public.nrs_business_profiles WHERE workspace_id=p_workspace));
  r := r || jsonb_build_object('n',2,'name','Customer selects an available commercial opportunity','ok',EXISTS(SELECT 1 FROM public.nrs_service_instances i JOIN public.nrs_service_definitions d ON d.id=i.service_id WHERE i.workspace_id=p_workspace AND d.availability='staging_pilot') AND EXISTS(SELECT 1 FROM public.nrs_offerings WHERE workspace_id=p_workspace AND active));
  r := r || jsonb_build_object('n',3,'name','AI workforce receives persistent authorization','ok',EXISTS(SELECT 1 FROM public.nrs_executive_grants WHERE workspace_id=p_workspace AND status='active' AND expires_at>now()));
  r := r || jsonb_build_object('n',4,'name','Workforce discovers qualified prospects','ok',EXISTS(SELECT 1 FROM public.nrs_opportunities WHERE workspace_id=p_workspace AND status IN ('qualified','approved_for_outreach')));
  r := r || jsonb_build_object('n',5,'name','Authorized sales process begins','ok',EXISTS(SELECT 1 FROM public.nrs_approvals WHERE workspace_id=p_workspace AND status='approved') OR EXISTS(SELECT 1 FROM public.nrs_quotes WHERE workspace_id=p_workspace AND status<>'draft'));
  r := r || jsonb_build_object('n',6,'name','Real buyer accepts a commercial offer','ok',EXISTS(SELECT 1 FROM public.nrs_quotes WHERE workspace_id=p_workspace AND accepted_at IS NOT NULL));
  r := r || jsonb_build_object('n',7,'name','Payment is independently verified','ok',EXISTS(SELECT 1 FROM public.nrs_financial_entries WHERE workspace_id=p_workspace AND kind='revenue' AND verification='verified' AND source='stripe' AND memo NOT LIKE '%TEST MODE%'),
     'note','Test-mode payments do not count.');
  r := r || jsonb_build_object('n',8,'name','Production workforce fulfills the order','ok',od.id IS NOT NULL);
  r := r || jsonb_build_object('n',9,'name','Quality assurance verifies the deliverable','ok',EXISTS(SELECT 1 FROM public.nrs_deliverables v WHERE v.id=od.deliverable_id AND (v.report->'qa'->>'passed')::boolean));
  r := r || jsonb_build_object('n',10,'name','Customer receives the contracted service','ok',EXISTS(SELECT 1 FROM public.nrs_deliveries WHERE order_id=od.id AND first_viewed_at IS NOT NULL));
  ok := pq.id IS NOT NULL AND (SELECT COALESCE(sum(amount_cents),0) FROM public.nrs_financial_entries WHERE workspace_id=p_workspace AND kind='revenue' AND source='stripe' AND memo LIKE '%' || pq.stripe_payment_intent || '%') = pq.paid_cents
        AND NOT EXISTS (SELECT 1 FROM public.nrs_orders WHERE quote_id = pq.id AND status NOT IN ('delivered','cancelled'));
  r := r || jsonb_build_object('n',11,'name','Financial records reconcile correctly','ok',COALESCE(ok,false));
  r := r || jsonb_build_object('n',12,'name','Intelligence learns from the outcome','ok',pq.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.nrs_executive_memory WHERE workspace_id=p_workspace AND kind='outcome' AND created_at>=pq.paid_at)
     AND EXISTS(SELECT 1 FROM public.nrs_proposals WHERE workspace_id=p_workspace AND created_at>=pq.paid_at));
  RETURN r;
END $$;

-- ================================================================ grants + RLS
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nrs_executive_grants','nrs_tasks','nrs_executive_memory','nrs_model_calls','nrs_runtime_keys','nrs_quotes','nrs_payment_events',
    'nrs_deliveries','nrs_conversations','nrs_buyer_requests','nrs_buyer_interest'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT SELECT ON public.nrs_executive_grants, public.nrs_tasks, public.nrs_executive_memory, public.nrs_model_calls, public.nrs_deliveries, public.nrs_conversations, public.nrs_buyer_interest TO authenticated;
GRANT SELECT (id, workspace_id, opportunity_id, client_name, client_email, subject_url, scope, items, total_cents, currency, collect_via, status, expires_at,
  accepted_at, accepted_by_name, paid_at, paid_cents, created_at, updated_at) ON public.nrs_quotes TO authenticated;
GRANT SELECT ON public.nrs_buyer_requests, public.nrs_payment_events TO authenticated;
CREATE POLICY nrs_grants_read ON public.nrs_executive_grants FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_tasks_read ON public.nrs_tasks FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_memory_read ON public.nrs_executive_memory FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_model_calls_read ON public.nrs_model_calls FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_deliveries_read ON public.nrs_deliveries FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_conv_read ON public.nrs_conversations FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_quotes_read ON public.nrs_quotes FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_interest_read ON public.nrs_buyer_interest FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id) OR public.nrs_is_admin());
CREATE POLICY nrs_buyers_admin_read ON public.nrs_buyer_requests FOR SELECT TO authenticated USING (public.nrs_is_admin());
CREATE POLICY nrs_payment_events_admin ON public.nrs_payment_events FOR SELECT TO authenticated USING (public.nrs_is_admin());

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['nrs_sha(text)','nrs_token()','nrs_memo(uuid,text,text,text,jsonb)','nrs_enqueue(uuid,uuid,text,text,text,text,jsonb,text,timestamptz)',
   'nrs_executive_plan(uuid)','nrs_executive_dispatch(uuid,integer)','nrs_executive_tick()','nrs_exec_verify_key(text)','nrs_exec_load(uuid)','nrs_exec_finish(uuid,boolean,jsonb,text)',
   'nrs_exec_request_run(uuid,uuid)','nrs_exec_audit_order(uuid,uuid)','nrs_exec_proposals(uuid)','nrs_exec_ai_log(uuid,uuid,text,text,text,integer,integer,integer,text)',
   'nrs_public_quote(text)','nrs_public_accept_quote(text,text)','nrs_quote_bind_session(uuid,text)','nrs_payment_begin(text,text,boolean)','nrs_payment_finish(text,text)',
   'nrs_quote_paid(uuid,text,text,integer,integer,boolean)','nrs_payment_refunded(text,integer,boolean)','nrs_exec_fulfill_order(uuid)','nrs_public_deliverable(text)',
   'nrs_grant_executive(uuid,text[],integer,integer,integer,integer)','nrs_revoke_executive(uuid)','nrs_executive_run_now(uuid)',
   'nrs_create_quote(uuid,uuid,text,text,text,text,jsonb,integer,text)','nrs_quote_set_status(uuid,text)','nrs_quote_new_link(uuid)','nrs_create_delivery_link(uuid)',
   'nrs_log_conversation(uuid,uuid,uuid,text,text,text,boolean,timestamptz)','nrs_complete_owner_task(uuid)','nrs_submit_buyer_request(text,text,text,text,text,text,text)',
   'nrs_admin_review_buyer_request(uuid,text)','nrs_buyer_board()','nrs_buyer_express_interest(uuid,uuid,text)','nrs_opportunity_ev(uuid)','nrs_readiness(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.nrs_grant_executive(uuid,text[],integer,integer,integer,integer), public.nrs_revoke_executive(uuid), public.nrs_executive_run_now(uuid),
  public.nrs_create_quote(uuid,uuid,text,text,text,text,jsonb,integer,text), public.nrs_quote_set_status(uuid,text), public.nrs_quote_new_link(uuid), public.nrs_create_delivery_link(uuid),
  public.nrs_log_conversation(uuid,uuid,uuid,text,text,text,boolean,timestamptz), public.nrs_complete_owner_task(uuid), public.nrs_admin_review_buyer_request(uuid,text),
  public.nrs_buyer_board(), public.nrs_buyer_express_interest(uuid,uuid,text), public.nrs_opportunity_ev(uuid), public.nrs_readiness(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_submit_buyer_request(text,text,text,text,text,text,text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_exec_verify_key(text), public.nrs_exec_load(uuid), public.nrs_exec_finish(uuid,boolean,jsonb,text), public.nrs_exec_request_run(uuid,uuid),
  public.nrs_exec_audit_order(uuid,uuid), public.nrs_exec_proposals(uuid), public.nrs_exec_ai_log(uuid,uuid,text,text,text,integer,integer,integer,text),
  public.nrs_public_quote(text), public.nrs_public_accept_quote(text,text), public.nrs_quote_bind_session(uuid,text), public.nrs_payment_begin(text,text,boolean),
  public.nrs_payment_finish(text,text), public.nrs_quote_paid(uuid,text,text,integer,integer,boolean), public.nrs_payment_refunded(text,integer,boolean),
  public.nrs_exec_fulfill_order(uuid), public.nrs_public_deliverable(text), public.nrs_executive_dispatch(uuid,integer) TO service_role;

-- ================================================================ dispatch key + schedule
DO $$
DECLARE k text := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'nrs_executive_dispatch_key') THEN
    PERFORM vault.create_secret(k, 'nrs_executive_dispatch_key', 'NiteRun Services executive dispatch key');
    INSERT INTO public.nrs_runtime_keys(name, sha256) VALUES ('executive_dispatch', public.nrs_sha(k)) ON CONFLICT (name) DO UPDATE SET sha256 = EXCLUDED.sha256;
  END IF;
END $$;
SELECT cron.schedule('nrs-executive-tick', '*/10 * * * *', 'SELECT public.nrs_executive_tick();');
