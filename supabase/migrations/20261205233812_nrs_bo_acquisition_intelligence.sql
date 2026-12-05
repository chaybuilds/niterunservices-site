-- Acquisition intelligence: a hiring signal is research, not customer demand or permission to contact.
ALTER TABLE public.nrs_service_demand DROP CONSTRAINT nrs_service_demand_category_check;
ALTER TABLE public.nrs_service_demand ADD CONSTRAINT nrs_service_demand_category_check CHECK(category IN ('cleaning','turnover','detailing','lawn','cleanout','facilities','other','business_ops'));
CREATE TABLE public.nrs_bo_prospects(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 company text NOT NULL CHECK(char_length(company) BETWEEN 2 AND 120),company_key text GENERATED ALWAYS AS (lower(btrim(company))) STORED,
 segment text NOT NULL CHECK(segment IN ('home_services','property_management','ecommerce','professional_services','outsourcing_partner','other')),
 signal_type text NOT NULL CHECK(signal_type IN ('hiring_signal','customer_inquiry','partner_referral','manual_research')),
 source_url text NOT NULL CHECK(char_length(source_url) BETWEEN 10 AND 500 AND source_url ~ '^https://[^[:space:]]+$'),
 observed_on date NOT NULL,signal_summary text NOT NULL CHECK(char_length(signal_summary) BETWEEN 10 AND 800),
 possible_scope text[] NOT NULL CHECK(cardinality(possible_scope) BETWEEN 1 AND 4 AND possible_scope <@ ARRAY['data_cleanup','workload_report','request_triage','response_draft']::text[]),
 stage text NOT NULL DEFAULT 'researched' CHECK(stage IN ('researched','contact_ready','contacted','conversation','qualified','proposal','contracted','closed_lost')),
 estimated_fee_cents int NOT NULL CHECK(estimated_fee_cents BETWEEN 0 AND 10000000),
 estimated_cost_cents int NOT NULL CHECK(estimated_cost_cents BETWEEN 0 AND 10000000),
 acquisition_cost_cents int NOT NULL CHECK(acquisition_cost_cents BETWEEN 0 AND 1000000),
 downside_cents int NOT NULL CHECK(downside_cents BETWEEN 0 AND 1000000),
 linked_contract uuid,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(linked_contract,workspace_id) REFERENCES public.nrs_bo_contracts(id,workspace_id) ON DELETE RESTRICT,
 UNIQUE(workspace_id,company_key),UNIQUE(workspace_id,source_url),UNIQUE(linked_contract)
);
CREATE TABLE public.nrs_bo_sales_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 prospect_id uuid NOT NULL REFERENCES public.nrs_bo_prospects(id) ON DELETE RESTRICT,from_stage text,to_stage text NOT NULL,
 evidence_note text NOT NULL CHECK(char_length(evidence_note) BETWEEN 5 AND 500),actor uuid NOT NULL,observed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX nrs_bo_prospects_workspace ON public.nrs_bo_prospects(workspace_id,stage);
CREATE INDEX nrs_bo_sales_event_workspace ON public.nrs_bo_sales_events(workspace_id,observed_at DESC);
CREATE TRIGGER nrs_bo_sales_events_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_sales_events FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
ALTER TABLE public.nrs_bo_prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_sales_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_bo_prospects,public.nrs_bo_sales_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nrs_bo_prospects,public.nrs_bo_sales_events TO authenticated;
CREATE POLICY nrs_bo_prospect_manager_read ON public.nrs_bo_prospects FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_sales_event_manager_read ON public.nrs_bo_sales_events FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));

CREATE FUNCTION nrs_bo_private.sales_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;p public.nrs_bo_prospects%ROWTYPE;c public.nrs_bo_contracts%ROWTYPE;v uuid;v_scope text[];v_note text;v_stage text;expected text;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>5000 THEN RAISE EXCEPTION 'invalid input'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;PERFORM public.nrs_require_manager(p_workspace);
 v_note:=btrim(coalesce(p_payload->>'evidence_note',''));
 IF char_length(v_note) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'evidence note required'; END IF;
 IF p_action='record_signal' THEN
  IF jsonb_typeof(p_payload->'possible_scope') IS DISTINCT FROM 'array' OR p_payload->'confirmed_source_review' IS DISTINCT FROM 'true'::jsonb OR (p_payload->>'observed_on')::date>current_date OR (p_payload->>'observed_on')::date<current_date-180 THEN RAISE EXCEPTION 'reviewed recent source required'; END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_scope FROM jsonb_array_elements_text(p_payload->'possible_scope') z(x);
  INSERT INTO public.nrs_bo_prospects(workspace_id,company,segment,signal_type,source_url,observed_on,signal_summary,possible_scope,estimated_fee_cents,estimated_cost_cents,acquisition_cost_cents,downside_cents,created_by)
  VALUES(p_workspace,btrim(p_payload->>'company'),p_payload->>'segment',p_payload->>'signal_type',btrim(p_payload->>'source_url'),(p_payload->>'observed_on')::date,btrim(p_payload->>'signal_summary'),v_scope,
   (p_payload->>'estimated_fee_cents')::int,(p_payload->>'estimated_cost_cents')::int,(p_payload->>'acquisition_cost_cents')::int,(p_payload->>'downside_cents')::int,u)
  ON CONFLICT(workspace_id,company_key) DO NOTHING RETURNING id INTO v;
  IF v IS NULL THEN SELECT id INTO v FROM public.nrs_bo_prospects WHERE workspace_id=p_workspace AND company_key=lower(btrim(p_payload->>'company'));RETURN v; END IF;
  INSERT INTO public.nrs_bo_sales_events(workspace_id,prospect_id,to_stage,evidence_note,actor) VALUES(p_workspace,v,'researched',v_note,u);RETURN v;
 ELSIF p_action='record_outcome' THEN
  SELECT * INTO p FROM public.nrs_bo_prospects WHERE workspace_id=p_workspace AND id=(p_payload->>'prospect_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'prospect not found'; END IF;
  v_stage:=p_payload->>'stage';
  expected:=CASE p.stage WHEN 'researched' THEN 'contact_ready' WHEN 'contact_ready' THEN 'contacted' WHEN 'contacted' THEN 'conversation' WHEN 'conversation' THEN 'qualified' WHEN 'qualified' THEN 'proposal' WHEN 'proposal' THEN 'contracted' END;
  IF p.stage IN ('contracted','closed_lost') OR v_stage IS NULL OR (v_stage<>'closed_lost' AND v_stage IS DISTINCT FROM expected) THEN RAISE EXCEPTION 'invalid evidence transition'; END IF;
  IF v_stage='contracted' THEN
   SELECT * INTO c FROM public.nrs_bo_contracts WHERE id=(p_payload->>'contract_id')::uuid AND workspace_id=p_workspace;
   IF NOT FOUND OR NOT nrs_bo_private.contract_current(c) THEN RAISE EXCEPTION 'current scoped contract required'; END IF;
   UPDATE public.nrs_bo_prospects SET linked_contract=c.id,stage=v_stage,updated_at=now() WHERE id=p.id;
  ELSE UPDATE public.nrs_bo_prospects SET stage=v_stage,updated_at=now() WHERE id=p.id; END IF;
  INSERT INTO public.nrs_bo_sales_events(workspace_id,prospect_id,from_stage,to_stage,evidence_note,actor) VALUES(p_workspace,p.id,p.stage,v_stage,v_note,u);RETURN p.id;
 END IF;
 RAISE EXCEPTION 'unsupported sales command';
END $$;
CREATE FUNCTION nrs_bo_private.sales_summary(p_workspace uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v jsonb;
BEGIN
 PERFORM public.nrs_require_manager(p_workspace);
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO v FROM (
  SELECT segment,count(*) AS researched,
   count(*) FILTER(WHERE stage='closed_lost') AS closed_lost,
   count(*) FILTER(WHERE stage='contracted') AS contracted,
   count(*) FILTER(WHERE stage='contracted' AND EXISTS(SELECT 1 FROM public.nrs_bo_periods b WHERE b.contract_id=p.linked_contract AND b.workspace_id=p_workspace AND b.verified_live AND b.funding_state='funded' AND NOT b.frozen)) AS live_funded
  FROM public.nrs_bo_prospects p WHERE workspace_id=p_workspace GROUP BY segment ORDER BY segment
 )x;RETURN jsonb_build_object('cohorts',v,'observed_at',now(),'evidence','workspace recorded sales stages and current live processor funding');
END $$;
CREATE FUNCTION nrs_bo_private.budget_summary(p_workspace uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v jsonb;ready bool;
BEGIN
 PERFORM public.nrs_require_manager(p_workspace);
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO v FROM (
  SELECT p.id AS period_id,CASE WHEN p.verified_live AND p.funding_state='funded' AND NOT p.frozen THEN least(p.model_cap_cents,greatest(0,p.net_cents-p.other_reserve_cents)) ELSE 0 END AS cap_cents,
   (SELECT coalesce(sum(j.charged_cents),0) FROM public.nrs_bo_frontier_jobs j WHERE j.period_id=p.id) AS charged_cents,
   (SELECT coalesce(sum(greatest(0,j.reserved_cents-j.charged_cents)),0) FROM public.nrs_bo_frontier_jobs j WHERE j.period_id=p.id AND j.state IN ('dispatched','uncertain')) AS held_cents,
   coalesce(p.observed_at>=now()-interval '5 minutes',false) AS fresh, p.frozen
   FROM public.nrs_bo_periods p WHERE workspace_id=p_workspace ORDER BY created_at DESC LIMIT 100
 )x;
 SELECT coalesce(enabled AND allowed_workspace=p_workspace AND qualification_expires>now(),false) INTO ready FROM nrs_bo_private.runtime_policy WHERE id=1;
 RETURN jsonb_build_object('periods',v,'database_policy_ready',coalesce(ready,false),'observed_at',now());
END $$;

CREATE FUNCTION nrs_bo_private.worker_candidates(p_limit int) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
  SELECT j.id AS job_id,j.period_id FROM public.nrs_bo_frontier_jobs j
   JOIN public.nrs_bo_periods p ON p.id=j.period_id AND p.workspace_id=j.workspace_id
   JOIN public.nrs_workspaces w ON w.id=j.workspace_id
   JOIN public.nrs_bo_contracts c ON c.id=p.contract_id AND c.workspace_id=p.workspace_id
   JOIN nrs_bo_private.runtime_policy pol ON pol.id=1 AND pol.allowed_workspace=j.workspace_id
   WHERE j.state='queued' AND pol.enabled AND pol.qualification_expires>now() AND NOT w.paused AND NOT p.frozen AND p.session_id LIKE 'cs_live_%'
    AND current_date>=p.starts_on AND current_date<p.ends_on AND nrs_bo_private.contract_current(c)
    AND coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false)
   ORDER BY j.created_at,j.id LIMIT least(greatest(coalesce(p_limit,1),1),5)
 )x
$$;

REVOKE ALL ON FUNCTION nrs_bo_private.sales_command(uuid,text,jsonb),nrs_bo_private.sales_summary(uuid),nrs_bo_private.budget_summary(uuid),nrs_bo_private.worker_candidates(int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.sales_command(uuid,text,jsonb),nrs_bo_private.sales_summary(uuid),nrs_bo_private.budget_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION nrs_bo_private.worker_candidates(int) TO service_role;
CREATE FUNCTION public.nrs_bo_sales_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.sales_command(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_bo_sales_summary(p_workspace uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.sales_summary(p_workspace) $$;
CREATE FUNCTION public.nrs_bo_budget_summary(p_workspace uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.budget_summary(p_workspace) $$;
CREATE FUNCTION public.nrs_bo_worker_candidates(p_limit int) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.worker_candidates(p_limit) $$;
REVOKE ALL ON FUNCTION public.nrs_bo_sales_command(uuid,text,jsonb),public.nrs_bo_sales_summary(uuid),public.nrs_bo_budget_summary(uuid),public.nrs_bo_worker_candidates(int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_bo_sales_command(uuid,text,jsonb),public.nrs_bo_sales_summary(uuid),public.nrs_bo_budget_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_bo_worker_candidates(int) TO service_role;
