-- Commercial engines: evidence-backed readiness, workforce, attribution, processor observations and expansion.
-- No release of existing enterprise holds, execution grants, automatic assignments, or payments.
CREATE TABLE public.nrs_ce_gates(
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 gate text NOT NULL CHECK(gate IN ('legal','service_scope','fulfillment','payments','data_security','customer_care')),
 proposed_by uuid NOT NULL, evidence_ref text NOT NULL CHECK(char_length(evidence_ref) BETWEEN 8 AND 500),
 proposed_at timestamptz NOT NULL DEFAULT now(),review_state text NOT NULL DEFAULT 'pending' CHECK(review_state IN ('pending','accepted','returned')),
 reviewed_by uuid,reviewed_at timestamptz,valid_until timestamptz,review_note text NOT NULL DEFAULT '' CHECK(char_length(review_note)<=500),
 PRIMARY KEY(workspace_id,gate),
 CHECK(review_state<>'accepted' OR (reviewed_by IS NOT NULL AND reviewed_by<>proposed_by AND reviewed_at IS NOT NULL AND valid_until IS NOT NULL))
);
CREATE TABLE public.nrs_ce_workforce(
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('provider','reviewer')),subject_id uuid NOT NULL,
 requested_daily_slots int NOT NULL CHECK(requested_daily_slots BETWEEN 1 AND 20),
 approved_daily_slots int NOT NULL DEFAULT 0 CHECK(approved_daily_slots BETWEEN 0 AND requested_daily_slots),
 proposed_by uuid NOT NULL,proposal_note text NOT NULL CHECK(char_length(proposal_note) BETWEEN 8 AND 500),proposed_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid,valid_until timestamptz,review_note text NOT NULL DEFAULT '' CHECK(char_length(review_note)<=500),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','paused','returned')),
 PRIMARY KEY(workspace_id,kind,subject_id),
 CHECK(state<>'approved' OR (approved_daily_slots>0 AND reviewed_by IS NOT NULL AND reviewed_by<>proposed_by AND valid_until IS NOT NULL))
);
CREATE TABLE public.nrs_ce_attribution(
 referral_id uuid PRIMARY KEY REFERENCES public.nrs_da_referrals(id) ON DELETE RESTRICT,
 plan_id uuid NOT NULL UNIQUE REFERENCES public.nrs_plans(id) ON DELETE RESTRICT,
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 linked_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,consented_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nrs_ce_payment_observations(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,visit_id uuid NOT NULL REFERENCES public.nrs_visits(id) ON DELETE RESTRICT,
 workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 payment_intent text NOT NULL CHECK(payment_intent ~ '^pi_[A-Za-z0-9]+$'),charge_id text,
 state text NOT NULL CHECK(state IN ('available','pending','refunded','disputed','unverified')),
 gross_cents int NOT NULL DEFAULT 0 CHECK(gross_cents>=0),fee_cents int NOT NULL DEFAULT 0 CHECK(fee_cents>=0),
 net_cents int NOT NULL DEFAULT 0 CHECK(net_cents>=0),refund_cents int NOT NULL DEFAULT 0 CHECK(refund_cents>=0),
 observed_at timestamptz NOT NULL DEFAULT now(),snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 CHECK(state<>'available' OR (charge_id ~ '^ch_[A-Za-z0-9]+$' AND gross_cents>0 AND refund_cents=0 AND gross_cents=fee_cents+net_cents))
);
CREATE INDEX nrs_ce_payment_recent ON public.nrs_ce_payment_observations(visit_id,observed_at DESC,id DESC);
CREATE TABLE public.nrs_ce_observations(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 observed_on date NOT NULL DEFAULT current_date,observed_at timestamptz NOT NULL DEFAULT now(),snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 UNIQUE(workspace_id,observed_on)
);
CREATE TABLE public.nrs_ce_market_observations(
 observed_on date PRIMARY KEY DEFAULT current_date,observed_at timestamptz NOT NULL DEFAULT now(),snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='array')
);
CREATE TABLE public.nrs_ce_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('gate.proposed','gate.accepted','gate.returned','workforce.proposed','workforce.approved','workforce.paused','workforce.returned','referral.linked','payment.observed')),
 actor uuid, evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=4000),observed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX nrs_ce_events_ws ON public.nrs_ce_events(workspace_id,observed_at DESC);
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['nrs_ce_gates','nrs_ce_workforce','nrs_ce_attribution','nrs_ce_payment_observations','nrs_ce_observations','nrs_ce_market_observations','nrs_ce_events'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['nrs_ce_attribution','nrs_ce_payment_observations','nrs_ce_observations','nrs_ce_market_observations','nrs_ce_events'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation()',t||'_immutable',t);
 END LOOP;
END $$;

CREATE FUNCTION nrs_bo_private.ce_manager_current(w uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=w AND user_id=u AND role IN ('owner','admin'))
$$;
CREATE FUNCTION nrs_bo_private.ce_admin_current(u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.nrs_admins WHERE user_id=u)
$$;
CREATE FUNCTION nrs_bo_private.ce_subject_current(w uuid,k text,s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN k='provider' THEN EXISTS(SELECT 1 FROM public.nrs_providers p WHERE p.workspace_id=w AND p.id=s AND p.status='active' AND p.has_insurance AND p.has_transport
 AND nullif(p.insurance_path,'') IS NOT NULL AND p.insurance_expires>=current_date AND nullif(p.id_path,'') IS NOT NULL AND p.agreement_accepted_at IS NOT NULL AND p.background_status='clear')
 WHEN k='reviewer' THEN nrs_bo_private.ce_manager_current(w,s) ELSE false END
$$;
CREATE FUNCTION nrs_bo_private.ce_workforce_current(f public.nrs_ce_workforce) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT f.state='approved' AND f.valid_until>now() AND f.reviewed_by<>f.proposed_by
 AND nrs_bo_private.ce_manager_current(f.workspace_id,f.proposed_by) AND nrs_bo_private.ce_admin_current(f.reviewed_by) AND NOT nrs_bo_private.ce_manager_current(f.workspace_id,f.reviewed_by)
 AND nrs_bo_private.ce_subject_current(f.workspace_id,f.kind,f.subject_id)
 AND NOT EXISTS(SELECT 1 FROM public.nrs_workspaces WHERE id=f.workspace_id AND paused)
$$;
CREATE FUNCTION nrs_bo_private.ce_gate_current(g public.nrs_ce_gates) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT g.review_state='accepted' AND g.valid_until>now() AND g.reviewed_by<>g.proposed_by
 AND nrs_bo_private.ce_manager_current(g.workspace_id,g.proposed_by) AND nrs_bo_private.ce_admin_current(g.reviewed_by) AND NOT nrs_bo_private.ce_manager_current(g.workspace_id,g.reviewed_by)
$$;
CREATE FUNCTION nrs_bo_private.ce_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();g public.nrs_ce_gates%ROWTYPE;f public.nrs_ce_workforce%ROWTYPE;k text;subject uuid;note text;days int;slots int;event_kind text;v_gate text;
BEGIN
 IF u IS NULL OR p_workspace IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>3000 THEN RAISE EXCEPTION 'authorized workspace command required'; END IF;
 IF p_action IN ('review_gate','review_workforce') THEN
  IF NOT public.nrs_is_admin() OR nrs_bo_private.ce_manager_current(p_workspace,u) THEN RAISE EXCEPTION 'independent platform reviewer required'; END IF;
 ELSE PERFORM public.nrs_require_manager(p_workspace);END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'workspace unavailable';END IF;
 IF p_action NOT IN ('review_gate','review_workforce') THEN PERFORM public.nrs_require_manager(p_workspace);END IF;
 note:=btrim(coalesce(p_payload->>'note',''));
 IF p_action<>'pause_workforce' AND (char_length(note) NOT BETWEEN 8 AND 500 OR note ~* '(sk_(live|test)_[a-z0-9_-]+|whsec_[a-z0-9_-]+|sb_secret_[a-z0-9_-]+|[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,})' OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb) THEN RAISE EXCEPTION 'explicit evidence review and non-sensitive reference required';END IF;
 IF p_action IN ('propose_gate','review_gate') THEN
  v_gate:=p_payload->>'gate';
  IF v_gate IS NULL OR v_gate NOT IN ('legal','service_scope','fulfillment','payments','data_security','customer_care') THEN RAISE EXCEPTION 'unsupported gate';END IF;
  IF p_action='propose_gate' THEN
   INSERT INTO public.nrs_ce_gates(workspace_id,gate,proposed_by,evidence_ref) VALUES(p_workspace,v_gate,u,note)
   ON CONFLICT(workspace_id,gate) DO UPDATE SET proposed_by=u,evidence_ref=note,proposed_at=now(),review_state='pending',reviewed_by=NULL,reviewed_at=NULL,valid_until=NULL,review_note='';
   event_kind:='gate.proposed';
  ELSE
   SELECT * INTO g FROM public.nrs_ce_gates WHERE workspace_id=p_workspace AND gate=v_gate;
   days:=(p_payload->>'days')::int;
   IF NOT FOUND OR g.review_state<>'pending' OR g.proposed_by=u OR NOT nrs_bo_private.ce_manager_current(p_workspace,g.proposed_by) OR p_payload->>'decision' IS NULL OR p_payload->>'decision' NOT IN ('accepted','returned') OR days IS NULL OR days NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'current independent review required';END IF;
   UPDATE public.nrs_ce_gates SET review_state=p_payload->>'decision',reviewed_by=u,reviewed_at=now(),valid_until=CASE WHEN p_payload->>'decision'='accepted' THEN now()+make_interval(days=>days) END,review_note=note WHERE workspace_id=p_workspace AND gate=v_gate;
   event_kind:='gate.'||(p_payload->>'decision');
  END IF;
 ELSIF p_action IN ('propose_workforce','review_workforce','pause_workforce') THEN
  k:=p_payload->>'kind';subject:=(p_payload->>'subject_id')::uuid;
  IF k IS NULL OR k NOT IN ('provider','reviewer') OR subject IS NULL THEN RAISE EXCEPTION 'valid workforce subject required';END IF;
  IF p_action='propose_workforce' THEN
   slots:=(p_payload->>'slots')::int;
   IF slots IS NULL OR slots NOT BETWEEN 1 AND 20 OR NOT nrs_bo_private.ce_subject_current(p_workspace,k,subject) THEN RAISE EXCEPTION 'current qualified provider record or reviewer membership required';END IF;
   INSERT INTO public.nrs_ce_workforce(workspace_id,kind,subject_id,requested_daily_slots,proposed_by,proposal_note)
   VALUES(p_workspace,k,subject,slots,u,note)
   ON CONFLICT(workspace_id,kind,subject_id) DO UPDATE SET requested_daily_slots=slots,approved_daily_slots=0,proposed_by=u,proposal_note=note,proposed_at=now(),reviewed_by=NULL,valid_until=NULL,review_note='',state='pending';
   event_kind:='workforce.proposed';
  ELSIF p_action='review_workforce' THEN
   SELECT * INTO f FROM public.nrs_ce_workforce WHERE workspace_id=p_workspace AND kind=k AND subject_id=subject;
   slots:=(p_payload->>'slots')::int;days:=(p_payload->>'days')::int;
   IF NOT FOUND OR f.state<>'pending' OR u=f.proposed_by OR NOT nrs_bo_private.ce_manager_current(p_workspace,f.proposed_by) OR NOT nrs_bo_private.ce_subject_current(p_workspace,k,subject) OR slots IS NULL OR slots NOT BETWEEN 1 AND f.requested_daily_slots OR days IS NULL OR days NOT BETWEEN 1 AND 7 OR p_payload->>'decision' IS NULL OR p_payload->>'decision' NOT IN ('approved','returned') THEN RAISE EXCEPTION 'independent current workforce approval required';END IF;
   UPDATE public.nrs_ce_workforce SET state=p_payload->>'decision',approved_daily_slots=CASE WHEN p_payload->>'decision'='approved' THEN slots ELSE 0 END,reviewed_by=u,valid_until=CASE WHEN p_payload->>'decision'='approved' THEN now()+make_interval(days=>days) END,review_note=note WHERE workspace_id=p_workspace AND kind=k AND subject_id=subject;
   event_kind:='workforce.'||(p_payload->>'decision');
  ELSE
   UPDATE public.nrs_ce_workforce SET state='paused',approved_daily_slots=0,valid_until=NULL WHERE workspace_id=p_workspace AND kind=k AND subject_id=subject;
   IF NOT FOUND THEN RAISE EXCEPTION 'workforce record unavailable';END IF;event_kind:='workforce.paused';
  END IF;
 ELSE RAISE EXCEPTION 'unsupported command';END IF;
 INSERT INTO public.nrs_ce_events(workspace_id,kind,actor,evidence) VALUES(p_workspace,event_kind,u,jsonb_build_object('gate',v_gate,'kind',k,'subject_id',subject,'note',note,'commercial_release',false));
 RETURN jsonb_build_object('ok',true,'commercial_release',false,'execution_authority',false);
END $$;

-- Attribution joins an actual booking to an accepted referral, with a verified buyer and original private booking token.
CREATE FUNCTION nrs_bo_private.ce_link(p_referral uuid,p_booking_token text,p_consent boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();r public.nrs_da_referrals%ROWTYPE;plan uuid;old uuid;
BEGIN
 IF u IS NULL OR p_consent IS DISTINCT FROM true OR p_referral IS NULL OR p_booking_token IS NULL OR char_length(p_booking_token) NOT BETWEEN 20 AND 200 THEN RAISE EXCEPTION 'verified buyer and booking receipt required';END IF;
 PERFORM pg_advisory_xact_lock(738901,1);
 SELECT * INTO r FROM public.nrs_da_referrals WHERE id=p_referral FOR UPDATE;
 IF NOT FOUND OR r.state NOT IN ('accepted','customer_closed') OR (r.state='customer_closed' AND r.outcome IS DISTINCT FROM 'contacted') OR r.consent_at<now()-interval '30 days' OR NOT nrs_bo_private.da_buyer_current(r.request_id,u) THEN RAISE EXCEPTION 'verified buyer and booking receipt required';END IF;
 SELECT p.id INTO plan FROM public.nrs_plans p JOIN public.nrs_customers c ON c.id=p.customer_id AND c.workspace_id=p.workspace_id
 JOIN public.nrs_properties prop ON prop.id=p.property_id AND prop.workspace_id=p.workspace_id AND prop.customer_id=c.id
 JOIN public.nrs_service_demand d ON d.id=r.request_id JOIN auth.users au ON au.id=u
 JOIN public.nrs_storefronts st ON st.workspace_id=p.workspace_id
 WHERE p.workspace_id=r.workspace_id AND p.manage_token_sha256=public.nrs_sha(p_booking_token) AND lower(btrim(c.email))=lower(btrim(au.email))
 AND p.created_at>=r.consent_at AND p.created_at<=r.expires_at AND st.enterprise_type=d.category AND prop.zip=d.zip AND lower(btrim(prop.city))=lower(btrim(d.city));
 IF NOT FOUND THEN RAISE EXCEPTION 'verified buyer and booking receipt required';END IF;
 SELECT plan_id INTO old FROM public.nrs_ce_attribution WHERE referral_id=r.id;
 IF FOUND THEN IF old=plan THEN RETURN true;END IF;RAISE EXCEPTION 'referral already linked';END IF;
 INSERT INTO public.nrs_ce_attribution(referral_id,plan_id,workspace_id,linked_by) VALUES(r.id,plan,r.workspace_id,u);
 INSERT INTO public.nrs_ce_events(workspace_id,kind,actor,evidence) VALUES(r.workspace_id,'referral.linked',u,jsonb_build_object('referral_id',r.id,'plan_id',plan,'customer_consent',true));
 RETURN true;
END $$;

-- Server-only, read-only processor adapter input. No customer identity or payment credentials returned.
CREATE FUNCTION nrs_bo_private.ce_processor_candidates(p_limit int) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
 SELECT v.id AS visit_id,v.workspace_id,v.payment_intent,v.price_cents,v.charged_cents
 FROM public.nrs_visits v LEFT JOIN LATERAL(SELECT observed_at FROM public.nrs_ce_payment_observations o WHERE o.visit_id=v.id ORDER BY observed_at DESC,id DESC LIMIT 1) a ON true
 WHERE v.status='paid' AND v.payment_intent ~ '^pi_[A-Za-z0-9]+$' AND v.charged_cents=v.price_cents AND v.price_cents>0 AND v.scheduled_date>=current_date-60
 AND (a.observed_at IS NULL OR a.observed_at<now()-interval '24 hours')
 ORDER BY a.observed_at NULLS FIRST,v.scheduled_date,v.id LIMIT least(greatest(coalesce(p_limit,1),1),20)
 )x
$$;
CREATE FUNCTION nrs_bo_private.ce_observe_payment(p_visit uuid,p_snapshot jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v public.nrs_visits%ROWTYPE;s text;intent text;charge text;gross int;fee int;net int;refund int;digest text;last public.nrs_ce_payment_observations%ROWTYPE;
BEGIN
 IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' OR octet_length(p_snapshot::text)>2000 OR p_snapshot-ARRAY['payment_intent','charge_id','state','gross_cents','fee_cents','net_cents','refund_cents','live_processor_verified']<>'{}'::jsonb THEN RAISE EXCEPTION 'invalid processor observation';END IF;
 SELECT * INTO v FROM public.nrs_visits WHERE id=p_visit FOR UPDATE;
 IF NOT FOUND OR v.status<>'paid' OR v.payment_intent IS NULL OR v.payment_intent !~ '^pi_[A-Za-z0-9]+$' OR v.charged_cents<>v.price_cents OR v.price_cents<=0 THEN RAISE EXCEPTION 'matching recorded visit required';END IF;
 intent:=p_snapshot->>'payment_intent';charge:=p_snapshot->>'charge_id';s:=p_snapshot->>'state';
 gross:=(p_snapshot->>'gross_cents')::int;fee:=(p_snapshot->>'fee_cents')::int;net:=(p_snapshot->>'net_cents')::int;refund:=(p_snapshot->>'refund_cents')::int;
 IF intent IS DISTINCT FROM v.payment_intent OR s IS NULL OR s NOT IN ('available','pending','refunded','disputed','unverified') OR gross IS NULL OR fee IS NULL OR net IS NULL OR refund IS NULL OR least(gross,fee,net,refund)<0 THEN RAISE EXCEPTION 'invalid processor observation';END IF;
 IF s='available' THEN
  IF p_snapshot->'live_processor_verified' IS DISTINCT FROM 'true'::jsonb OR charge IS NULL OR charge !~ '^ch_[A-Za-z0-9]+$' OR gross<>v.price_cents OR gross<>fee+net OR refund<>0 THEN RAISE EXCEPTION 'available live funds not verified';END IF;
 ELSE
  IF net<>0 THEN RAISE EXCEPTION 'nonavailable cash must not be counted';END IF;
 END IF;
 digest:=encode(sha256(convert_to(p_snapshot::text,'UTF8')),'hex');
 SELECT * INTO last FROM public.nrs_ce_payment_observations WHERE visit_id=v.id ORDER BY observed_at DESC,id DESC LIMIT 1;
 IF FOUND AND last.snapshot_sha256=digest AND last.observed_at>=now()-interval '24 hours' THEN RETURN jsonb_build_object('ok',true,'replay',true);END IF;
 INSERT INTO public.nrs_ce_payment_observations(visit_id,workspace_id,payment_intent,charge_id,state,gross_cents,fee_cents,net_cents,refund_cents,snapshot_sha256)
 VALUES(v.id,v.workspace_id,intent,charge,s,gross,fee,net,refund,digest);
 INSERT INTO public.nrs_ce_events(workspace_id,kind,evidence) VALUES(v.workspace_id,'payment.observed',jsonb_build_object('visit_id',v.id,'state',s,'net_cents',net,'source','server_processor_adapter','ledger_mutated',false));
 RETURN jsonb_build_object('ok',true,'state',s,'ledger_mutated',false);
END $$;

CREATE FUNCTION nrs_bo_private.ce_measure(w uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ready int;provider_slots int;reviewer_slots int;held bool;paused bool;stop bool;physical jsonb;remote jsonb;capacity jsonb;model_ready bool;model_budget bigint;lastday date:=current_date-30;
BEGIN
 SELECT count(*) FILTER(WHERE nrs_bo_private.ce_gate_current(g)) INTO ready FROM public.nrs_ce_gates g WHERE workspace_id=w;
 SELECT coalesce(sum(approved_daily_slots) FILTER(WHERE kind='provider' AND nrs_bo_private.ce_workforce_current(f)),0),
 coalesce(sum(approved_daily_slots) FILTER(WHERE kind='reviewer' AND nrs_bo_private.ce_workforce_current(f)),0) INTO provider_slots,reviewer_slots FROM public.nrs_ce_workforce f WHERE workspace_id=w;
 SELECT EXISTS(SELECT 1 FROM public.nrs_ep_units WHERE workspace_id=w),(SELECT p.paused FROM public.nrs_workspaces p WHERE id=w),NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1),false) INTO held,paused,stop;
 SELECT coalesce(enabled AND allowed_workspace=w AND qualification_expires>now() AND model_id IS NOT NULL AND reservation_cents>0,false) INTO model_ready FROM nrs_bo_private.runtime_policy WHERE id=1;
 SELECT coalesce(sum(greatest(0,least(p.model_cap_cents,p.net_cents-p.other_reserve_cents)
 -coalesce((SELECT sum(j.charged_cents+CASE WHEN j.state IN ('dispatched','uncertain') THEN greatest(0,j.reserved_cents-j.charged_cents) ELSE 0 END) FROM public.nrs_bo_frontier_jobs j WHERE j.period_id=p.id),0))),0)
 INTO model_budget FROM public.nrs_bo_periods p WHERE p.workspace_id=w AND p.verified_live AND p.funding_state='funded' AND NOT p.frozen AND NOT p.disputed AND p.refund_cents=0 AND p.observed_at>=now()-interval '5 minutes' AND p.starts_on<=current_date AND p.ends_on>current_date;
 SELECT jsonb_build_object('today_scheduled',count(*) FILTER(WHERE scheduled_date=current_date AND status IN ('scheduled','assigned','in_progress')),
 'today_unassigned',count(*) FILTER(WHERE scheduled_date=current_date AND status='scheduled' AND provider_id IS NULL),'next_7d_unassigned',count(*) FILTER(WHERE scheduled_date BETWEEN current_date AND current_date+6 AND status='scheduled' AND provider_id IS NULL),
 'completed_records_30d',count(*) FILTER(WHERE scheduled_date>=lastday AND status IN ('completed','charge_pending','paid','collected','charge_failed')),
 'manual_collection_records_30d',count(*) FILTER(WHERE scheduled_date>=lastday AND status='collected'),
 'recorded_card_paid_30d',count(*) FILTER(WHERE scheduled_date>=lastday AND status='paid' AND charged_cents>0),
 'recorded_card_gross_cents_30d',coalesce(sum(charged_cents) FILTER(WHERE scheduled_date>=lastday AND status='paid'),0),
 'processor_available_records_30d',count(*) FILTER(WHERE scheduled_date>=lastday AND status='paid' AND o.state='available' AND o.payment_intent=v.payment_intent AND o.gross_cents=v.price_cents AND v.charged_cents=o.gross_cents AND o.observed_at>=now()-interval '24 hours'),
 'processor_available_net_cents_30d',coalesce(sum(o.net_cents) FILTER(WHERE scheduled_date>=lastday AND status='paid' AND o.state='available' AND o.payment_intent=v.payment_intent AND o.gross_cents=v.price_cents AND v.charged_cents=o.gross_cents AND o.observed_at>=now()-interval '24 hours'),0),
 'net_less_recorded_provider_pay_cents_30d',coalesce(sum(o.net_cents-v.provider_pay_cents) FILTER(WHERE scheduled_date>=lastday AND status='paid' AND o.state='available' AND o.payment_intent=v.payment_intent AND o.gross_cents=v.price_cents AND v.charged_cents=o.gross_cents AND o.observed_at>=now()-interval '24 hours' AND v.provider_pay_cents IS NOT NULL),0),
 'available_records_with_provider_pay_30d',count(*) FILTER(WHERE scheduled_date>=lastday AND status='paid' AND o.state='available' AND o.payment_intent=v.payment_intent AND o.gross_cents=v.price_cents AND v.charged_cents=o.gross_cents AND o.observed_at>=now()-interval '24 hours' AND v.provider_pay_cents IS NOT NULL),
 'attributed_plans',(SELECT count(*) FROM public.nrs_ce_attribution WHERE workspace_id=w))
 INTO physical FROM public.nrs_visits v LEFT JOIN LATERAL(SELECT * FROM public.nrs_ce_payment_observations p WHERE p.visit_id=v.id ORDER BY observed_at DESC,id DESC LIMIT 1)o ON true WHERE v.workspace_id=w;
 SELECT jsonb_build_object('queued',(SELECT count(*) FROM public.nrs_bo_tasks WHERE workspace_id=w AND state='queued'),
 'review_pending',(SELECT count(*) FROM public.nrs_bo_tasks WHERE workspace_id=w AND state IN ('review','escalated')),
 'delivered_30d',(SELECT count(*) FROM public.nrs_bo_deliveries WHERE workspace_id=w AND released_at>=now()-interval '30 days'),
 'customer_accepted_30d',(SELECT count(*) FROM public.nrs_bo_feedback WHERE workspace_id=w AND outcome='accepted' AND created_at>=now()-interval '30 days'),
 'current_funded_periods',(SELECT count(*) FROM public.nrs_bo_periods WHERE workspace_id=w AND verified_live AND funding_state='funded' AND NOT frozen AND NOT disputed AND refund_cents=0 AND starts_on<=current_date AND ends_on>current_date),
 'current_funded_net_cents',(SELECT coalesce(sum(net_cents),0) FROM public.nrs_bo_periods WHERE workspace_id=w AND verified_live AND funding_state='funded' AND NOT frozen AND NOT disputed AND refund_cents=0 AND starts_on<=current_date AND ends_on>current_date),
 'frontier_cost_cents_30d',(SELECT coalesce(sum(charged_cents),0) FROM public.nrs_bo_frontier_jobs WHERE workspace_id=w AND finished_at>=now()-interval '30 days'),
 'fresh_model_headroom_cents',model_budget,'model_policy_qualified',coalesce(model_ready,false),'frontier_route_eligible_for_review',coalesce(model_ready,false) AND model_budget>0 AND reviewer_slots>0 AND NOT held AND NOT paused AND NOT stop) INTO remote;
 capacity:=jsonb_build_object('reviewed_provider_daily_slots',provider_slots,'reviewed_reviewer_daily_slots',reviewer_slots,'provider_document_records',(SELECT count(*) FROM public.nrs_providers p WHERE workspace_id=w AND nrs_bo_private.ce_subject_current(w,'provider',p.id)),'assigned_today',(SELECT count(*) FROM public.nrs_visits WHERE workspace_id=w AND scheduled_date=current_date AND status IN ('assigned','in_progress')));
 RETURN jsonb_build_object('readiness',jsonb_build_object('current_gates',ready,'required_gates',6,'held',held,'paused',paused,'global_stop',stop,'next_action',CASE WHEN stop OR paused THEN 'Resolve execution stop' WHEN ready<6 THEN 'Complete and independently review readiness evidence' WHEN provider_slots+reviewer_slots=0 THEN 'Qualify actual workforce capacity' WHEN held THEN 'Request separate commercial release audit' ELSE 'Review payment, fulfillment and supervised pilot evidence' END,'commercial_release_granted',false),
 'workforce',capacity,'physical',physical,'remote',remote,'observed_at',now());
END $$;

-- Market expansion observations are platform-only. Count distinct reported email addresses, not verified buyers.
CREATE FUNCTION nrs_bo_private.ce_markets() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 WITH demand AS (
 SELECT category,lower(btrim(city)) city,state,count(*) FILTER(WHERE status IN ('submitted','qualified')) requests,
 count(*) FILTER(WHERE status='qualified') qualified,count(DISTINCT lower(btrim(contact_email))) FILTER(WHERE status='qualified') distinct_qualified_contacts
 FROM public.nrs_service_demand WHERE created_at>=now()-interval '30 days' GROUP BY category,lower(btrim(city)),state
 ),m AS (
 SELECT d.*,(SELECT count(*) FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id=s.workspace_id WHERE s.active AND NOT w.paused AND s.enterprise_type=d.category AND lower(btrim(s.city))=d.city AND s.state=d.state) active_stores,
 (SELECT count(*) FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id=s.workspace_id WHERE s.active AND NOT w.paused AND s.enterprise_type=d.category AND lower(btrim(s.city))=d.city AND s.state=d.state AND EXISTS(SELECT 1 FROM public.nrs_ce_workforce f WHERE f.workspace_id=w.id AND f.kind='provider' AND nrs_bo_private.ce_workforce_current(f))) reviewed_supply_stores,
 (SELECT count(*) FROM public.nrs_service_demand q WHERE q.category=d.category AND lower(btrim(q.city))=d.city AND q.state=d.state AND q.status='qualified' AND q.created_at>=now()-interval '30 days' AND NOT EXISTS(SELECT 1 FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id=s.workspace_id WHERE s.active AND NOT w.paused AND s.enterprise_type=q.category AND lower(btrim(s.city))=lower(btrim(q.city)) AND s.state=q.state AND q.zip=ANY(s.service_zips))) uncovered_qualified,
 (SELECT count(*) FROM public.nrs_ce_attribution a JOIN public.nrs_da_referrals r ON r.id=a.referral_id JOIN public.nrs_service_demand q ON q.id=r.request_id WHERE q.category=d.category AND lower(btrim(q.city))=d.city AND q.state=d.state AND a.consented_at>=now()-interval '30 days') linked_bookings
 FROM demand d WHERE d.requests>0
 )
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.distinct_qualified_contacts DESC,x.uncovered_qualified DESC,x.city),'[]'::jsonb) FROM (
 SELECT m.*,CASE WHEN category IN ('other','business_ops') THEN 'Investigate scope; remote qualification separate' WHEN distinct_qualified_contacts<5 THEN 'Collect more independent demand evidence' WHEN active_stores=0 THEN 'Investigate new enterprise; do not launch' WHEN reviewed_supply_stores=0 THEN 'Qualify provider capacity before expansion' WHEN uncovered_qualified>0 THEN 'Investigate uncovered ZIPs and provider capacity' WHEN linked_bookings=0 THEN 'Validate referral-to-booking conversion' ELSE 'Review actual service economics before expansion' END recommendation
 FROM m ORDER BY distinct_qualified_contacts DESC,uncovered_qualified DESC,city LIMIT 100)x
$$;

CREATE FUNCTION nrs_bo_private.ce_snapshot(p_workspace uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid:=auth.uid();manager jsonb:=NULL;admin jsonb:=NULL;ws jsonb;buyer jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'sign in required';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO ws FROM (SELECT w.id,w.name FROM public.nrs_memberships m JOIN public.nrs_workspaces w ON w.id=m.workspace_id WHERE m.user_id=u AND m.role IN ('owner','admin') ORDER BY w.name LIMIT 100)x;
 IF p_workspace IS NOT NULL THEN
  PERFORM public.nrs_require_manager(p_workspace);
  SELECT jsonb_build_object('measurement',nrs_bo_private.ce_measure(p_workspace),
   'gates',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT g.gate,g.evidence_ref,g.review_state,g.review_note,g.valid_until,nrs_bo_private.ce_gate_current(g) AS current FROM public.nrs_ce_gates g WHERE workspace_id=p_workspace ORDER BY gate)x),
   'subjects',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT 'provider'::text kind,p.id subject_id,p.name label FROM public.nrs_providers p WHERE p.workspace_id=p_workspace AND nrs_bo_private.ce_subject_current(p_workspace,'provider',p.id) UNION ALL SELECT 'reviewer',m.user_id,'Authorized workspace reviewer' FROM public.nrs_memberships m WHERE m.workspace_id=p_workspace AND m.role IN ('owner','admin') LIMIT 100)x),
   'workforce',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT f.kind,f.subject_id,f.requested_daily_slots,f.approved_daily_slots,f.state,f.valid_until,f.review_note,nrs_bo_private.ce_workforce_current(f) AS current FROM public.nrs_ce_workforce f WHERE workspace_id=p_workspace ORDER BY proposed_at DESC LIMIT 100)x),
   'work_plan',(SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]'::jsonb) FROM (
    SELECT 'physical'::text route,v.id work_id,v.scheduled_date::text target_date,'unassigned_visit'::text task_kind,'Review provider availability and schedule; no automatic assignment'::text recommendation FROM public.nrs_visits v WHERE v.workspace_id=p_workspace AND v.status='scheduled' AND v.provider_id IS NULL AND v.scheduled_date BETWEEN current_date AND current_date+6
    UNION ALL SELECT 'managed_operations',t.id,t.created_at::date::text,t.kind,CASE WHEN t.state='queued' THEN 'Existing internal worker queue; inspect scope and authority' WHEN t.kind='response_draft' THEN 'Human review or separately funded qualified frontier route' ELSE 'Review existing prepared result' END FROM public.nrs_bo_tasks t WHERE t.workspace_id=p_workspace AND t.state IN ('queued','review','escalated') ORDER BY target_date,work_id LIMIT 50)z),
   'history',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY observed_on),'[]'::jsonb) FROM (SELECT observed_on,snapshot FROM public.nrs_ce_observations WHERE workspace_id=p_workspace ORDER BY observed_on DESC LIMIT 30)x)) INTO manager;
 END IF;
 IF public.nrs_is_admin() THEN
  SELECT jsonb_build_object('pending_gates',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT w.name,g.workspace_id,g.gate,g.evidence_ref,g.proposed_at FROM public.nrs_ce_gates g JOIN public.nrs_workspaces w ON w.id=g.workspace_id WHERE g.review_state='pending' AND g.proposed_by<>u AND NOT nrs_bo_private.ce_manager_current(g.workspace_id,u) ORDER BY proposed_at LIMIT 100)x),
 'pending_workforce',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT w.name,f.workspace_id,f.kind,f.subject_id,f.requested_daily_slots,f.proposal_note FROM public.nrs_ce_workforce f JOIN public.nrs_workspaces w ON w.id=f.workspace_id WHERE f.state='pending' AND f.proposed_by<>u AND NOT nrs_bo_private.ce_manager_current(f.workspace_id,u) ORDER BY proposed_at LIMIT 100)x),
 'markets',nrs_bo_private.ce_markets(),'last_market_observation',(SELECT max(observed_at) FROM public.nrs_ce_market_observations)) INTO admin;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO buyer FROM (SELECT r.id AS referral_id,s.brand,r.state,(a.referral_id IS NOT NULL) linked FROM public.nrs_da_referrals r JOIN public.nrs_da_claims c ON c.request_id=r.request_id JOIN public.nrs_storefronts s ON s.workspace_id=r.workspace_id LEFT JOIN public.nrs_ce_attribution a ON a.referral_id=r.id WHERE c.user_id=u AND nrs_bo_private.da_buyer_current(c.request_id,u) AND (r.state='accepted' OR (r.state='customer_closed' AND r.outcome='contacted')) AND r.consent_at>=now()-interval '30 days' ORDER BY r.consent_at DESC LIMIT 50)x;
 RETURN jsonb_build_object('workspaces',ws,'manager',manager,'admin',admin,'buyer_referrals',buyer,'commercial_release',false);
END $$;
CREATE FUNCTION nrs_bo_private.ce_tick() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE x record;n int:=0;m int:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(738901,2) THEN RETURN jsonb_build_object('busy',true,'processed',0,'external_actions',0,'spend_cents',0);END IF;
 IF NOT coalesce((SELECT global_execution_enabled FROM public.nrs_controls WHERE id=1 FOR SHARE),false) THEN RETURN jsonb_build_object('stopped',true,'processed',0,'external_actions',0,'spend_cents',0);END IF;
 FOR x IN SELECT w.id FROM public.nrs_workspaces w WHERE NOT w.paused AND (EXISTS(SELECT 1 FROM public.nrs_ep_units e WHERE e.workspace_id=w.id) OR EXISTS(SELECT 1 FROM public.nrs_storefronts s WHERE s.workspace_id=w.id AND s.active) OR EXISTS(SELECT 1 FROM public.nrs_bo_contracts c WHERE c.workspace_id=w.id AND c.state='active')) AND NOT EXISTS(SELECT 1 FROM public.nrs_ce_observations o WHERE o.workspace_id=w.id AND o.observed_on=current_date) ORDER BY w.id LIMIT 20 LOOP
  INSERT INTO public.nrs_ce_observations(workspace_id,snapshot) VALUES(x.id,nrs_bo_private.ce_measure(x.id)) ON CONFLICT DO NOTHING;IF FOUND THEN n:=n+1;END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM public.nrs_ce_market_observations WHERE observed_on=current_date) THEN INSERT INTO public.nrs_ce_market_observations(snapshot) VALUES(nrs_bo_private.ce_markets()) ON CONFLICT DO NOTHING;IF FOUND THEN m:=1;END IF;END IF;
 RETURN jsonb_build_object('processed',n,'market_snapshots',m,'external_actions',0,'spend_cents',0,'stopped',false);
END $$;
REVOKE ALL ON FUNCTION nrs_bo_private.ce_manager_current(uuid,uuid),nrs_bo_private.ce_admin_current(uuid),nrs_bo_private.ce_subject_current(uuid,text,uuid),nrs_bo_private.ce_workforce_current(public.nrs_ce_workforce),nrs_bo_private.ce_gate_current(public.nrs_ce_gates),nrs_bo_private.ce_command(uuid,text,jsonb),nrs_bo_private.ce_link(uuid,text,boolean),nrs_bo_private.ce_processor_candidates(int),nrs_bo_private.ce_observe_payment(uuid,jsonb),nrs_bo_private.ce_measure(uuid),nrs_bo_private.ce_markets(),nrs_bo_private.ce_snapshot(uuid),nrs_bo_private.ce_tick() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.ce_command(uuid,text,jsonb),nrs_bo_private.ce_link(uuid,text,boolean),nrs_bo_private.ce_snapshot(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION nrs_bo_private.ce_processor_candidates(int),nrs_bo_private.ce_observe_payment(uuid,jsonb) TO service_role;
CREATE FUNCTION public.nrs_ce_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ce_command(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_ce_link(p_referral uuid,p_booking_token text,p_consent boolean) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ce_link(p_referral,p_booking_token,p_consent) $$;
CREATE FUNCTION public.nrs_ce_snapshot(p_workspace uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ce_snapshot(p_workspace) $$;
CREATE FUNCTION public.nrs_ce_processor_candidates(p_limit int) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ce_processor_candidates(p_limit) $$;
CREATE FUNCTION public.nrs_ce_observe_payment(p_visit uuid,p_snapshot jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.ce_observe_payment(p_visit,p_snapshot) $$;
REVOKE ALL ON FUNCTION public.nrs_ce_command(uuid,text,jsonb),public.nrs_ce_link(uuid,text,boolean),public.nrs_ce_snapshot(uuid),public.nrs_ce_processor_candidates(int),public.nrs_ce_observe_payment(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_ce_command(uuid,text,jsonb),public.nrs_ce_link(uuid,text,boolean),public.nrs_ce_snapshot(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_ce_processor_candidates(int),public.nrs_ce_observe_payment(uuid,jsonb) TO service_role;
DO $$ BEGIN IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN PERFORM cron.schedule('nrs-commercial-engines','7,22,37,52 * * * *','SELECT nrs_bo_private.ce_tick();');END IF;END $$;
