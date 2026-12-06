-- Universal demand routing. Only opted-in verified buyers choose an independently approved enterprise.
-- New provisioned units remain under the existing launch hold; no commercial release or money movement.
CREATE TABLE public.nrs_da_capacity(
 workspace_id uuid PRIMARY KEY REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 requested_slots int NOT NULL CHECK(requested_slots BETWEEN 1 AND 20),
 proposed_by uuid NOT NULL, proposed_at timestamptz NOT NULL DEFAULT now(), proposal_note text NOT NULL CHECK(char_length(proposal_note) BETWEEN 8 AND 500),
 approved_slots int NOT NULL DEFAULT 0 CHECK(approved_slots BETWEEN 0 AND 20 AND approved_slots<=requested_slots),
 approved_by uuid,approved_until timestamptz,approval_note text NOT NULL DEFAULT '' CHECK(char_length(approval_note)<=500),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','paused')),
 CHECK(state<>'approved' OR (approved_slots>0 AND approved_by IS NOT NULL AND approved_by<>proposed_by AND approved_until IS NOT NULL))
);
CREATE TABLE public.nrs_da_claims(
 request_id uuid PRIMARY KEY REFERENCES public.nrs_service_demand(id) ON DELETE RESTRICT,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,claimed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nrs_da_referrals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL REFERENCES public.nrs_da_claims(request_id) ON DELETE RESTRICT,
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'offered' CHECK(state IN ('offered','accepted','declined','withdrawn','expired','customer_closed')),
 consent_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),outcome text CHECK(outcome IN ('contacted','not_contacted')),
 UNIQUE(request_id,workspace_id)
);
CREATE UNIQUE INDEX nrs_da_single_open ON public.nrs_da_referrals(request_id) WHERE state IN ('offered','accepted');
CREATE INDEX nrs_da_ref_workspace ON public.nrs_da_referrals(workspace_id,state,expires_at);
CREATE TABLE public.nrs_da_decisions(
 request_id uuid PRIMARY KEY REFERENCES public.nrs_service_demand(id) ON DELETE RESTRICT,evaluated_at timestamptz NOT NULL DEFAULT now(),
 eligible_count int NOT NULL CHECK(eligible_count>=0),candidate_ids uuid[] NOT NULL DEFAULT '{}',reason text NOT NULL
);
CREATE TABLE public.nrs_da_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,request_id uuid REFERENCES public.nrs_service_demand(id) ON DELETE RESTRICT,
 workspace_id uuid REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,referral_id uuid REFERENCES public.nrs_da_referrals(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('capacity.proposed','capacity.approved','capacity.paused','request.claimed','match.observed','referral.offered','referral.accepted','referral.declined','referral.withdrawn','referral.expired','referral.customer_closed')),
 actor uuid,evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=4000),observed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX nrs_da_event_request ON public.nrs_da_events(request_id,observed_at DESC);
CREATE INDEX nrs_da_decision_age ON public.nrs_da_decisions(evaluated_at);
CREATE TRIGGER nrs_da_events_immutable BEFORE UPDATE OR DELETE ON public.nrs_da_events FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
ALTER TABLE public.nrs_da_capacity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_da_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_da_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_da_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_da_events ENABLE ROW LEVEL SECURITY;
-- No raw table API at all; narrow scoped snapshots and actions only.
REVOKE ALL ON public.nrs_da_capacity,public.nrs_da_claims,public.nrs_da_referrals,public.nrs_da_decisions,public.nrs_da_events FROM PUBLIC,anon,authenticated;

-- Turnover v2 is a planning template, not an operating license, staffing commitment or advertised price.
INSERT INTO public.nrs_ep_packages(id,version,name,market_scope,description,planned_price_cents,planned_cost_cents,planned_volume,workflow_manifest,qualification_note)
VALUES('turnover',2,'Rental turnover','local','Time-bound rental changeover cleaning and readiness inspection for property managers and hosts.',19900,14000,15,
 '["Confirm turnover date, authorized access and checkout/check-in window","Record property size and written service scope; separate laundry, linen and replenishment","Verify insured provider capacity, backup coverage, access permissions and safe supplies","Use existing visit scheduling, checklist and before/after photo QA; escalate defects or missed deadlines","Review completed work with property manager; never store access codes in shared demand records","Record actual labor, laundry, transport, supplies, rework, payment and contribution; renew only proven capacity"]'::jsonb,
 'Independently confirm lawful business operation, service scope, insurance, property access authority, trained provider and backup availability, realistic same-day turnaround, secure access handling, QA and payment/refund controls. No launch from template completion.');

CREATE FUNCTION nrs_bo_private.da_buyer_current(p_request uuid,p_user uuid) RETURNS bool LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.nrs_da_claims c JOIN public.nrs_service_demand d ON d.id=c.request_id JOIN auth.users u ON u.id=c.user_id
 WHERE c.request_id=p_request AND c.user_id=p_user AND u.email_confirmed_at IS NOT NULL AND lower(btrim(u.email))=lower(btrim(d.contact_email)))
$$;
CREATE FUNCTION nrs_bo_private.da_eligible(p_workspace uuid,p_request uuid,p_ignore uuid DEFAULT NULL) RETURNS boolean
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(
 SELECT 1 FROM public.nrs_service_demand d JOIN public.nrs_storefronts s ON s.workspace_id=p_workspace
 JOIN public.nrs_workspaces w ON w.id=s.workspace_id JOIN public.nrs_da_capacity c ON c.workspace_id=w.id
 WHERE d.id=p_request AND d.status='qualified' AND d.consent_at IS NOT NULL AND d.created_at>=now()-interval '30 days'
 AND coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false)
 AND d.category IN ('cleaning','turnover','detailing','lawn','cleanout','facilities') AND s.enterprise_type=d.category
 AND s.active AND NOT w.paused AND lower(btrim(s.city))=lower(btrim(d.city)) AND s.state=d.state AND d.zip=ANY(s.service_zips)
 AND NOT EXISTS(SELECT 1 FROM public.nrs_ep_units x WHERE x.workspace_id=w.id)
 AND c.state='approved' AND c.approved_until>now() AND c.approved_by<>c.proposed_by
 AND EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=w.id AND m.user_id=c.proposed_by AND m.role IN ('owner','admin'))
 AND EXISTS(SELECT 1 FROM public.nrs_admins a WHERE a.user_id=c.approved_by)
 AND EXISTS(SELECT 1 FROM public.nrs_services v WHERE v.workspace_id=w.id AND v.active)
 AND EXISTS(SELECT 1 FROM public.nrs_providers p WHERE p.workspace_id=w.id AND p.status='active' AND p.has_insurance AND p.has_transport
  AND nullif(p.insurance_path,'') IS NOT NULL AND p.insurance_expires>=current_date AND nullif(p.id_path,'') IS NOT NULL AND p.agreement_accepted_at IS NOT NULL AND p.background_status='clear')
 AND (SELECT count(*) FROM public.nrs_da_referrals r WHERE r.workspace_id=w.id AND r.state IN ('offered','accepted') AND r.expires_at>now() AND r.id IS DISTINCT FROM p_ignore)<c.approved_slots
 )
$$;
CREATE FUNCTION nrs_bo_private.da_candidates(p_request uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('workspace_id',z.workspace_id,'brand',z.brand) ORDER BY z.open_referrals,z.last_offer NULLS FIRST,z.workspace_id),'[]'::jsonb) FROM (
 SELECT s.workspace_id,s.brand,c.approved_slots,
 (SELECT count(*) FROM public.nrs_da_referrals r WHERE r.workspace_id=s.workspace_id AND r.state IN ('offered','accepted') AND r.expires_at>now()) AS open_referrals,
 (SELECT max(r.consent_at) FROM public.nrs_da_referrals r WHERE r.workspace_id=s.workspace_id) AS last_offer
 FROM public.nrs_storefronts s JOIN public.nrs_da_capacity c ON c.workspace_id=s.workspace_id
 WHERE nrs_bo_private.da_eligible(s.workspace_id,p_request,NULL)
 AND NOT EXISTS(SELECT 1 FROM public.nrs_da_referrals r WHERE r.request_id=p_request AND r.workspace_id=s.workspace_id)
 ORDER BY open_referrals,last_offer NULLS FIRST,s.workspace_id LIMIT 10
 )z
$$;
CREATE FUNCTION nrs_bo_private.da_ref_current(r public.nrs_da_referrals) RETURNS bool LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT r.state IN ('offered','accepted') AND r.expires_at>now()
 AND nrs_bo_private.da_eligible(r.workspace_id,r.request_id,r.id)
 AND EXISTS(SELECT 1 FROM public.nrs_da_claims c WHERE c.request_id=r.request_id AND nrs_bo_private.da_buyer_current(c.request_id,c.user_id))
$$;

-- A request receipt key AND verified current email are required. No retroactive blanket sharing consent.
CREATE FUNCTION nrs_bo_private.da_claim(p_key uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();d uuid;
BEGIN
 IF u IS NULL OR p_key IS NULL THEN RAISE EXCEPTION 'verified request receipt and account required'; END IF;
 PERFORM pg_advisory_xact_lock(738901,1);
 SELECT r.id INTO d FROM public.nrs_service_demand r JOIN auth.users a ON a.id=u
 WHERE r.request_key=p_key AND a.email_confirmed_at IS NOT NULL AND lower(btrim(a.email))=lower(btrim(r.contact_email))
 AND r.consent_at IS NOT NULL AND r.created_at>=now()-interval '30 days' AND r.status IN ('submitted','qualified') FOR UPDATE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'verified request receipt and account required'; END IF;
 IF EXISTS(SELECT 1 FROM public.nrs_da_claims c WHERE c.request_id=d AND c.user_id=u) THEN RETURN d; END IF;
 IF EXISTS(SELECT 1 FROM public.nrs_da_claims c WHERE c.request_id=d) THEN RAISE EXCEPTION 'verified request receipt and account required'; END IF;
 INSERT INTO public.nrs_da_claims(request_id,user_id) VALUES(d,u);
 INSERT INTO public.nrs_da_events(request_id,kind,actor) VALUES(d,'request.claimed',u);
 RETURN d;
END $$;

CREATE FUNCTION nrs_bo_private.da_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();c public.nrs_da_capacity%ROWTYPE;r public.nrs_da_referrals%ROWTYPE;d uuid;w uuid;rid uuid;v_slots int;v_days int;note text;kind text;v_state text;
BEGIN
 IF u IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>3000 THEN RAISE EXCEPTION 'invalid authorized command'; END IF;
 PERFORM pg_advisory_xact_lock(738901,1);
 note:=btrim(coalesce(p_payload->>'note',''));
 IF note ~* '(sk_(live|test)_[a-z0-9_-]+|whsec_[a-z0-9_-]+|sb_secret_[a-z0-9_-]+|[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,})' THEN RAISE EXCEPTION 'only non-sensitive evidence references allowed'; END IF;
 IF p_action IN ('propose_capacity','approve_capacity','pause_capacity') THEN
  IF p_action='approve_capacity' THEN IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'platform review required'; END IF;
  ELSE PERFORM public.nrs_require_manager(p_workspace);END IF;
  PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'workspace unavailable'; END IF;
  IF p_action='propose_capacity' THEN
   PERFORM public.nrs_require_manager(p_workspace);
   v_slots:=(p_payload->>'slots')::int;
   IF char_length(note) NOT BETWEEN 8 AND 500 OR v_slots IS NULL OR v_slots NOT BETWEEN 1 AND 20 OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'capacity evidence required'; END IF;
   INSERT INTO public.nrs_da_capacity(workspace_id,requested_slots,proposed_by,proposal_note) VALUES(p_workspace,v_slots,u,note)
   ON CONFLICT(workspace_id) DO UPDATE SET requested_slots=EXCLUDED.requested_slots,proposed_by=u,proposed_at=now(),proposal_note=note,approved_slots=0,approved_by=NULL,approved_until=NULL,approval_note='',state='pending';
   kind:='capacity.proposed';
  ELSIF p_action='approve_capacity' THEN
   SELECT * INTO c FROM public.nrs_da_capacity WHERE workspace_id=p_workspace;
   v_slots:=(p_payload->>'slots')::int;v_days:=(p_payload->>'days')::int;
   IF NOT FOUND OR c.state<>'pending' OR EXISTS(SELECT 1 FROM public.nrs_ep_units WHERE workspace_id=p_workspace) OR u=c.proposed_by OR v_slots IS NULL OR v_slots NOT BETWEEN 1 AND c.requested_slots OR v_days IS NULL OR v_days NOT BETWEEN 1 AND 7 OR char_length(note) NOT BETWEEN 8 AND 500 OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'independent capacity review required'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id=s.workspace_id
     WHERE s.workspace_id=p_workspace AND s.active AND NOT w.paused AND s.enterprise_type IN ('cleaning','turnover','detailing','lawn','cleanout','facilities') AND cardinality(s.service_zips)>0
     AND EXISTS(SELECT 1 FROM public.nrs_services v WHERE v.workspace_id=w.id AND v.active)
     AND EXISTS(SELECT 1 FROM public.nrs_providers p WHERE p.workspace_id=w.id AND p.status='active' AND p.has_insurance AND p.has_transport
       AND nullif(p.insurance_path,'') IS NOT NULL AND p.insurance_expires>=current_date AND nullif(p.id_path,'') IS NOT NULL AND p.agreement_accepted_at IS NOT NULL AND p.background_status='clear')) THEN RAISE EXCEPTION 'active storefront, ZIP coverage, service and eligible provider records required';END IF;
   UPDATE public.nrs_da_capacity SET approved_slots=v_slots,approved_by=u,approved_until=now()+make_interval(days=>v_days),approval_note=note,state='approved' WHERE workspace_id=p_workspace;
   kind:='capacity.approved';
  ELSE
   UPDATE public.nrs_da_capacity SET state='paused',approved_slots=0,approved_until=NULL WHERE workspace_id=p_workspace;
   IF NOT FOUND THEN RAISE EXCEPTION 'capacity record unavailable'; END IF;kind:='capacity.paused';
  END IF;
  INSERT INTO public.nrs_da_events(workspace_id,kind,actor,evidence) VALUES(p_workspace,kind,u,jsonb_build_object('note',note,'slots',v_slots,'days',v_days));
  RETURN jsonb_build_object('ok',true,'commercial_release',false);
 END IF;
 IF p_action='choose_enterprise' THEN
  d:=(p_payload->>'request_id')::uuid;w:=(p_payload->>'workspace_id')::uuid;
  IF NOT nrs_bo_private.da_buyer_current(d,u) OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'verified customer and separate consent required'; END IF;
  -- Consistent lock order: global stop, demand, workspace. Serialize both request and slot reservation.
  PERFORM 1 FROM public.nrs_controls WHERE id=1 AND global_execution_enabled FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'allocation paused';END IF;
  PERFORM 1 FROM public.nrs_service_demand WHERE id=d FOR UPDATE;
  PERFORM 1 FROM public.nrs_workspaces WHERE id=w FOR UPDATE;
  IF NOT nrs_bo_private.da_buyer_current(d,u) OR NOT nrs_bo_private.da_eligible(w,d,NULL) THEN RAISE EXCEPTION 'current eligible capacity unavailable';END IF;
  WITH expired AS (UPDATE public.nrs_da_referrals SET state='expired',updated_at=now() WHERE request_id=d AND state IN ('offered','accepted') AND expires_at<=now() RETURNING id,request_id,workspace_id)
  INSERT INTO public.nrs_da_events(request_id,workspace_id,referral_id,kind) SELECT request_id,workspace_id,id,'referral.expired' FROM expired;
  IF EXISTS(SELECT 1 FROM public.nrs_da_referrals WHERE request_id=d AND state IN ('offered','accepted')) THEN RAISE EXCEPTION 'one open referral per request'; END IF;
  INSERT INTO public.nrs_da_referrals(request_id,workspace_id,expires_at) VALUES(d,w,now()+interval '24 hours') RETURNING id INTO rid;
  INSERT INTO public.nrs_da_events(request_id,workspace_id,referral_id,kind,actor,evidence) VALUES(d,w,rid,'referral.offered',u,jsonb_build_object('customer_choice',true,'share_scope','category, city, state, ZIP, timing and cadence only','booking',false));
  RETURN jsonb_build_object('ok',true,'referral_id',rid,'booking',false);
 END IF;
 rid:=(p_payload->>'referral_id')::uuid;
 SELECT request_id,workspace_id INTO d,w FROM public.nrs_da_referrals WHERE id=rid;
 IF NOT FOUND THEN RAISE EXCEPTION 'referral unavailable'; END IF;
 IF p_action IN ('accept_referral','decline_referral') THEN
  IF p_workspace IS DISTINCT FROM w THEN RAISE EXCEPTION 'referral unavailable'; END IF;PERFORM public.nrs_require_manager(w);
 ELSIF p_action IN ('withdraw_referral','close_referral') THEN
  IF NOT nrs_bo_private.da_buyer_current(d,u) THEN RAISE EXCEPTION 'referral unavailable'; END IF;
 ELSE RAISE EXCEPTION 'unsupported referral command';END IF;
 PERFORM 1 FROM public.nrs_controls WHERE id=1 FOR SHARE;
 PERFORM 1 FROM public.nrs_service_demand WHERE id=d FOR UPDATE;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=w FOR UPDATE;
 SELECT * INTO r FROM public.nrs_da_referrals WHERE id=rid FOR UPDATE;
 IF p_action IN ('accept_referral','decline_referral') THEN PERFORM public.nrs_require_manager(w);ELSE IF NOT nrs_bo_private.da_buyer_current(d,u) THEN RAISE EXCEPTION 'referral unavailable';END IF;END IF;
 IF p_action='accept_referral' THEN
  IF r.state<>'offered' OR NOT nrs_bo_private.da_ref_current(r) THEN RAISE EXCEPTION 'current offer unavailable';END IF;v_state:='accepted';
 ELSIF p_action='decline_referral' THEN
  IF r.state<>'offered' THEN RAISE EXCEPTION 'offer unavailable';END IF;v_state:='declined';
 ELSIF p_action='withdraw_referral' THEN
  IF r.state NOT IN ('offered','accepted') THEN RAISE EXCEPTION 'open referral required';END IF;v_state:='withdrawn';
 ELSE
  IF r.state<>'accepted' OR p_payload->>'outcome' IS NULL OR p_payload->>'outcome' NOT IN ('contacted','not_contacted') THEN RAISE EXCEPTION 'accepted referral and actual contact outcome required';END IF;v_state:='customer_closed';
 END IF;
 UPDATE public.nrs_da_referrals SET state=v_state,updated_at=now(),outcome=CASE WHEN v_state='customer_closed' THEN p_payload->>'outcome' END WHERE id=rid;
 INSERT INTO public.nrs_da_events(request_id,workspace_id,referral_id,kind,actor,evidence) VALUES(d,w,rid,'referral.'||v_state,u,jsonb_build_object('outcome',CASE WHEN v_state='customer_closed' THEN p_payload->>'outcome' END,'booking',false,'payment',false));
 RETURN jsonb_build_object('ok',true,'state',v_state,'booking',false);
END $$;

CREATE FUNCTION nrs_bo_private.da_snapshot(p_workspace uuid DEFAULT NULL) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();buyer jsonb;manager jsonb:=NULL;admin jsonb:=NULL;ws jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO ws FROM (SELECT w.id,w.name FROM public.nrs_memberships m JOIN public.nrs_workspaces w ON w.id=m.workspace_id WHERE m.user_id=u AND m.role IN ('owner','admin') ORDER BY w.name LIMIT 100)x;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO buyer FROM (
 SELECT d.id,d.category,d.city,d.state,d.status,d.created_at,
 CASE WHEN EXISTS(SELECT 1 FROM public.nrs_da_referrals r WHERE r.request_id=d.id AND r.state IN ('offered','accepted') AND r.expires_at>now()) THEN '[]'::jsonb ELSE nrs_bo_private.da_candidates(d.id) END candidates,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,'brand',s.brand,'expires_at',r.expires_at,'outcome',r.outcome,'available',nrs_bo_private.da_ref_current(r),'slug',CASE WHEN r.state='accepted' AND nrs_bo_private.da_ref_current(r) THEN s.slug END) ORDER BY r.consent_at DESC),'[]'::jsonb) FROM public.nrs_da_referrals r JOIN public.nrs_storefronts s ON s.workspace_id=r.workspace_id WHERE r.request_id=d.id) referrals
 FROM public.nrs_da_claims c JOIN public.nrs_service_demand d ON d.id=c.request_id WHERE c.user_id=u AND nrs_bo_private.da_buyer_current(d.id,u) ORDER BY c.claimed_at DESC LIMIT 50
 )x;
 IF p_workspace IS NOT NULL THEN
  PERFORM public.nrs_require_manager(p_workspace);
  SELECT jsonb_build_object('capacity',(SELECT jsonb_build_object('state',c.state,'requested_slots',c.requested_slots,'approved_slots',c.approved_slots,'approved_until',c.approved_until,'proposal_note',c.proposal_note,'approval_note',c.approval_note) FROM public.nrs_da_capacity c WHERE workspace_id=p_workspace),
   'launch_held',EXISTS(SELECT 1 FROM public.nrs_ep_units e WHERE e.workspace_id=p_workspace),
   'referrals',(SELECT coalesce(jsonb_agg(to_jsonb(y)),'[]'::jsonb) FROM (
    SELECT r.id,r.state,r.expires_at,d.category,d.city,d.state AS region,d.zip,d.timing,d.cadence
    FROM public.nrs_da_referrals r JOIN public.nrs_service_demand d ON d.id=r.request_id
    WHERE r.workspace_id=p_workspace AND nrs_bo_private.da_ref_current(r) ORDER BY r.consent_at DESC LIMIT 50)y),
   'outcomes',(SELECT jsonb_build_object('offered',count(*),'accepted_or_contacted',count(*) FILTER(WHERE r.state='accepted' OR r.outcome='contacted'),'customer_reported_contacted',count(*) FILTER(WHERE r.outcome='contacted'),'customer_reported_not_contacted',count(*) FILTER(WHERE r.outcome='not_contacted')) FROM public.nrs_da_referrals r WHERE r.workspace_id=p_workspace)) INTO manager;
 END IF;
 IF public.nrs_is_admin() THEN
  SELECT jsonb_build_object('capacities',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT w.name,c.workspace_id,c.requested_slots,c.approved_slots,c.state,c.proposal_note,c.approved_until,c.proposed_by=u AS own_proposal,EXISTS(SELECT 1 FROM public.nrs_ep_units e WHERE e.workspace_id=c.workspace_id) AS launch_held FROM public.nrs_da_capacity c JOIN public.nrs_workspaces w ON w.id=c.workspace_id ORDER BY c.proposed_at DESC LIMIT 100)x),
   'decisions',(SELECT coalesce(jsonb_agg(to_jsonb(y)),'[]'::jsonb) FROM (SELECT d.category,d.city,d.state,d.zip,a.eligible_count,a.reason,a.evaluated_at FROM public.nrs_da_decisions a JOIN public.nrs_service_demand d ON d.id=a.request_id WHERE d.status='qualified' ORDER BY a.evaluated_at DESC LIMIT 100)y),
   'totals',(SELECT jsonb_build_object('qualified_30d',count(*) FILTER(WHERE status='qualified' AND created_at>=now()-interval '30 days'),'requests_30d',count(*) FILTER(WHERE created_at>=now()-interval '30 days')) FROM public.nrs_service_demand),
   'open_referrals',(SELECT count(*) FROM public.nrs_da_referrals r WHERE nrs_bo_private.da_ref_current(r))) INTO admin;
 END IF;
 RETURN jsonb_build_object('buyer_requests',buyer,'workspaces',ws,'manager',manager,'admin',admin,'no_customer_contact_data_shared',true,'commercial_release',false);
END $$;

-- Bounded internal worker. Recommendations do not send messages or create referrals.
CREATE FUNCTION nrs_bo_private.da_tick() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE d record;r record;n int:=0;ex int:=0;cs jsonb;ids uuid[];old public.nrs_da_decisions%ROWTYPE;why text;
BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,1) THEN RETURN jsonb_build_object('busy',true,'processed',0,'external_actions',0,'spend_cents',0);END IF;
 IF NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1 FOR SHARE),false) THEN RETURN jsonb_build_object('stopped',true,'processed',0,'external_actions',0,'spend_cents',0);END IF;
 FOR r IN SELECT x.id,x.request_id,x.workspace_id FROM public.nrs_da_referrals x WHERE x.state IN ('offered','accepted') AND x.expires_at<=now() ORDER BY x.expires_at LIMIT 100 FOR UPDATE OF x SKIP LOCKED LOOP
  UPDATE public.nrs_da_referrals SET state='expired',updated_at=now() WHERE id=r.id;
  INSERT INTO public.nrs_da_events(request_id,workspace_id,referral_id,kind) VALUES(r.request_id,r.workspace_id,r.id,'referral.expired');ex:=ex+1;
 END LOOP;
 FOR d IN SELECT x.id,x.category FROM public.nrs_service_demand x LEFT JOIN public.nrs_da_decisions a ON a.request_id=x.id
  WHERE x.status='qualified' AND x.created_at>=now()-interval '30 days' AND (a.evaluated_at IS NULL OR a.evaluated_at<now()-interval '1 hour')
  ORDER BY a.evaluated_at NULLS FIRST,x.created_at,x.id LIMIT 20 LOOP
  cs:=nrs_bo_private.da_candidates(d.id);
  SELECT coalesce(array_agg((z->>'workspace_id')::uuid ORDER BY ord),'{}'::uuid[]) INTO ids FROM jsonb_array_elements(cs) WITH ORDINALITY t(z,ord);
  why:=CASE WHEN d.category='business_ops' THEN 'Remote operations commercial qualification pending' WHEN d.category='other' THEN 'Unsupported service scope: investigate' WHEN cardinality(ids)=0 THEN 'No currently eligible, independently approved capacity' ELSE 'Eligible shortlist: await verified customer choice' END;
  SELECT * INTO old FROM public.nrs_da_decisions WHERE request_id=d.id;
  IF NOT FOUND OR old.candidate_ids IS DISTINCT FROM ids OR old.reason IS DISTINCT FROM why THEN
   INSERT INTO public.nrs_da_events(request_id,kind,evidence) VALUES(d.id,'match.observed',jsonb_build_object('candidate_count',cardinality(ids),'reason',why,'external_actions',0));
  END IF;
  INSERT INTO public.nrs_da_decisions(request_id,eligible_count,candidate_ids,reason) VALUES(d.id,cardinality(ids),ids,why)
   ON CONFLICT(request_id) DO UPDATE SET evaluated_at=now(),eligible_count=EXCLUDED.eligible_count,candidate_ids=EXCLUDED.candidate_ids,reason=EXCLUDED.reason;
  n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('stopped',false,'processed',n,'expired',ex,'external_actions',0,'spend_cents',0);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.da_buyer_current(uuid,uuid),nrs_bo_private.da_eligible(uuid,uuid,uuid),nrs_bo_private.da_candidates(uuid),nrs_bo_private.da_ref_current(public.nrs_da_referrals),nrs_bo_private.da_claim(uuid),nrs_bo_private.da_command(uuid,text,jsonb),nrs_bo_private.da_snapshot(uuid),nrs_bo_private.da_tick() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.da_claim(uuid),nrs_bo_private.da_command(uuid,text,jsonb),nrs_bo_private.da_snapshot(uuid) TO authenticated;
CREATE FUNCTION public.nrs_da_claim(p_key uuid) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.da_claim(p_key) $$;
CREATE FUNCTION public.nrs_da_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.da_command(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_da_snapshot(p_workspace uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.da_snapshot(p_workspace) $$;
REVOKE ALL ON FUNCTION public.nrs_da_claim(uuid),public.nrs_da_command(uuid,text,jsonb),public.nrs_da_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_da_claim(uuid),public.nrs_da_command(uuid,text,jsonb),public.nrs_da_snapshot(uuid) TO authenticated;
DO $$ BEGIN
 IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
  PERFORM cron.schedule('nrs-demand-allocation','*/10 * * * *','SELECT nrs_bo_private.da_tick();');
 END IF;
END $$;
