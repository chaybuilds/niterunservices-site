-- Universal enterprise provisioning: private workspace first, commercial release separately.
CREATE TABLE public.nrs_ep_packages(
 id text NOT NULL, version int NOT NULL CHECK(version>0),name text NOT NULL,market_scope text NOT NULL CHECK(market_scope IN ('local','national')),
 description text NOT NULL,planned_price_cents int NOT NULL CHECK(planned_price_cents>0),planned_cost_cents int NOT NULL CHECK(planned_cost_cents>=0),
 planned_volume int NOT NULL CHECK(planned_volume BETWEEN 1 AND 10000),workflow_manifest jsonb NOT NULL CHECK(jsonb_typeof(workflow_manifest)='array'),
 qualification_note text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(id,version)
);
INSERT INTO public.nrs_ep_packages(id,version,name,market_scope,description,planned_price_cents,planned_cost_cents,planned_volume,workflow_manifest,qualification_note) VALUES
('cleaning',1,'Residential cleaning','local','Recurring residential cleaning, with qualified local providers.',15900,9900,20,'["Provider screening","Recurring scheduling","Room checklist and photo QA"]'::jsonb,'Confirm local service coverage and provider readiness.'),
('turnover',1,'Rental turnover','local','Property turnover cleaning and readiness checks.',19900,14000,15,'["Property manager relationships","Turnover scheduling","Inspection and exception handling"]'::jsonb,'Validate host requirements and reliable turnover providers.'),
('detailing',1,'Mobile detailing','local','Vehicle detailing coordinated with qualified mobile providers.',15000,10500,20,'["Service radius","Vehicle condition and pricing","Provider quality evidence"]'::jsonb,'Verify mobile service capacity, site access and coverage.'),
('lawn',1,'Lawn care','local','Recurring lawn maintenance and seasonal property care.',8000,5500,30,'["Service-area routing","Recurring maintenance","Weather and quality exceptions"]'::jsonb,'Validate service coverage and qualified equipment operators.'),
('cleanout',1,'Property cleanout','local','Scoped nonhazardous property cleanout coordination.',30000,22500,8,'["Scope inspection","Disposal and licensing checks","Provider and disposal documentation"]'::jsonb,'Exclude hazardous waste; verify disposal and insured capacity.'),
('facilities',1,'Commercial facilities','local','Recurring commercial facilities service coordination.',200000,150000,4,'["Commercial contract scope","Qualified service providers","Inspection and service-level reporting"]'::jsonb,'Validate licensing, service contract and subcontractor coverage.'),
('business_ops',1,'Managed business operations','national','Remote, scoped back-office work with reviewed automation and frontier drafting when qualified.',150000,90000,5,'["Evidence-reviewed acquisition","Scoped client work queue","Human QA and funded model routing"]'::jsonb,'Qualify delivery, client consent, secure integrations and funded execution.');
CREATE TABLE public.nrs_ep_units(
 workspace_id uuid PRIMARY KEY REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 package_id text NOT NULL,package_version int NOT NULL,
 created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,request_key uuid NOT NULL,
 initial_brand text NOT NULL CHECK(char_length(initial_brand) BETWEEN 2 AND 80),
 city text NOT NULL CHECK(char_length(city) BETWEEN 2 AND 80),state text NOT NULL CHECK(state=ANY(ARRAY['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'])),
 review_state text NOT NULL DEFAULT 'setup' CHECK(review_state IN ('setup','review_requested','reviewed_internal')),
 planned_price_cents int NOT NULL CHECK(planned_price_cents BETWEEN 100 AND 10000000),
 planned_cost_cents int NOT NULL CHECK(planned_cost_cents BETWEEN 0 AND 10000000),
 planned_volume int NOT NULL CHECK(planned_volume BETWEEN 1 AND 10000),
 planned_acquisition_cents int NOT NULL DEFAULT 0 CHECK(planned_acquisition_cents BETWEEN 0 AND 10000000),
 review_note text NOT NULL DEFAULT '' CHECK(char_length(review_note)<=500),
 last_review_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(package_id,package_version) REFERENCES public.nrs_ep_packages(id,version) ON DELETE RESTRICT,
 UNIQUE(created_by,request_key)
);
CREATE TABLE public.nrs_ep_setup(
 workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 item_key text NOT NULL CHECK(item_key IN ('scope','economics','compliance','acquisition','fulfillment','security')),
 label text NOT NULL,guidance text NOT NULL,sort int NOT NULL,
 evidence_note text NOT NULL DEFAULT '' CHECK(char_length(evidence_note)<=500),recorded_by uuid,recorded_at timestamptz,
 PRIMARY KEY(workspace_id,item_key)
);
CREATE TABLE public.nrs_ep_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('unit.provisioned','setup.recorded','economics.updated','review.requested','review.withdrawn','review.internal','review.returned')),
 actor uuid NOT NULL,evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=4000),observed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nrs_ep_observations(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES public.nrs_ep_units(workspace_id) ON DELETE RESTRICT,
 observed_on date NOT NULL DEFAULT current_date,observed_at timestamptz NOT NULL DEFAULT now(),snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 UNIQUE(workspace_id,observed_on)
);
CREATE INDEX nrs_ep_events_ws ON public.nrs_ep_events(workspace_id,observed_at DESC);
CREATE INDEX nrs_ep_units_review ON public.nrs_ep_units(last_review_at);
CREATE TRIGGER nrs_ep_packages_immutable BEFORE UPDATE OR DELETE ON public.nrs_ep_packages FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE TRIGGER nrs_ep_events_immutable BEFORE UPDATE OR DELETE ON public.nrs_ep_events FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE TRIGGER nrs_ep_observations_immutable BEFORE UPDATE OR DELETE ON public.nrs_ep_observations FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
ALTER TABLE public.nrs_ep_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_ep_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_ep_setup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_ep_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_ep_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_ep_packages,public.nrs_ep_units,public.nrs_ep_setup,public.nrs_ep_events,public.nrs_ep_observations FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nrs_ep_packages,public.nrs_ep_units,public.nrs_ep_setup,public.nrs_ep_events,public.nrs_ep_observations TO authenticated;
CREATE POLICY nrs_ep_package_catalog ON public.nrs_ep_packages FOR SELECT TO authenticated USING(true);
CREATE POLICY nrs_ep_units_manager ON public.nrs_ep_units FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_ep_setup_manager ON public.nrs_ep_setup FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_ep_events_manager ON public.nrs_ep_events FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_ep_obs_manager ON public.nrs_ep_observations FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));

-- New provisioned units have a database-enforced commercial hold, not a UI-only promise.
-- Existing workspaces are unaffected. No commercial release operation exists in this migration.
CREATE FUNCTION nrs_bo_private.ep_hold() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.nrs_ep_units u WHERE u.workspace_id=NEW.workspace_id) THEN
  IF TG_TABLE_NAME='nrs_storefronts' THEN
   IF NEW.active OR NEW.card_payments THEN RAISE EXCEPTION 'enterprise launch hold: private storefront only' USING ERRCODE='55000'; END IF;
  ELSIF TG_TABLE_NAME='nrs_bo_periods' THEN
   IF NEW.session_id IS NOT NULL OR NEW.verified_live OR NEW.funding_state='funded' THEN RAISE EXCEPTION 'enterprise launch hold: no payment or hosted work' USING ERRCODE='55000'; END IF;
  ELSE
   RAISE EXCEPTION 'enterprise launch hold: commercial execution requires separately qualified release' USING ERRCODE='55000';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ep_hold() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER nrs_ep_hold_storefront BEFORE INSERT OR UPDATE ON public.nrs_storefronts FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_quotes BEFORE INSERT ON public.nrs_quotes FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_orders BEFORE INSERT ON public.nrs_orders FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_instances BEFORE INSERT OR UPDATE ON public.nrs_service_instances FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_exec_grants BEFORE INSERT ON public.nrs_executive_grants FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_client_grants BEFORE INSERT OR UPDATE ON public.nrs_bo_client_grants FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_periods BEFORE INSERT OR UPDATE ON public.nrs_bo_periods FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_plans BEFORE INSERT ON public.nrs_plans FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();
CREATE TRIGGER nrs_ep_hold_frontier BEFORE INSERT ON public.nrs_bo_frontier_jobs FOR EACH ROW EXECUTE FUNCTION nrs_bo_private.ep_hold();

CREATE FUNCTION nrs_bo_private.ep_provision(p_request uuid,p_package text,p_version int,p_brand text,p_city text,p_state text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();w uuid;old public.nrs_ep_units%ROWTYPE;p public.nrs_ep_packages%ROWTYPE;b text:=btrim(p_brand);c text:=btrim(p_city);s text:=upper(btrim(p_state));
BEGIN
 IF u IS NULL OR p_request IS NULL OR p_package IS NULL OR p_version IS NULL OR b IS NULL OR char_length(b) NOT BETWEEN 2 AND 80 OR c IS NULL OR char_length(c) NOT BETWEEN 2 AND 80 OR s IS NULL THEN RAISE EXCEPTION 'confirmed account and valid unit identity required'; END IF;
 -- Serialize this provisioning path per account, and reuse the existing workspace creation limit.
 PERFORM 1 FROM auth.users WHERE id=u AND email_confirmed_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'confirmed account required' USING ERRCODE='42501'; END IF;
 SELECT * INTO old FROM public.nrs_ep_units WHERE created_by=u AND request_key=p_request;
 IF FOUND THEN
  IF old.package_id IS DISTINCT FROM p_package OR old.package_version IS DISTINCT FROM p_version OR old.initial_brand IS DISTINCT FROM b OR old.city IS DISTINCT FROM c OR old.state IS DISTINCT FROM s THEN RAISE EXCEPTION 'request key conflict'; END IF;
  PERFORM public.nrs_require_manager(old.workspace_id);RETURN old.workspace_id;
 END IF;
 SELECT * INTO p FROM public.nrs_ep_packages WHERE id=p_package AND version=p_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown package/version'; END IF;
 IF EXISTS(SELECT 1 FROM public.nrs_ep_units x WHERE x.created_by=u AND lower(x.initial_brand)=lower(b)) THEN RAISE EXCEPTION 'business label already exists in your portfolio'; END IF;
 w:=public.nrs_create_workspace(b);
 INSERT INTO public.nrs_ep_units(workspace_id,package_id,package_version,created_by,request_key,initial_brand,city,state,planned_price_cents,planned_cost_cents,planned_volume)
 VALUES(w,p.id,p.version,u,p_request,b,c,s,p.planned_price_cents,p.planned_cost_cents,p.planned_volume);
 PERFORM public.nrs_upsert_business_profile(w,'service-business',b,'',p.description,NULL,NULL,jsonb_build_array(jsonb_build_object('city',c,'state',s,'market_scope',p.market_scope)));
 IF p.market_scope='local' THEN
  INSERT INTO public.nrs_storefronts(slug,workspace_id,enterprise_type,brand,city,state,active,card_payments)
  VALUES('unit-'||replace(w::text,'-',''),w,p.id,b,c,s,false,false);
 END IF;
 INSERT INTO public.nrs_ep_setup(workspace_id,item_key,label,guidance,sort) VALUES
 (w,'scope','Define your service','Agree exact services, exclusions, customers and geographic or remote coverage.',1),
 (w,'economics','Validate your economics','Review proposed price, real fulfillment costs, acquisition cost and contingency. Do not count estimates as revenue.',2),
 (w,'compliance','Verify business and legal readiness','Confirm business registration, tax, insurance, licenses and agreements where applicable; no ownership sale or earnings promise.',3),
 (w,'acquisition','Build your initial demand pipeline','Review public research or permissioned referrals; validate genuine demand and contact authority.',4),
 (w,'fulfillment','Prove delivery capacity',p.qualification_note,5),
 (w,'security','Verify payment and data boundaries','Confirm seller identity, processor and refund controls, safe access and qualified workforce. No spending or real customer execution yet.',6);
 INSERT INTO public.nrs_ep_events(workspace_id,kind,actor,evidence) VALUES(w,'unit.provisioned',u,jsonb_build_object('package',p.id,'version',p.version,'private_only',true,'external_actions',0,'spend_cents',0));
 RETURN w;
END $$;

CREATE FUNCTION nrs_bo_private.ep_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;x public.nrs_ep_units%ROWTYPE;note text;event_kind text;is_platform_review boolean:=p_action IN ('review_internal','return_review');
BEGIN
 IF is_platform_review THEN
  u:=auth.uid();IF u IS NULL OR NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'platform review authority required' USING ERRCODE='42501'; END IF;
 ELSE u:=public.nrs_require_manager(p_workspace);END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>3000 THEN RAISE EXCEPTION 'invalid command payload'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
 SELECT * INTO x FROM public.nrs_ep_units WHERE workspace_id=p_workspace FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'provisioned enterprise unavailable'; END IF;
 note:=btrim(coalesce(p_payload->>'note',''));
 IF note ~* '(sk_(live|test)_[a-z0-9_-]+|whsec_[a-z0-9_-]+|sb_secret_[a-z0-9_-]+|[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,})' THEN RAISE EXCEPTION 'use non-sensitive evidence references, not credentials or personal contact data'; END IF;
 IF p_action='record_setup' THEN
  IF x.review_state='review_requested' OR char_length(note) NOT BETWEEN 8 AND 500 THEN RAISE EXCEPTION 'withdraw pending review or provide evidence note'; END IF;
  UPDATE public.nrs_ep_setup SET evidence_note=note,recorded_by=u,recorded_at=now() WHERE workspace_id=p_workspace AND item_key=p_payload->>'item_key';
  IF NOT FOUND THEN RAISE EXCEPTION 'setup item unavailable'; END IF;
  UPDATE public.nrs_ep_units SET review_state='setup',review_note='' WHERE workspace_id=p_workspace;event_kind:='setup.recorded';
 ELSIF p_action='update_economics' THEN
  IF x.review_state='review_requested' THEN RAISE EXCEPTION 'withdraw pending review first'; END IF;
  UPDATE public.nrs_ep_units SET planned_price_cents=(p_payload->>'price_cents')::int,planned_cost_cents=(p_payload->>'cost_cents')::int,planned_volume=(p_payload->>'volume')::int,planned_acquisition_cents=(p_payload->>'acquisition_cents')::int,review_state='setup',review_note='' WHERE workspace_id=p_workspace;
  UPDATE public.nrs_ep_setup SET evidence_note='',recorded_by=NULL,recorded_at=NULL WHERE workspace_id=p_workspace AND item_key='economics';
  event_kind:='economics.updated';
 ELSIF p_action='request_review' THEN
  IF x.review_state<>'setup' OR char_length(note) NOT BETWEEN 8 AND 500 OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR EXISTS(SELECT 1 FROM public.nrs_ep_setup WHERE workspace_id=p_workspace AND recorded_at IS NULL) THEN RAISE EXCEPTION 'all six owner evidence records and explicit review request required'; END IF;
  UPDATE public.nrs_ep_units SET review_state='review_requested',review_note=note WHERE workspace_id=p_workspace;event_kind:='review.requested';
 ELSIF p_action='withdraw_review' THEN
  IF x.review_state<>'review_requested' THEN RAISE EXCEPTION 'no pending review'; END IF;
  UPDATE public.nrs_ep_units SET review_state='setup',review_note='' WHERE workspace_id=p_workspace;event_kind:='review.withdrawn';
 ELSIF is_platform_review THEN
  IF x.review_state<>'review_requested' OR char_length(note) NOT BETWEEN 8 AND 500 OR u=x.created_by THEN RAISE EXCEPTION 'pending review and independent reviewer required'; END IF;
  UPDATE public.nrs_ep_units SET review_state=CASE WHEN p_action='review_internal' THEN 'reviewed_internal' ELSE 'setup' END,review_note=note WHERE workspace_id=p_workspace;
  event_kind:=CASE WHEN p_action='review_internal' THEN 'review.internal' ELSE 'review.returned' END;
 ELSE RAISE EXCEPTION 'unsupported enterprise command'; END IF;
 INSERT INTO public.nrs_ep_events(workspace_id,kind,actor,evidence) VALUES(p_workspace,event_kind,u,jsonb_build_object('item_key',p_payload->>'item_key','note',note,'commercial_authority',false));
 RETURN jsonb_build_object('ok',true,'commercial_authority',false);
END $$;

-- Aggregate demand only. Small cohorts are suppressed; no contact, request text, ZIP or customer identifier leaves the platform.
CREATE FUNCTION nrs_bo_private.ep_observe(p_workspace uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x public.nrs_ep_units%ROWTYPE;p public.nrs_ep_packages%ROWTYPE;n bigint;q bigint;done int;next_item text;prospects int:=0;tasks int:=0;hold bool;enabled bool;
BEGIN
 SELECT * INTO x FROM public.nrs_ep_units WHERE workspace_id=p_workspace;
 IF NOT FOUND THEN RAISE EXCEPTION 'enterprise unavailable'; END IF;
 SELECT * INTO p FROM public.nrs_ep_packages WHERE id=x.package_id AND version=x.package_version;
 SELECT count(*) FILTER(WHERE status IN ('submitted','qualified')),count(*) FILTER(WHERE status='qualified') INTO n,q FROM public.nrs_service_demand
 WHERE category=x.package_id AND created_at>=now()-interval '90 days' AND (p.market_scope='national' OR (lower(btrim(city))=lower(x.city) AND state=x.state));
 SELECT count(*) FILTER(WHERE recorded_at IS NOT NULL) INTO done FROM public.nrs_ep_setup WHERE workspace_id=p_workspace;
 SELECT label INTO next_item FROM public.nrs_ep_setup WHERE workspace_id=p_workspace AND recorded_at IS NULL ORDER BY sort LIMIT 1;
 IF x.package_id='business_ops' THEN
  SELECT count(*) INTO prospects FROM public.nrs_bo_prospects WHERE workspace_id=p_workspace;
  SELECT count(*) INTO tasks FROM public.nrs_bo_tasks WHERE workspace_id=p_workspace AND state='accepted';
 END IF;
 SELECT paused INTO hold FROM public.nrs_workspaces WHERE id=p_workspace;
 SELECT global_execution_enabled INTO enabled FROM public.nrs_controls WHERE id=1;
 RETURN jsonb_build_object('setup_recorded',done,'setup_total',6,'review_state',x.review_state,
  'next_step',CASE WHEN hold OR NOT coalesce(enabled,false) THEN 'Execution paused; inspect controls' WHEN next_item IS NOT NULL THEN next_item WHEN x.review_state='review_requested' THEN 'Await independent internal review' WHEN x.review_state='reviewed_internal' THEN 'Separate commercial qualification required' ELSE 'Request internal review' END,
  'planned_monthly_revenue_cents',x.planned_price_cents::bigint*x.planned_volume,
  'planned_monthly_contribution_cents',(x.planned_price_cents::bigint-x.planned_cost_cents)*x.planned_volume-x.planned_acquisition_cents,
  'demand_90d',CASE WHEN n>=5 THEN n END,'qualified_90d',CASE WHEN q>=5 THEN q END,'demand_small_cohort_suppressed',n<5 OR q<5,
  'observed_prospect_records',prospects,'internally_accepted_tasks',tasks,
  'commercial_authority',false,'external_actions',0,'spend_cents',0,'observed_at',now());
END $$;
CREATE FUNCTION nrs_bo_private.ep_snapshot() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();v jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC),'[]'::jsonb) INTO v FROM (
 SELECT w.id AS workspace_id,w.name,m.role,w.paused,w.created_at,x.package_id,x.package_version,x.city,x.state,x.review_state,
 CASE WHEN m.role IN ('owner','admin') THEN x.review_note END AS review_note,
 CASE WHEN m.role IN ('owner','admin') THEN x.planned_price_cents END AS planned_price_cents,
 CASE WHEN m.role IN ('owner','admin') THEN x.planned_cost_cents END AS planned_cost_cents,
 CASE WHEN m.role IN ('owner','admin') THEN x.planned_volume END AS planned_volume,
 CASE WHEN m.role IN ('owner','admin') THEN x.planned_acquisition_cents END AS planned_acquisition_cents,
 CASE WHEN x.workspace_id IS NOT NULL AND m.role IN ('owner','admin') THEN nrs_bo_private.ep_observe(w.id) END AS intelligence,
 CASE WHEN x.workspace_id IS NOT NULL AND m.role IN ('owner','admin') THEN (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.sort) FROM public.nrs_ep_setup i WHERE i.workspace_id=w.id) END AS setup,
 CASE WHEN x.workspace_id IS NOT NULL AND m.role IN ('owner','admin') THEN (SELECT max(o.observed_at) FROM public.nrs_ep_observations o WHERE o.workspace_id=w.id) END AS last_observation_at
 FROM public.nrs_memberships m JOIN public.nrs_workspaces w ON w.id=m.workspace_id LEFT JOIN public.nrs_ep_units x ON x.workspace_id=w.id
 WHERE m.user_id=u ORDER BY w.created_at DESC LIMIT 100
 )r;
 RETURN jsonb_build_object('workspaces',v,'created_count',(SELECT count(*) FROM public.nrs_workspaces WHERE created_by=u),'workspace_limit',3,'commercial_release_available',false);
END $$;
CREATE FUNCTION nrs_bo_private.ep_tick() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x record;n int:=0;enabled bool;
BEGIN
 SELECT global_execution_enabled INTO enabled FROM public.nrs_controls WHERE id=1 FOR SHARE;
 IF NOT coalesce(enabled,false) THEN RETURN jsonb_build_object('processed',0,'stopped',true);END IF;
 FOR x IN SELECT u.workspace_id FROM public.nrs_ep_units u JOIN public.nrs_workspaces w ON w.id=u.workspace_id
  WHERE NOT w.paused AND NOT EXISTS(SELECT 1 FROM public.nrs_ep_observations o WHERE o.workspace_id=u.workspace_id AND o.observed_on=current_date)
  ORDER BY u.last_review_at NULLS FIRST,u.workspace_id LIMIT 20 FOR UPDATE OF u SKIP LOCKED LOOP
  INSERT INTO public.nrs_ep_observations(workspace_id,snapshot) VALUES(x.workspace_id,nrs_bo_private.ep_observe(x.workspace_id)) ON CONFLICT DO NOTHING;
  IF FOUND THEN UPDATE public.nrs_ep_units SET last_review_at=now() WHERE workspace_id=x.workspace_id;n:=n+1;END IF;
 END LOOP;
 RETURN jsonb_build_object('processed',n,'external_actions',0,'spend_cents',0,'stopped',false);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ep_provision(uuid,text,int,text,text,text),nrs_bo_private.ep_command(uuid,text,jsonb),nrs_bo_private.ep_observe(uuid),nrs_bo_private.ep_snapshot(),nrs_bo_private.ep_tick() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.ep_provision(uuid,text,int,text,text,text),nrs_bo_private.ep_command(uuid,text,jsonb),nrs_bo_private.ep_snapshot() TO authenticated;
CREATE FUNCTION public.nrs_ep_provision(p_request uuid,p_package text,p_version int,p_brand text,p_city text,p_state text) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ep_provision(p_request,p_package,p_version,p_brand,p_city,p_state) $$;
CREATE FUNCTION public.nrs_ep_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ep_command(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_ep_snapshot() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ep_snapshot() $$;
REVOKE ALL ON FUNCTION public.nrs_ep_provision(uuid,text,int,text,text,text),public.nrs_ep_command(uuid,text,jsonb),public.nrs_ep_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_ep_provision(uuid,text,int,text,text,text),public.nrs_ep_command(uuid,text,jsonb),public.nrs_ep_snapshot() TO authenticated;
-- Narrow platform reviewer queue: no customer contacts or credentials. Independent review never releases the hold.
CREATE FUNCTION nrs_bo_private.ep_review_queue() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();v jsonb;
BEGIN
 IF u IS NULL OR NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'platform review authority required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) INTO v FROM (
 SELECT x.workspace_id,w.name,x.package_id,x.package_version,x.city,x.state,x.review_note,x.created_at,
 (SELECT jsonb_agg(jsonb_build_object('label',i.label,'evidence_note',i.evidence_note,'recorded_at',i.recorded_at) ORDER BY i.sort) FROM public.nrs_ep_setup i WHERE i.workspace_id=x.workspace_id) setup
 FROM public.nrs_ep_units x JOIN public.nrs_workspaces w ON w.id=x.workspace_id WHERE x.review_state='review_requested' AND x.created_by<>u ORDER BY x.created_at LIMIT 50
 )r;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ep_review_queue() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.ep_review_queue() TO authenticated;
CREATE FUNCTION public.nrs_ep_review_queue() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ep_review_queue() $$;
REVOKE ALL ON FUNCTION public.nrs_ep_review_queue() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_ep_review_queue() TO authenticated;
-- Existing pg_cron installation only; local isolated fixtures do not install extensions.
DO $$ BEGIN
 IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
  PERFORM cron.schedule('nrs-enterprise-observations','15,45 * * * *','SELECT nrs_bo_private.ep_tick();');
 END IF;
END $$;
