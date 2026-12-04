-- NiteRun Services platform v1 (staging vertical slice).
-- Additive only: every object is prefixed nrs_. Touches no bos_*, nr_os_* or
-- nr_service_* objects. Clients get SELECT through RLS and write only through
-- SECURITY DEFINER RPCs; the research worker writes with service_role.

-- ---------------------------------------------------------------- registry
CREATE TABLE IF NOT EXISTS public.nrs_service_definitions (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z-]{2,40}$'),
  version integer NOT NULL CHECK (version >= 1),
  name text NOT NULL,
  availability text NOT NULL CHECK (availability IN ('staging_pilot','in_development','planned')),
  definition jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.nrs_service_definitions IS
  'Versioned service registry. availability is the only source of truth for what the site may call usable.';

-- ---------------------------------------------------------------- tenancy
CREATE TABLE IF NOT EXISTS public.nrs_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_memberships (
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','admin','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS nrs_memberships_user ON public.nrs_memberships(user_id);
CREATE TABLE IF NOT EXISTS public.nrs_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_controls (
  id integer PRIMARY KEY CHECK (id = 1),
  global_execution_enabled boolean NOT NULL DEFAULT true,
  reason text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.nrs_controls(id) VALUES (1) ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- services
CREATE TABLE IF NOT EXISTS public.nrs_service_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES public.nrs_service_definitions(id),
  service_version integer NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','revoked')),
  automation_mode text NOT NULL CHECK (automation_mode IN ('research','supervised','bounded')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, service_id)
);
CREATE TABLE IF NOT EXISTS public.nrs_objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  instance_id uuid NOT NULL REFERENCES public.nrs_service_instances(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 4 AND 140),
  metric text NOT NULL CHECK (metric IN ('qualified_conversations','qualified_opportunities','meetings_booked')),
  target_value integer NOT NULL CHECK (target_value BETWEEN 1 AND 10000),
  deadline date,
  offer text NOT NULL CHECK (char_length(offer) BETWEEN 10 AND 600),
  icp jsonb NOT NULL,
  budget_cents integer NOT NULL DEFAULT 0 CHECK (budget_cents BETWEEN 0 AND 10000000),
  restrictions text NOT NULL DEFAULT '' CHECK (char_length(restrictions) <= 1000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','achieved','abandoned')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_objectives_ws ON public.nrs_objectives(workspace_id, created_at DESC);

-- ---------------------------------------------------------------- execution
CREATE TABLE IF NOT EXISTS public.nrs_workflow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.nrs_objectives(id) ON DELETE CASCADE,
  workflow_key text NOT NULL CHECK (workflow_key IN ('acquisition.discover_v1')),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{8,80}$'),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','succeeded','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 5),
  lease_expires_at timestamptz,
  requested_by uuid NOT NULL,
  started_at timestamptz,
  finished_at timestamptz,
  error text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS nrs_runs_ws ON public.nrs_workflow_runs(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS nrs_runs_state ON public.nrs_workflow_runs(state, created_at);
-- Worker capability tokens: never readable by clients.
CREATE TABLE IF NOT EXISTS public.nrs_run_tokens (
  run_id uuid PRIMARY KEY REFERENCES public.nrs_workflow_runs(id) ON DELETE CASCADE,
  token_sha256 text NOT NULL CHECK (token_sha256 ~ '^[a-f0-9]{64}$'),
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nrs_evidence_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.nrs_workflow_runs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('geocode','source_query','source_record','web_fetch')),
  source_url text NOT NULL CHECK (char_length(source_url) <= 2000),
  http_status integer,
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
  excerpt text NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 600),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_evidence_run ON public.nrs_evidence_records(run_id, fetched_at);

CREATE TABLE IF NOT EXISTS public.nrs_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.nrs_objectives(id) ON DELETE CASCADE,
  first_run_id uuid NOT NULL REFERENCES public.nrs_workflow_runs(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('openstreetmap')),
  source_ref text NOT NULL CHECK (source_ref ~ '^(node|way|relation)/[0-9]+$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  website text,
  phone text,
  address text,
  website_status integer,
  website_verified boolean NOT NULL DEFAULT false,
  evidence_id uuid REFERENCES public.nrs_evidence_records(id),
  score integer NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  score_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','qualified','rejected','approved_for_outreach')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (objective_id, source_ref)
);
CREATE INDEX IF NOT EXISTS nrs_opps_ws ON public.nrs_opportunities(workspace_id, score DESC);

CREATE TABLE IF NOT EXISTS public.nrs_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.nrs_objectives(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.nrs_opportunities(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.nrs_workflow_runs(id) ON DELETE CASCADE,
  action_kind text NOT NULL CHECK (action_kind IN ('outreach_draft')),
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid,
  decided_at timestamptz,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, action_kind)
);
CREATE INDEX IF NOT EXISTS nrs_approvals_ws ON public.nrs_approvals(workspace_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.nrs_audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  actor_type text NOT NULL CHECK (actor_type IN ('user','system','admin')),
  actor_id uuid,
  event text NOT NULL CHECK (event ~ '^[a-z_]+\.[a-z_]+$'),
  target_type text NOT NULL DEFAULT '',
  target_id text NOT NULL DEFAULT '',
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  authorized_by text NOT NULL DEFAULT '',
  evidence_id uuid,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_audit_ws ON public.nrs_audit_events(workspace_id, id DESC);

-- Append-only guarantees (applies to service_role too).
CREATE OR REPLACE FUNCTION public.nrs_forbid_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;
DROP TRIGGER IF EXISTS nrs_evidence_append_only ON public.nrs_evidence_records;
CREATE TRIGGER nrs_evidence_append_only BEFORE UPDATE OR DELETE ON public.nrs_evidence_records
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.nrs_forbid_mutation();
DROP TRIGGER IF EXISTS nrs_audit_append_only ON public.nrs_audit_events;
CREATE TRIGGER nrs_audit_append_only BEFORE UPDATE OR DELETE ON public.nrs_audit_events
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.nrs_forbid_mutation();

-- ---------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION public.nrs_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.nrs_admins WHERE user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.nrs_role(p_workspace uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT role FROM public.nrs_memberships WHERE workspace_id = p_workspace AND user_id = auth.uid();
$$;
CREATE OR REPLACE FUNCTION public.nrs_can_read(p_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.nrs_role(p_workspace) IS NOT NULL OR public.nrs_is_admin();
$$;
CREATE OR REPLACE FUNCTION public.nrs_require_manager(p_workspace uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '28000'; END IF;
  IF COALESCE(public.nrs_role(p_workspace), '') NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'not authorized for this workspace' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_audit(p_ws uuid, p_actor_type text, p_actor uuid, p_event text,
  p_target_type text, p_target_id text, p_reason text, p_authorized_by text, p_data jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.nrs_audit_events(workspace_id, actor_type, actor_id, event, target_type, target_id, reason, authorized_by, data)
  VALUES (p_ws, p_actor_type, p_actor, p_event, p_target_type, p_target_id, left(p_reason, 500), p_authorized_by, p_data);
$$;
CREATE OR REPLACE FUNCTION public.nrs_new_token(p_run uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_token text := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  INSERT INTO public.nrs_run_tokens(run_id, token_sha256)
  VALUES (p_run, encode(extensions.digest(v_token, 'sha256'), 'hex'))
  ON CONFLICT (run_id) DO UPDATE SET token_sha256 = EXCLUDED.token_sha256, issued_at = now();
  RETURN v_token;
END $$;

-- ---------------------------------------------------------------- user RPCs
CREATE OR REPLACE FUNCTION public.nrs_create_workspace(p_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '28000'; END IF;
  IF (SELECT count(*) FROM public.nrs_workspaces WHERE created_by = v_uid) >= 3 THEN
    RAISE EXCEPTION 'workspace limit reached (3)' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.nrs_workspaces(name, created_by) VALUES (btrim(p_name), v_uid) RETURNING id INTO v_id;
  INSERT INTO public.nrs_memberships(workspace_id, user_id, role) VALUES (v_id, v_uid, 'owner');
  PERFORM public.nrs_audit(v_id, 'user', v_uid, 'workspace.created', 'workspace', v_id::text, '', 'user:' || v_uid);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_activate_service(p_workspace uuid, p_service text, p_mode text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_def record; v_id uuid;
BEGIN
  SELECT * INTO v_def FROM public.nrs_service_definitions WHERE id = p_service;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown service' USING ERRCODE = '22023'; END IF;
  IF v_def.availability <> 'staging_pilot' THEN
    RAISE EXCEPTION 'service % is not available yet (%)', p_service, v_def.availability USING ERRCODE = '55000';
  END IF;
  IF p_mode NOT IN ('research','supervised') THEN
    RAISE EXCEPTION 'automation mode % is not available in this release', p_mode USING ERRCODE = '55000';
  END IF;
  INSERT INTO public.nrs_service_instances(workspace_id, service_id, service_version, automation_mode, created_by)
  VALUES (p_workspace, p_service, v_def.version, p_mode, v_uid)
  ON CONFLICT (workspace_id, service_id) DO UPDATE
    SET automation_mode = EXCLUDED.automation_mode, updated_at = now()
    WHERE public.nrs_service_instances.status <> 'revoked'
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'service was revoked in this workspace' USING ERRCODE = '55000'; END IF;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'service.activated', 'service_instance', v_id::text,
    'mode=' || p_mode, 'user:' || v_uid, jsonb_build_object('service', p_service, 'version', v_def.version));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_set_instance_status(p_instance uuid, p_status text, p_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_inst record; v_uid uuid;
BEGIN
  SELECT * INTO v_inst FROM public.nrs_service_instances WHERE id = p_instance;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_inst.workspace_id);
  IF p_status NOT IN ('active','paused','revoked') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  IF v_inst.status = 'revoked' THEN RAISE EXCEPTION 'revoked services cannot change state' USING ERRCODE = '55000'; END IF;
  UPDATE public.nrs_service_instances SET status = p_status, updated_at = now() WHERE id = p_instance;
  IF p_status IN ('paused','revoked') THEN
    UPDATE public.nrs_workflow_runs r SET state = 'cancelled', finished_at = now(), error = 'service ' || p_status
      FROM public.nrs_objectives o
     WHERE r.objective_id = o.id AND o.instance_id = p_instance AND r.state = 'queued';
  END IF;
  PERFORM public.nrs_audit(v_inst.workspace_id, 'user', v_uid, 'service.' || p_status, 'service_instance',
    p_instance::text, p_reason, 'user:' || v_uid);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_create_objective(p_instance uuid, p_title text, p_metric text, p_target integer,
  p_deadline date, p_offer text, p_icp jsonb, p_budget_cents integer, p_restrictions text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_inst record; v_uid uuid; v_id uuid; v_icp jsonb;
BEGIN
  SELECT * INTO v_inst FROM public.nrs_service_instances WHERE id = p_instance;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_inst.workspace_id);
  IF v_inst.status <> 'active' THEN RAISE EXCEPTION 'service is %', v_inst.status USING ERRCODE = '55000'; END IF;
  IF (SELECT count(*) FROM public.nrs_objectives WHERE workspace_id = v_inst.workspace_id AND status = 'active') >= 10 THEN
    RAISE EXCEPTION 'active objective limit reached (10)' USING ERRCODE = '54000';
  END IF;
  IF p_deadline IS NOT NULL AND p_deadline < current_date THEN RAISE EXCEPTION 'deadline is in the past' USING ERRCODE = '22023'; END IF;
  v_icp := jsonb_build_object(
    'industry', p_icp->>'industry', 'city', btrim(p_icp->>'city'), 'state', upper(btrim(p_icp->>'state')),
    'radius_km', COALESCE((p_icp->>'radius_km')::int, 10));
  IF NOT (v_icp->>'industry' = ANY (ARRAY['restaurants','cafes','dentists','gyms','auto_repair','hair_salons','beauty',
      'real_estate','law_firms','accountants','insurance_agents','hotels','veterinary','car_dealers','contractors'])) THEN
    RAISE EXCEPTION 'unsupported industry' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_icp->>'city') NOT BETWEEN 2 AND 60 OR (v_icp->>'state') !~ '^[A-Z]{2}$'
     OR (v_icp->>'radius_km')::int NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'invalid market (city, 2-letter state, radius 1-40 km)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.nrs_objectives(workspace_id, instance_id, title, metric, target_value, deadline, offer, icp,
    budget_cents, restrictions, created_by)
  VALUES (v_inst.workspace_id, p_instance, btrim(p_title), p_metric, p_target, p_deadline, btrim(p_offer), v_icp,
    COALESCE(p_budget_cents, 0), COALESCE(p_restrictions, ''), v_uid)
  RETURNING id INTO v_id;
  PERFORM public.nrs_audit(v_inst.workspace_id, 'user', v_uid, 'objective.created', 'objective', v_id::text,
    '', 'user:' || v_uid, jsonb_build_object('icp', v_icp, 'metric', p_metric, 'target', p_target));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_request_run(p_objective uuid, p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_obj record; v_inst record; v_ws record; v_uid uuid; v_run record; v_ctl record;
BEGIN
  SELECT * INTO v_obj FROM public.nrs_objectives WHERE id = p_objective;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_obj.workspace_id);
  SELECT * INTO v_run FROM public.nrs_workflow_runs
   WHERE workspace_id = v_obj.workspace_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_run.objective_id <> p_objective THEN RAISE EXCEPTION 'idempotency key reused' USING ERRCODE = '23505'; END IF;
    RETURN jsonb_build_object('run_id', v_run.id, 'created', false, 'state', v_run.state,
      'claim_token', CASE WHEN v_run.state IN ('queued','running') THEN public.nrs_new_token(v_run.id) END);
  END IF;
  SELECT * INTO v_ctl FROM public.nrs_controls WHERE id = 1;
  IF NOT v_ctl.global_execution_enabled THEN RAISE EXCEPTION 'execution is stopped platform-wide' USING ERRCODE = '55000'; END IF;
  SELECT * INTO v_ws FROM public.nrs_workspaces WHERE id = v_obj.workspace_id;
  IF v_ws.paused THEN RAISE EXCEPTION 'workspace is paused' USING ERRCODE = '55000'; END IF;
  SELECT * INTO v_inst FROM public.nrs_service_instances WHERE id = v_obj.instance_id;
  IF v_inst.status <> 'active' THEN RAISE EXCEPTION 'service is %', v_inst.status USING ERRCODE = '55000'; END IF;
  IF v_obj.status <> 'active' THEN RAISE EXCEPTION 'objective is %', v_obj.status USING ERRCODE = '55000'; END IF;
  IF EXISTS (SELECT 1 FROM public.nrs_workflow_runs WHERE objective_id = p_objective AND state IN ('queued','running')) THEN
    RAISE EXCEPTION 'a run is already in progress for this objective' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM public.nrs_workflow_runs
       WHERE workspace_id = v_obj.workspace_id AND created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'daily research run limit reached (10 per workspace)' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.nrs_workflow_runs(workspace_id, objective_id, workflow_key, idempotency_key, requested_by)
  VALUES (v_obj.workspace_id, p_objective, 'acquisition.discover_v1', p_idempotency_key, v_uid)
  RETURNING * INTO v_run;
  PERFORM public.nrs_audit(v_obj.workspace_id, 'user', v_uid, 'run.requested', 'workflow_run', v_run.id::text,
    'research mode: discovery and verification only', 'user:' || v_uid);
  RETURN jsonb_build_object('run_id', v_run.id, 'created', true, 'state', v_run.state,
    'claim_token', public.nrs_new_token(v_run.id));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_retry_run(p_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_run record; v_uid uuid;
BEGIN
  SELECT * INTO v_run FROM public.nrs_workflow_runs WHERE id = p_run;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_run.workspace_id);
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN
    RAISE EXCEPTION 'execution is stopped platform-wide' USING ERRCODE = '55000';
  END IF;
  IF v_run.state = 'running' AND v_run.lease_expires_at > now() THEN
    RAISE EXCEPTION 'run is still running' USING ERRCODE = '55000';
  END IF;
  IF v_run.state NOT IN ('failed','queued','running') THEN RAISE EXCEPTION 'run is %', v_run.state USING ERRCODE = '55000'; END IF;
  IF v_run.attempts >= v_run.max_attempts THEN RAISE EXCEPTION 'retry limit reached' USING ERRCODE = '54000'; END IF;
  UPDATE public.nrs_workflow_runs SET state = 'queued', error = NULL WHERE id = p_run AND state <> 'queued';
  PERFORM public.nrs_audit(v_run.workspace_id, 'user', v_uid, 'run.retry_requested', 'workflow_run', p_run::text, '', 'user:' || v_uid);
  RETURN jsonb_build_object('run_id', p_run, 'claim_token', public.nrs_new_token(p_run));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_decide_approval(p_approval uuid, p_decision text, p_note text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ap record; v_uid uuid;
BEGIN
  SELECT * INTO v_ap FROM public.nrs_approvals WHERE id = p_approval FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_ap.workspace_id);
  IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'bad decision' USING ERRCODE = '22023'; END IF;
  IF v_ap.status <> 'pending' THEN RAISE EXCEPTION 'already %', v_ap.status USING ERRCODE = '55000'; END IF;
  UPDATE public.nrs_approvals SET status = p_decision, decided_by = v_uid, decided_at = now(), note = left(COALESCE(p_note,''), 500)
   WHERE id = p_approval;
  UPDATE public.nrs_opportunities
     SET status = CASE WHEN p_decision = 'approved' THEN 'approved_for_outreach' ELSE 'rejected' END, updated_at = now()
   WHERE id = v_ap.opportunity_id;
  PERFORM public.nrs_audit(v_ap.workspace_id, 'user', v_uid, 'approval.' || p_decision, 'approval', p_approval::text,
    COALESCE(p_note,''), 'user:' || v_uid,
    jsonb_build_object('opportunity_id', v_ap.opportunity_id, 'sent', false,
      'note', 'Approval records consent to the draft. This release does not send email.'));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_set_opportunity_status(p_opportunity uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_op record; v_uid uuid;
BEGIN
  SELECT * INTO v_op FROM public.nrs_opportunities WHERE id = p_opportunity;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_op.workspace_id);
  IF p_status NOT IN ('new','qualified','rejected') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_opportunities SET status = p_status, updated_at = now() WHERE id = p_opportunity;
  PERFORM public.nrs_audit(v_op.workspace_id, 'user', v_uid, 'opportunity.' || p_status, 'opportunity', p_opportunity::text, '', 'user:' || v_uid);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_set_workspace_paused(p_workspace uuid, p_paused boolean, p_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_admin boolean := public.nrs_is_admin();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '28000'; END IF;
  IF NOT v_admin AND COALESCE(public.nrs_role(p_workspace), '') <> 'owner' THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
  UPDATE public.nrs_workspaces SET paused = p_paused WHERE id = p_workspace;
  IF p_paused THEN
    UPDATE public.nrs_workflow_runs SET state = 'cancelled', finished_at = now(), error = 'workspace paused'
     WHERE workspace_id = p_workspace AND state = 'queued';
  END IF;
  PERFORM public.nrs_audit(p_workspace, CASE WHEN v_admin AND public.nrs_role(p_workspace) IS NULL THEN 'admin' ELSE 'user' END,
    v_uid, CASE WHEN p_paused THEN 'workspace.paused' ELSE 'workspace.resumed' END, 'workspace', p_workspace::text,
    p_reason, 'user:' || v_uid);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_admin_set_global(p_enabled boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_reason,''))) < 4 THEN RAISE EXCEPTION 'a reason is required' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_controls SET global_execution_enabled = p_enabled, reason = p_reason, updated_by = v_uid, updated_at = now() WHERE id = 1;
  IF NOT p_enabled THEN
    UPDATE public.nrs_workflow_runs SET state = 'cancelled', finished_at = now(), error = 'global emergency stop'
     WHERE state = 'queued';
  END IF;
  PERFORM public.nrs_audit(NULL, 'admin', v_uid, CASE WHEN p_enabled THEN 'platform.execution_enabled' ELSE 'platform.emergency_stop' END,
    'controls', '1', p_reason, 'admin:' || v_uid);
END $$;

-- ---------------------------------------------------------------- worker RPCs (service_role only)
CREATE OR REPLACE FUNCTION public.nrs_worker_claim(p_run uuid, p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_run record; v_obj record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.nrs_run_tokens
                  WHERE run_id = p_run AND token_sha256 = encode(extensions.digest(COALESCE(p_token,''), 'sha256'), 'hex')
                    AND issued_at > now() - interval '30 minutes') THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'invalid_or_expired_token');
  END IF;
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'global_stop');
  END IF;
  UPDATE public.nrs_workflow_runs r
     SET state = 'running', attempts = attempts + 1, started_at = COALESCE(started_at, now()),
         lease_expires_at = now() + interval '3 minutes', error = NULL
   WHERE r.id = p_run
     AND r.attempts < r.max_attempts
     AND (r.state = 'queued' OR (r.state = 'running' AND r.lease_expires_at < now()))
     AND NOT (SELECT paused FROM public.nrs_workspaces w WHERE w.id = r.workspace_id)
     AND EXISTS (SELECT 1 FROM public.nrs_objectives o JOIN public.nrs_service_instances i ON i.id = o.instance_id
                  WHERE o.id = r.objective_id AND o.status = 'active' AND i.status = 'active')
  RETURNING * INTO v_run;
  IF NOT FOUND THEN
    SELECT * INTO v_run FROM public.nrs_workflow_runs WHERE id = p_run;
    RETURN jsonb_build_object('claimed', false, 'reason', 'not_claimable', 'state', v_run.state, 'attempts', v_run.attempts);
  END IF;
  SELECT * INTO v_obj FROM public.nrs_objectives WHERE id = v_run.objective_id;
  PERFORM public.nrs_audit(v_run.workspace_id, 'system', NULL, 'run.started', 'workflow_run', p_run::text,
    'attempt ' || v_run.attempts || ' of ' || v_run.max_attempts, 'run_request:' || v_run.requested_by);
  RETURN jsonb_build_object('claimed', true, 'run_id', v_run.id, 'workspace_id', v_run.workspace_id,
    'objective_id', v_obj.id, 'icp', v_obj.icp, 'offer', v_obj.offer, 'title', v_obj.title,
    'restrictions', v_obj.restrictions, 'attempt', v_run.attempts, 'requested_by', v_run.requested_by);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_worker_may_continue(p_run uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.nrs_workflow_runs r JOIN public.nrs_workspaces w ON w.id = r.workspace_id
      JOIN public.nrs_objectives o ON o.id = r.objective_id JOIN public.nrs_service_instances i ON i.id = o.instance_id
     WHERE r.id = p_run AND r.state = 'running' AND NOT w.paused AND i.status = 'active'
       AND (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1));
$$;

CREATE OR REPLACE FUNCTION public.nrs_worker_finish(p_run uuid, p_ok boolean, p_summary jsonb, p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_run record;
BEGIN
  UPDATE public.nrs_workflow_runs
     SET state = CASE WHEN p_ok THEN 'succeeded' ELSE 'failed' END, finished_at = now(), lease_expires_at = NULL,
         summary = COALESCE(p_summary, '{}'::jsonb), error = CASE WHEN p_ok THEN NULL ELSE left(p_error, 500) END
   WHERE id = p_run AND state = 'running'
  RETURNING * INTO v_run;
  IF NOT FOUND THEN RETURN; END IF;
  DELETE FROM public.nrs_run_tokens WHERE run_id = p_run;
  PERFORM public.nrs_audit(v_run.workspace_id, 'system', NULL, CASE WHEN p_ok THEN 'run.succeeded' ELSE 'run.failed' END,
    'workflow_run', p_run::text, COALESCE(p_error, ''), 'run_request:' || v_run.requested_by, COALESCE(p_summary, '{}'::jsonb));
END $$;

-- ---------------------------------------------------------------- grants + RLS
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nrs_service_definitions','nrs_workspaces','nrs_memberships','nrs_admins','nrs_controls',
    'nrs_service_instances','nrs_objectives','nrs_workflow_runs','nrs_run_tokens','nrs_evidence_records',
    'nrs_opportunities','nrs_approvals','nrs_audit_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT SELECT ON public.nrs_service_definitions TO anon, authenticated;
GRANT SELECT ON public.nrs_controls TO authenticated;
GRANT SELECT ON public.nrs_workspaces, public.nrs_memberships, public.nrs_service_instances, public.nrs_objectives,
  public.nrs_workflow_runs, public.nrs_evidence_records, public.nrs_opportunities, public.nrs_approvals,
  public.nrs_audit_events TO authenticated;
GRANT SELECT ON public.nrs_admins TO authenticated;

DROP POLICY IF EXISTS nrs_defs_read ON public.nrs_service_definitions;
CREATE POLICY nrs_defs_read ON public.nrs_service_definitions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS nrs_controls_read ON public.nrs_controls;
CREATE POLICY nrs_controls_read ON public.nrs_controls FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS nrs_admins_self ON public.nrs_admins;
CREATE POLICY nrs_admins_self ON public.nrs_admins FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS nrs_ws_read ON public.nrs_workspaces;
CREATE POLICY nrs_ws_read ON public.nrs_workspaces FOR SELECT TO authenticated USING (public.nrs_can_read(id));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nrs_memberships','nrs_service_instances','nrs_objectives','nrs_workflow_runs',
    'nrs_evidence_records','nrs_opportunities','nrs_approvals','nrs_audit_events'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id))', t || '_read', t);
  END LOOP;
END $$;
-- Platform-level audit rows (workspace_id NULL) are visible to admins only.
DROP POLICY IF EXISTS nrs_audit_platform_read ON public.nrs_audit_events;
CREATE POLICY nrs_audit_platform_read ON public.nrs_audit_events FOR SELECT TO authenticated
  USING (workspace_id IS NULL AND public.nrs_is_admin());

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'nrs_forbid_mutation()','nrs_is_admin()','nrs_role(uuid)','nrs_can_read(uuid)','nrs_require_manager(uuid)',
    'nrs_audit(uuid,text,uuid,text,text,text,text,text,jsonb)','nrs_new_token(uuid)',
    'nrs_create_workspace(text)','nrs_activate_service(uuid,text,text)','nrs_set_instance_status(uuid,text,text)',
    'nrs_create_objective(uuid,text,text,integer,date,text,jsonb,integer,text)','nrs_request_run(uuid,text)',
    'nrs_retry_run(uuid)','nrs_decide_approval(uuid,text,text)','nrs_set_opportunity_status(uuid,text)',
    'nrs_set_workspace_paused(uuid,boolean,text)','nrs_admin_set_global(boolean,text)',
    'nrs_worker_claim(uuid,text)','nrs_worker_may_continue(uuid)','nrs_worker_finish(uuid,boolean,jsonb,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
-- RLS helpers must be callable by the policy's role.
GRANT EXECUTE ON FUNCTION public.nrs_is_admin(), public.nrs_role(uuid), public.nrs_can_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_create_workspace(text), public.nrs_activate_service(uuid,text,text),
  public.nrs_set_instance_status(uuid,text,text),
  public.nrs_create_objective(uuid,text,text,integer,date,text,jsonb,integer,text),
  public.nrs_request_run(uuid,text), public.nrs_retry_run(uuid), public.nrs_decide_approval(uuid,text,text),
  public.nrs_set_opportunity_status(uuid,text), public.nrs_set_workspace_paused(uuid,boolean,text),
  public.nrs_admin_set_global(boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_worker_claim(uuid,text), public.nrs_worker_may_continue(uuid),
  public.nrs_worker_finish(uuid,boolean,jsonb,text), public.nrs_audit(uuid,text,uuid,text,text,text,text,text,jsonb)
  TO service_role;

-- ---------------------------------------------------------------- seed admin (by email, no hardcoded id)
INSERT INTO public.nrs_admins(user_id)
SELECT id FROM auth.users WHERE lower(email) = 'chayson@niterun.com'
ON CONFLICT DO NOTHING;
