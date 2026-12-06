-- Shared acquisition adapters and agreement-backed distribution; no outreach or payments.
CREATE TABLE public.nrs_bo_import_receipts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 batch_key uuid NOT NULL,adapter_id text NOT NULL CHECK(adapter_id IN ('nrs.discovery.v1','public.research.v1','shared.network.v1')),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),source_count int NOT NULL CHECK(source_count BETWEEN 1 AND 50),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),UNIQUE(workspace_id,batch_key)
);
CREATE TABLE public.nrs_bo_distribution_partners(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 prospect_id uuid NOT NULL REFERENCES public.nrs_bo_prospects(id) ON DELETE RESTRICT,
 channel text NOT NULL CHECK(channel IN ('referral','white_label','implementation_partner')),
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','paused','revoked')),
 agreement_ref text NOT NULL CHECK(char_length(btrim(agreement_ref)) BETWEEN 8 AND 240),
 authorized_until timestamptz NOT NULL,authorized_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,prospect_id),UNIQUE(id,workspace_id)
);
CREATE TABLE public.nrs_bo_partner_referrals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE RESTRICT,
 partner_id uuid NOT NULL,prospect_id uuid NOT NULL UNIQUE REFERENCES public.nrs_bo_prospects(id) ON DELETE RESTRICT,
 consent_ref text NOT NULL CHECK(char_length(btrim(consent_ref)) BETWEEN 8 AND 240),recorded_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(partner_id,workspace_id) REFERENCES public.nrs_bo_distribution_partners(id,workspace_id) ON DELETE RESTRICT
);
CREATE TABLE public.nrs_bo_distribution_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,workspace_id uuid NOT NULL,partner_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('partner.authorized','partner.paused','partner.revoked','referral.recorded')),
 reference_id uuid NOT NULL,actor uuid NOT NULL,observed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(partner_id,workspace_id) REFERENCES public.nrs_bo_distribution_partners(id,workspace_id) ON DELETE RESTRICT
);
CREATE INDEX nrs_bo_imports_ws ON public.nrs_bo_import_receipts(workspace_id,reviewed_at DESC);
CREATE INDEX nrs_bo_partner_ws ON public.nrs_bo_distribution_partners(workspace_id,state);
CREATE INDEX nrs_bo_referrals_partner ON public.nrs_bo_partner_referrals(partner_id);
CREATE INDEX nrs_bo_dist_events_ws ON public.nrs_bo_distribution_events(workspace_id,observed_at DESC);
CREATE TRIGGER nrs_bo_import_receipts_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_import_receipts FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE TRIGGER nrs_bo_referrals_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_partner_referrals FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
CREATE TRIGGER nrs_bo_dist_events_immutable BEFORE UPDATE OR DELETE ON public.nrs_bo_distribution_events FOR EACH ROW EXECUTE FUNCTION public.nrs_forbid_mutation();
ALTER TABLE public.nrs_bo_import_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_distribution_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_partner_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nrs_bo_distribution_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nrs_bo_import_receipts,public.nrs_bo_distribution_partners,public.nrs_bo_partner_referrals,public.nrs_bo_distribution_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nrs_bo_import_receipts,public.nrs_bo_distribution_partners,public.nrs_bo_partner_referrals,public.nrs_bo_distribution_events TO authenticated;
CREATE POLICY nrs_bo_import_manager_read ON public.nrs_bo_import_receipts FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_partner_manager_read ON public.nrs_bo_distribution_partners FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_referral_manager_read ON public.nrs_bo_partner_referrals FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));
CREATE POLICY nrs_bo_distribution_event_manager_read ON public.nrs_bo_distribution_events FOR SELECT TO authenticated USING(coalesce(public.nrs_role(workspace_id),'') IN ('owner','admin'));

-- Atomic, reviewed import into the existing sales pipeline, never into contacts or outreach.
CREATE FUNCTION nrs_bo_private.import_research(p_workspace uuid,p_batch uuid,p_packet jsonb,p_review text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;r jsonb;v_id uuid;v_hash text;v_adapter text;v_result jsonb;v_existing public.nrs_bo_import_receipts%ROWTYPE;
 v_added int:=0;v_skipped int:=0;v_rows int;v_company text;v_source text;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF p_batch IS NULL OR jsonb_typeof(p_packet) IS DISTINCT FROM 'object' OR octet_length(p_packet::text)>100000
 OR p_packet->>'schema' IS DISTINCT FROM 'nrs.business-research.v1'
 OR p_packet-'schema'-'adapter_id'-'records' <> '{}'::jsonb
 OR jsonb_typeof(p_packet->'records') IS DISTINCT FROM 'array'
 OR char_length(btrim(coalesce(p_review,''))) NOT BETWEEN 8 AND 300 THEN RAISE EXCEPTION 'reviewed research packet required'; END IF;
 v_adapter:=p_packet->>'adapter_id';v_rows:=jsonb_array_length(p_packet->'records');
 IF v_adapter IS NULL OR v_adapter NOT IN ('nrs.discovery.v1','public.research.v1','shared.network.v1') OR v_rows NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'unsupported adapter or batch size'; END IF;
 v_hash:=encode(sha256(convert_to(p_packet::text,'UTF8')),'hex');
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;
 PERFORM public.nrs_require_manager(p_workspace);
 SELECT * INTO v_existing FROM public.nrs_bo_import_receipts WHERE workspace_id=p_workspace AND batch_key=p_batch;
 IF FOUND THEN
  IF v_existing.payload_sha256<>v_hash THEN RAISE EXCEPTION 'batch key conflict'; END IF;
  RETURN v_existing.result;
 END IF;
 IF (SELECT coalesce(sum(source_count),0) FROM public.nrs_bo_import_receipts WHERE workspace_id=p_workspace AND reviewed_at>=now()-interval '24 hours')+v_rows>500 THEN RAISE EXCEPTION 'daily research intake limit'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_packet->'records') LOOP
  IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR r-ARRAY['company','segment','signal_type','source_url','observed_on','signal_summary','possible_scope','estimated_fee_cents','estimated_cost_cents','acquisition_cost_cents','downside_cents'] <> '{}'::jsonb
   OR r->>'signal_type' IS NULL OR r->>'signal_type' NOT IN ('manual_research','hiring_signal')
   OR r->>'observed_on' IS NULL OR (r->>'observed_on')::date NOT BETWEEN current_date-30 AND current_date
   OR (r::text ~* '(sk_(live|test)_[a-z0-9_-]+|whsec_[a-z0-9_-]+|sb_secret_[a-z0-9_-]+|[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,})')
   OR (v_adapter='nrs.discovery.v1' AND r->>'signal_type'<>'manual_research') THEN RAISE EXCEPTION 'invalid, stale or non-public research record'; END IF;
  v_company:=lower(btrim(r->>'company'));v_source:=r->>'source_url';
  IF v_company IS NULL OR char_length(v_company)<2 OR v_source IS NULL OR v_source !~ '^https://[a-zA-Z0-9-]+([.][a-zA-Z0-9-]+)*[.][a-zA-Z]{2,63}([/?#][^[:space:]]*)? THEN RAISE EXCEPTION 'company and public HTTPS source required'; END IF;
  IF v_adapter='nrs.discovery.v1' AND NOT EXISTS(SELECT 1 FROM public.nrs_opportunities o WHERE o.workspace_id=p_workspace AND lower(btrim(o.name))=v_company AND o.website=v_source AND o.website_verified AND o.website_status BETWEEN 200 AND 299 AND (coalesce(o.updated_at,o.created_at) AT TIME ZONE 'UTC')::date=(r->>'observed_on')::date) THEN RAISE EXCEPTION 'no matching workspace discovery evidence'; END IF;
  IF EXISTS(SELECT 1 FROM public.nrs_bo_prospects WHERE workspace_id=p_workspace AND (company_key=v_company OR source_url=v_source)) THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
  v_id:=nrs_bo_private.sales_command(p_workspace,'record_signal',r||jsonb_build_object('confirmed_source_review',true,'evidence_note',left('Reviewed research adapter '||v_adapter||': '||btrim(p_review),500)));
  v_added:=v_added+1;
 END LOOP;
 v_result:=jsonb_build_object('batch_key',p_batch,'adapter_id',v_adapter,'added',v_added,'duplicates_skipped',v_skipped,'source_count',v_rows,'external_actions',0,'commercial_authority',false);
 INSERT INTO public.nrs_bo_import_receipts(workspace_id,batch_key,adapter_id,payload_sha256,reviewed_by,source_count,result)
 VALUES(p_workspace,p_batch,v_adapter,v_hash,u,v_rows,v_result);
 RETURN v_result;
END $$;

CREATE FUNCTION nrs_bo_private.distribution_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;p public.nrs_bo_prospects%ROWTYPE;b public.nrs_bo_distribution_partners%ROWTYPE;r public.nrs_bo_partner_referrals%ROWTYPE;v uuid;ref text;days int;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>4000 THEN RAISE EXCEPTION 'invalid command'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;PERFORM public.nrs_require_manager(p_workspace);
 IF p_action='authorize_partner' THEN
  SELECT * INTO p FROM public.nrs_bo_prospects WHERE id=(p_payload->>'prospect_id')::uuid AND workspace_id=p_workspace;
  ref:=btrim(coalesce(p_payload->>'agreement_ref',''));days:=(p_payload->>'days')::int;
  IF NOT FOUND OR p.segment<>'outsourcing_partner' OR p.stage NOT IN ('qualified','proposal','contracted') OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR char_length(ref) NOT BETWEEN 8 AND 240 OR days IS NULL OR days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'reviewed partner and actual written distribution agreement required'; END IF;
  INSERT INTO public.nrs_bo_distribution_partners(workspace_id,prospect_id,channel,agreement_ref,authorized_until,authorized_by)
  VALUES(p_workspace,p.id,p_payload->>'channel',ref,now()+make_interval(days=>days),u)
  ON CONFLICT(workspace_id,prospect_id) DO UPDATE SET state='active',channel=EXCLUDED.channel,agreement_ref=EXCLUDED.agreement_ref,authorized_until=EXCLUDED.authorized_until,authorized_by=EXCLUDED.authorized_by
  WHERE nrs_bo_distribution_partners.state<>'revoked' RETURNING id INTO v;
  IF v IS NULL THEN RAISE EXCEPTION 'revoked partner cannot be silently reactivated'; END IF;
  INSERT INTO public.nrs_bo_distribution_events(workspace_id,partner_id,kind,reference_id,actor) VALUES(p_workspace,v,'partner.authorized',p.id,u);RETURN v;
 END IF;
 SELECT * INTO b FROM public.nrs_bo_distribution_partners WHERE id=(p_payload->>'partner_id')::uuid AND workspace_id=p_workspace FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'partner unavailable'; END IF;
 IF p_action IN ('pause_partner','revoke_partner') THEN
  IF b.state='revoked' THEN RAISE EXCEPTION 'partner revoked'; END IF;
  UPDATE public.nrs_bo_distribution_partners SET state=CASE p_action WHEN 'pause_partner' THEN 'paused' ELSE 'revoked' END WHERE id=b.id;
  INSERT INTO public.nrs_bo_distribution_events(workspace_id,partner_id,kind,reference_id,actor) VALUES(p_workspace,b.id,CASE p_action WHEN 'pause_partner' THEN 'partner.paused' ELSE 'partner.revoked' END,b.id,u);RETURN b.id;
 ELSIF p_action='record_referral' THEN
  SELECT * INTO p FROM public.nrs_bo_prospects WHERE id=(p_payload->>'prospect_id')::uuid AND workspace_id=p_workspace;
  ref:=btrim(coalesce(p_payload->>'consent_ref',''));
  IF NOT FOUND OR p.id=b.prospect_id OR p.segment='outsourcing_partner' OR p.signal_type<>'partner_referral' OR p.stage NOT IN ('researched','contact_ready','contacted','conversation','qualified')
   OR b.state<>'active' OR b.authorized_until<=now() OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=p_workspace AND m.user_id=b.authorized_by AND m.role IN ('owner','admin'))
   OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR char_length(ref) NOT BETWEEN 8 AND 240 THEN RAISE EXCEPTION 'active partner, actual consented referral and early-stage prospect required'; END IF;
  SELECT * INTO r FROM public.nrs_bo_partner_referrals WHERE prospect_id=p.id;
  IF FOUND THEN IF r.partner_id=b.id THEN RETURN r.id; ELSE RAISE EXCEPTION 'prospect already attributed'; END IF; END IF;
  INSERT INTO public.nrs_bo_partner_referrals(workspace_id,partner_id,prospect_id,consent_ref,recorded_by) VALUES(p_workspace,b.id,p.id,ref,u) RETURNING id INTO v;
  INSERT INTO public.nrs_bo_distribution_events(workspace_id,partner_id,kind,reference_id,actor) VALUES(p_workspace,b.id,'referral.recorded',v,u);RETURN v;
 END IF;
 RAISE EXCEPTION 'unsupported action';
END $$;

CREATE FUNCTION nrs_bo_private.distribution_snapshot(p_workspace uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v jsonb;
BEGIN
 PERFORM public.nrs_require_manager(p_workspace);
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) INTO v FROM (
 SELECT b.id,b.prospect_id,p.company,b.channel,b.state,b.authorized_until,b.created_at,
 (b.state='active' AND b.authorized_until>now() AND EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=p_workspace AND m.user_id=b.authorized_by AND m.role IN ('owner','admin'))) AS current_authority,
 (SELECT count(*) FROM public.nrs_bo_partner_referrals r WHERE r.partner_id=b.id) AS referrals,
 (SELECT count(*) FROM public.nrs_bo_partner_referrals r JOIN public.nrs_bo_prospects q ON q.id=r.prospect_id AND q.workspace_id=p_workspace WHERE r.partner_id=b.id AND q.stage='contracted') AS contracted,
 (SELECT count(*) FROM public.nrs_bo_partner_referrals r JOIN public.nrs_bo_prospects q ON q.id=r.prospect_id AND q.workspace_id=p_workspace WHERE r.partner_id=b.id AND q.stage='contracted' AND EXISTS(SELECT 1 FROM public.nrs_bo_periods t WHERE t.contract_id=q.linked_contract AND t.workspace_id=p_workspace AND t.verified_live AND t.funding_state='funded' AND NOT t.frozen)) AS funded_clients
 FROM public.nrs_bo_distribution_partners b JOIN public.nrs_bo_prospects p ON p.id=b.prospect_id AND p.workspace_id=b.workspace_id
 WHERE b.workspace_id=p_workspace ORDER BY b.created_at DESC LIMIT 100
 )x;
 RETURN jsonb_build_object('partners',v,'observed_at',now(),'evidence','operator-recorded partner authority and current processor funding','payouts_enabled',false);
END $$;

REVOKE ALL ON FUNCTION nrs_bo_private.import_research(uuid,uuid,jsonb,text),nrs_bo_private.distribution_command(uuid,text,jsonb),nrs_bo_private.distribution_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.import_research(uuid,uuid,jsonb,text),nrs_bo_private.distribution_command(uuid,text,jsonb),nrs_bo_private.distribution_snapshot(uuid) TO authenticated;
CREATE FUNCTION public.nrs_bo_import_research(p_workspace uuid,p_batch uuid,p_packet jsonb,p_review text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.import_research(p_workspace,p_batch,p_packet,p_review) $$;
CREATE FUNCTION public.nrs_bo_distribution_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.distribution_command(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_bo_distribution_snapshot(p_workspace uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.distribution_snapshot(p_workspace) $$;
REVOKE ALL ON FUNCTION public.nrs_bo_import_research(uuid,uuid,jsonb,text),public.nrs_bo_distribution_command(uuid,text,jsonb),public.nrs_bo_distribution_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_bo_import_research(uuid,uuid,jsonb,text),public.nrs_bo_distribution_command(uuid,text,jsonb),public.nrs_bo_distribution_snapshot(uuid) TO authenticated;
 OR v_source ~* '^https://[^/?#]+[.](local|internal|localhost)([/?#]|$)' THEN RAISE EXCEPTION 'company and public HTTPS source required'; END IF;
  IF v_adapter='nrs.discovery.v1' AND NOT EXISTS(SELECT 1 FROM public.nrs_opportunities o WHERE o.workspace_id=p_workspace AND lower(btrim(o.name))=v_company AND o.website=v_source AND o.website_verified AND o.website_status BETWEEN 200 AND 299 AND (coalesce(o.updated_at,o.created_at) AT TIME ZONE 'UTC')::date=(r->>'observed_on')::date) THEN RAISE EXCEPTION 'no matching workspace discovery evidence'; END IF;
  IF EXISTS(SELECT 1 FROM public.nrs_bo_prospects WHERE workspace_id=p_workspace AND (company_key=v_company OR source_url=v_source)) THEN v_skipped:=v_skipped+1;CONTINUE; END IF;
  v_id:=nrs_bo_private.sales_command(p_workspace,'record_signal',r||jsonb_build_object('confirmed_source_review',true,'evidence_note',left('Reviewed research adapter '||v_adapter||': '||btrim(p_review),500)));
  v_added:=v_added+1;
 END LOOP;
 v_result:=jsonb_build_object('batch_key',p_batch,'adapter_id',v_adapter,'added',v_added,'duplicates_skipped',v_skipped,'source_count',v_rows,'external_actions',0,'commercial_authority',false);
 INSERT INTO public.nrs_bo_import_receipts(workspace_id,batch_key,adapter_id,payload_sha256,reviewed_by,source_count,result)
 VALUES(p_workspace,p_batch,v_adapter,v_hash,u,v_rows,v_result);
 RETURN v_result;
END $$;

CREATE FUNCTION nrs_bo_private.distribution_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE u uuid;p public.nrs_bo_prospects%ROWTYPE;b public.nrs_bo_distribution_partners%ROWTYPE;r public.nrs_bo_partner_referrals%ROWTYPE;v uuid;ref text;days int;
BEGIN
 u:=public.nrs_require_manager(p_workspace);
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>4000 THEN RAISE EXCEPTION 'invalid command'; END IF;
 PERFORM 1 FROM public.nrs_workspaces WHERE id=p_workspace FOR UPDATE;PERFORM public.nrs_require_manager(p_workspace);
 IF p_action='authorize_partner' THEN
  SELECT * INTO p FROM public.nrs_bo_prospects WHERE id=(p_payload->>'prospect_id')::uuid AND workspace_id=p_workspace;
  ref:=btrim(coalesce(p_payload->>'agreement_ref',''));days:=(p_payload->>'days')::int;
  IF NOT FOUND OR p.segment<>'outsourcing_partner' OR p.stage NOT IN ('qualified','proposal','contracted') OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR char_length(ref) NOT BETWEEN 8 AND 240 OR days IS NULL OR days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'reviewed partner and actual written distribution agreement required'; END IF;
  INSERT INTO public.nrs_bo_distribution_partners(workspace_id,prospect_id,channel,agreement_ref,authorized_until,authorized_by)
  VALUES(p_workspace,p.id,p_payload->>'channel',ref,now()+make_interval(days=>days),u)
  ON CONFLICT(workspace_id,prospect_id) DO UPDATE SET state='active',channel=EXCLUDED.channel,agreement_ref=EXCLUDED.agreement_ref,authorized_until=EXCLUDED.authorized_until,authorized_by=EXCLUDED.authorized_by
  WHERE nrs_bo_distribution_partners.state<>'revoked' RETURNING id INTO v;
  IF v IS NULL THEN RAISE EXCEPTION 'revoked partner cannot be silently reactivated'; END IF;
  INSERT INTO public.nrs_bo_distribution_events(workspace_id,partner_id,kind,reference_id,actor) VALUES(p_workspace,v,'partner.authorized',p.id,u);RETURN v;
 END IF;
 SELECT * INTO b FROM public.nrs_bo_distribution_partners WHERE id=(p_payload->>'partner_id')::uuid AND workspace_id=p_workspace FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'partner unavailable'; END IF;
 IF p_action IN ('pause_partner','revoke_partner') THEN
  IF b.state='revoked' THEN RAISE EXCEPTION 'partner revoked'; END IF;
  UPDATE public.nrs_bo_distribution_partners SET state=CASE p_action WHEN 'pause_partner' THEN 'paused' ELSE 'revoked' END WHERE id=b.id;
  INSERT INTO public.nrs_bo_distribution_events(workspace_id,partner_id,kind,reference_id,actor) VALUES(p_workspace,b.id,CASE p_action WHEN 'pause_partner' THEN 'partner.paused' ELSE 'partner.revoked' END,b.id,u);RETURN b.id;
 ELSIF p_action='record_referral' THEN
  SELECT * INTO p FROM public.nrs_bo_prospects WHERE id=(p_payload->>'prospect_id')::uuid AND workspace_id=p_workspace;
  ref:=btrim(coalesce(p_payload->>'consent_ref',''));
  IF NOT FOUND OR p.id=b.prospect_id OR p.segment='outsourcing_partner' OR p.signal_type<>'partner_referral' OR p.stage NOT IN ('researched','contact_ready','contacted','conversation','qualified')
   OR b.state<>'active' OR b.authorized_until<=now() OR NOT EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=p_workspace AND m.user_id=b.authorized_by AND m.role IN ('owner','admin'))
   OR p_payload->'consent' IS DISTINCT FROM 'true'::jsonb OR char_length(ref) NOT BETWEEN 8 AND 240 THEN RAISE EXCEPTION 'active partner, actual consented referral and early-stage prospect required'; END IF;
  SELECT * INTO r FROM public.nrs_bo_partner_referrals WHERE prospect_id=p.id;
  IF FOUND THEN IF r.partner_id=b.id THEN RETURN r.id; ELSE RAISE EXCEPTION 'prospect already attributed'; END IF; END IF;
  INSERT INTO public.nrs_bo_partner_referrals(workspace_id,partner_id,prospect_id,consent_ref,recorded_by) VALUES(p_workspace,b.id,p.id,ref,u) RETURNING id INTO v;
  INSERT INTO public.nrs_bo_distribution_events(workspace_id,partner_id,kind,reference_id,actor) VALUES(p_workspace,b.id,'referral.recorded',v,u);RETURN v;
 END IF;
 RAISE EXCEPTION 'unsupported action';
END $$;

CREATE FUNCTION nrs_bo_private.distribution_snapshot(p_workspace uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v jsonb;
BEGIN
 PERFORM public.nrs_require_manager(p_workspace);
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) INTO v FROM (
 SELECT b.id,b.prospect_id,p.company,b.channel,b.state,b.authorized_until,b.created_at,
 (b.state='active' AND b.authorized_until>now() AND EXISTS(SELECT 1 FROM public.nrs_memberships m WHERE m.workspace_id=p_workspace AND m.user_id=b.authorized_by AND m.role IN ('owner','admin'))) AS current_authority,
 (SELECT count(*) FROM public.nrs_bo_partner_referrals r WHERE r.partner_id=b.id) AS referrals,
 (SELECT count(*) FROM public.nrs_bo_partner_referrals r JOIN public.nrs_bo_prospects q ON q.id=r.prospect_id AND q.workspace_id=p_workspace WHERE r.partner_id=b.id AND q.stage='contracted') AS contracted,
 (SELECT count(*) FROM public.nrs_bo_partner_referrals r JOIN public.nrs_bo_prospects q ON q.id=r.prospect_id AND q.workspace_id=p_workspace WHERE r.partner_id=b.id AND q.stage='contracted' AND EXISTS(SELECT 1 FROM public.nrs_bo_periods t WHERE t.contract_id=q.linked_contract AND t.workspace_id=p_workspace AND t.verified_live AND t.funding_state='funded' AND NOT t.frozen)) AS funded_clients
 FROM public.nrs_bo_distribution_partners b JOIN public.nrs_bo_prospects p ON p.id=b.prospect_id AND p.workspace_id=b.workspace_id
 WHERE b.workspace_id=p_workspace ORDER BY b.created_at DESC LIMIT 100
 )x;
 RETURN jsonb_build_object('partners',v,'observed_at',now(),'evidence','operator-recorded partner authority and current processor funding','payouts_enabled',false);
END $$;

REVOKE ALL ON FUNCTION nrs_bo_private.import_research(uuid,uuid,jsonb,text),nrs_bo_private.distribution_command(uuid,text,jsonb),nrs_bo_private.distribution_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION nrs_bo_private.import_research(uuid,uuid,jsonb,text),nrs_bo_private.distribution_command(uuid,text,jsonb),nrs_bo_private.distribution_snapshot(uuid) TO authenticated;
CREATE FUNCTION public.nrs_bo_import_research(p_workspace uuid,p_batch uuid,p_packet jsonb,p_review text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.import_research(p_workspace,p_batch,p_packet,p_review) $$;
CREATE FUNCTION public.nrs_bo_distribution_command(p_workspace uuid,p_action text,p_payload jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.distribution_command(p_workspace,p_action,p_payload) $$;
CREATE FUNCTION public.nrs_bo_distribution_snapshot(p_workspace uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$ SELECT nrs_bo_private.distribution_snapshot(p_workspace) $$;
REVOKE ALL ON FUNCTION public.nrs_bo_import_research(uuid,uuid,jsonb,text),public.nrs_bo_distribution_command(uuid,text,jsonb),public.nrs_bo_distribution_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.nrs_bo_import_research(uuid,uuid,jsonb,text),public.nrs_bo_distribution_command(uuid,text,jsonb),public.nrs_bo_distribution_snapshot(uuid) TO authenticated;
