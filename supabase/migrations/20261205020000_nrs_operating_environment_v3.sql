-- NiteRun Services v3: universal commercial operating environment.
-- Additive only. Business identity, offerings, capability maturity registry, distribution network,
-- financial ledger and rules-based intelligence proposals.

-- ------------------------------------------------------------ business identity
CREATE TABLE IF NOT EXISTS public.nrs_business_profiles (
  workspace_id uuid PRIMARY KEY REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  business_type text NOT NULL REFERENCES public.nrs_service_definitions(id),
  brand_name text NOT NULL CHECK (char_length(brand_name) BETWEEN 2 AND 80),
  tagline text NOT NULL DEFAULT '' CHECK (char_length(tagline) <= 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1200),
  website text CHECK (website IS NULL OR char_length(website) <= 300),
  contact_email text CHECK (contact_email IS NULL OR contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  target_markets jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------ offerings (what this business sells)
CREATE TABLE IF NOT EXISTS public.nrs_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('wholesale','distribution')),
  item_id text NOT NULL,
  retail_cents integer NOT NULL CHECK (retail_cents BETWEEN 0 AND 100000000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, source, item_id)
);

-- ------------------------------------------------------------ capability maturity registry
CREATE TABLE IF NOT EXISTS public.nrs_capabilities (
  id text PRIMARY KEY CHECK (id ~ '^[a-z]+\.[a-z_]+$'),
  department text NOT NULL CHECK (department IN ('Research','Sales','Marketing','Production','Procurement','Operations','Financial','Intelligence','Platform')),
  name text NOT NULL,
  maturity text NOT NULL CHECK (maturity IN ('planned','in_development','implemented','tested','commercially_available','independently_verified')),
  evidence text NOT NULL DEFAULT '',
  business_types text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.nrs_capabilities IS 'Honest capability status. implemented = code exists; tested = automated tests pass; commercially_available = sold and billed; independently_verified = real external outcome confirmed.';

-- ------------------------------------------------------------ distribution network
CREATE TABLE IF NOT EXISTS public.nrs_partner_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company text NOT NULL CHECK (char_length(company) BETWEEN 2 AND 160),
  website text NOT NULL CHECK (char_length(website) BETWEEN 4 AND 300),
  offer text NOT NULL CHECK (char_length(offer) BETWEEN 10 AND 1200),
  proposed_commission text NOT NULL DEFAULT '' CHECK (char_length(proposed_commission) <= 200),
  contact_email text NOT NULL CHECK (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','under_review','approved','declined')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_distribution_offers (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{2,60}$'),
  partner_name text NOT NULL,
  product_name text NOT NULL,
  description text NOT NULL,
  price_description text NOT NULL,
  commission_description text NOT NULL,
  agreement_ref text NOT NULL,
  status text NOT NULL DEFAULT 'authorized' CHECK (status IN ('authorized','paused','retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.nrs_distribution_offers IS 'Only offers backed by a signed agreement (agreement_ref) may be inserted. Empty until the first partner signs.';

-- ------------------------------------------------------------ financial ledger (append-only)
CREATE TABLE IF NOT EXISTS public.nrs_financial_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('revenue','refund','expense','wholesale_cost','commission_income')),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 0 AND 100000000),
  occurred_on date NOT NULL,
  order_id uuid REFERENCES public.nrs_orders(id) ON DELETE SET NULL,
  offering_item text,
  memo text NOT NULL DEFAULT '' CHECK (char_length(memo) <= 300),
  verification text NOT NULL DEFAULT 'reported' CHECK (verification IN ('reported','verified')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','platform','stripe')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_fin_ws ON public.nrs_financial_entries(workspace_id, occurred_on DESC);
CREATE TRIGGER nrs_fin_append_only BEFORE UPDATE OR DELETE ON public.nrs_financial_entries
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.nrs_forbid_mutation();

-- ------------------------------------------------------------ intelligence proposals
CREATE TABLE IF NOT EXISTS public.nrs_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  rule_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('new_offering','sales_action','market','operations')),
  title text NOT NULL,
  rationale text NOT NULL,
  item_id text,
  est_units integer,
  est_retail_cents integer,
  est_wholesale_cents integer,
  confidence text NOT NULL CHECK (confidence IN ('low','medium','high')),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','dismissed')),
  engine text NOT NULL DEFAULT 'rules_v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS nrs_proposals_open_rule ON public.nrs_proposals(workspace_id, rule_key) WHERE status = 'proposed';

-- ------------------------------------------------------------ RPCs
CREATE OR REPLACE FUNCTION public.nrs_upsert_business_profile(p_workspace uuid, p_type text, p_brand text, p_tagline text,
  p_description text, p_website text, p_email text, p_markets jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.nrs_service_definitions WHERE id = p_type) THEN RAISE EXCEPTION 'unknown business type' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(COALESCE(p_markets,'[]'::jsonb)) <> 'array' OR jsonb_array_length(COALESCE(p_markets,'[]'::jsonb)) > 10 THEN
    RAISE EXCEPTION 'target markets must be a list of up to 10' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.nrs_business_profiles(workspace_id, business_type, brand_name, tagline, description, website, contact_email, target_markets)
  VALUES (p_workspace, p_type, btrim(p_brand), COALESCE(btrim(p_tagline),''), COALESCE(btrim(p_description),''), NULLIF(btrim(p_website),''),
    NULLIF(btrim(p_email),''), COALESCE(p_markets,'[]'::jsonb))
  ON CONFLICT (workspace_id) DO UPDATE SET business_type = EXCLUDED.business_type, brand_name = EXCLUDED.brand_name, tagline = EXCLUDED.tagline,
    description = EXCLUDED.description, website = EXCLUDED.website, contact_email = EXCLUDED.contact_email,
    target_markets = EXCLUDED.target_markets, updated_at = now();
  UPDATE public.nrs_workspaces SET name = btrim(p_brand) WHERE id = p_workspace;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'business.identity_updated', 'business_profile', p_workspace::text, '', 'user:' || v_uid,
    jsonb_build_object('type', p_type));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_set_offering(p_workspace uuid, p_source text, p_item text, p_retail_cents integer, p_active boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_id uuid;
BEGIN
  IF p_source = 'wholesale' AND NOT EXISTS (SELECT 1 FROM public.nrs_catalog_items WHERE id = p_item) THEN RAISE EXCEPTION 'unknown catalog item' USING ERRCODE = '22023'; END IF;
  IF p_source = 'distribution' AND NOT EXISTS (SELECT 1 FROM public.nrs_distribution_offers WHERE id = p_item AND status = 'authorized') THEN
    RAISE EXCEPTION 'no authorized distribution offer with that id' USING ERRCODE = '22023'; END IF;
  IF p_source NOT IN ('wholesale','distribution') THEN RAISE EXCEPTION 'bad source' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.nrs_offerings(workspace_id, source, item_id, retail_cents, active)
  VALUES (p_workspace, p_source, p_item, p_retail_cents, COALESCE(p_active, true))
  ON CONFLICT (workspace_id, source, item_id) DO UPDATE SET retail_cents = EXCLUDED.retail_cents, active = EXCLUDED.active, updated_at = now()
  RETURNING id INTO v_id;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, CASE WHEN COALESCE(p_active,true) THEN 'offering.activated' ELSE 'offering.deactivated' END,
    'offering', v_id::text, p_item, 'user:' || v_uid, jsonb_build_object('retail_cents', p_retail_cents));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_record_entry(p_workspace uuid, p_kind text, p_amount_cents integer, p_occurred_on date,
  p_order uuid, p_item text, p_memo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_id uuid;
BEGIN
  IF p_order IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.nrs_orders WHERE id = p_order AND workspace_id = p_workspace) THEN
    RAISE EXCEPTION 'order not found' USING ERRCODE = '42501'; END IF;
  IF p_occurred_on IS NULL OR p_occurred_on > current_date + 1 THEN RAISE EXCEPTION 'invalid date' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, order_id, offering_item, memo, verification, source, created_by)
  VALUES (p_workspace, p_kind, p_amount_cents, p_occurred_on, p_order, p_item, COALESCE(p_memo,''), 'reported', 'manual', v_uid)
  RETURNING id INTO v_id;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'finance.entry_reported', 'financial_entry', v_id::text,
    p_kind || ' ' || (p_amount_cents::numeric/100)::text, 'user:' || v_uid, jsonb_build_object('verification','reported'));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_apply_partner(p_company text, p_website text, p_offer text, p_commission text, p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '28000'; END IF;
  IF (SELECT count(*) FROM public.nrs_partner_applications WHERE submitted_by = v_uid AND created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'application limit reached for today' USING ERRCODE = '54000'; END IF;
  INSERT INTO public.nrs_partner_applications(submitted_by, company, website, offer, proposed_commission, contact_email)
  VALUES (v_uid, btrim(p_company), btrim(p_website), btrim(p_offer), COALESCE(btrim(p_commission),''), btrim(p_email)) RETURNING id INTO v_id;
  PERFORM public.nrs_audit(NULL, 'user', v_uid, 'partner.applied', 'partner_application', v_id::text, btrim(p_company), 'user:' || v_uid);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_decide_proposal(p_proposal uuid, p_decision text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_p record; v_uid uuid; v_item record;
BEGIN
  SELECT * INTO v_p FROM public.nrs_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_p.workspace_id);
  IF p_decision NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'bad decision' USING ERRCODE = '22023'; END IF;
  IF v_p.status <> 'proposed' THEN RAISE EXCEPTION 'already %', v_p.status USING ERRCODE = '55000'; END IF;
  UPDATE public.nrs_proposals SET status = p_decision, decided_at = now() WHERE id = p_proposal;
  IF p_decision = 'accepted' AND v_p.kind = 'new_offering' AND v_p.item_id IS NOT NULL THEN
    SELECT * INTO v_item FROM public.nrs_catalog_items WHERE id = v_p.item_id;
    IF FOUND THEN
      INSERT INTO public.nrs_offerings(workspace_id, source, item_id, retail_cents) VALUES (v_p.workspace_id, 'wholesale', v_item.id, v_item.retail_cents)
      ON CONFLICT (workspace_id, source, item_id) DO UPDATE SET active = true, updated_at = now();
    END IF;
  END IF;
  PERFORM public.nrs_audit(v_p.workspace_id, 'user', v_uid, 'proposal.' || p_decision, 'proposal', p_proposal::text, v_p.title, 'user:' || v_uid);
END $$;

-- Rules-based intelligence v1: proposals derived only from this workspace's verified records.
CREATE OR REPLACE FUNCTION public.nrs_generate_proposals(p_workspace uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); n integer := 0; c integer; v_ids jsonb; i record;
BEGIN
  -- R1: prospects without any website -> landing page offer
  SELECT count(*), COALESCE(jsonb_agg(id) FILTER (WHERE rn <= 10), '[]') INTO c, v_ids
    FROM (SELECT id, row_number() OVER (ORDER BY score DESC) rn FROM public.nrs_opportunities
           WHERE workspace_id = p_workspace AND website IS NULL AND status <> 'rejected') s;
  IF c >= 3 THEN
    SELECT * INTO i FROM public.nrs_catalog_items WHERE id = 'landing-page';
    INSERT INTO public.nrs_proposals(workspace_id, rule_key, kind, title, rationale, item_id, est_units, est_retail_cents, est_wholesale_cents, confidence, evidence)
    VALUES (p_workspace, 'r1_no_website_landing_page', 'new_offering', 'Offer landing pages to ' || c || ' businesses with no website',
      c || ' businesses your workforce discovered list no website in public records. A landing page is the smallest useful offer for them.',
      i.id, c, i.retail_cents, i.wholesale_cents, CASE WHEN c >= 10 THEN 'medium' ELSE 'low' END,
      jsonb_build_object('opportunity_ids', v_ids, 'source', 'nrs_opportunities.website IS NULL', 'note', 'Production of landing pages is not open yet.'))
    ON CONFLICT (workspace_id, rule_key) WHERE status = 'proposed' DO UPDATE SET est_units = EXCLUDED.est_units, title = EXCLUDED.title,
      rationale = EXCLUDED.rationale, evidence = EXCLUDED.evidence, confidence = EXCLUDED.confidence;
    n := n + 1;
  END IF;
  -- R2: delivered audits scoring under 60 -> website rebuild
  SELECT count(*), COALESCE(jsonb_agg(d.id) FILTER (WHERE true), '[]') INTO c, v_ids
    FROM public.nrs_deliverables d WHERE d.workspace_id = p_workspace AND d.kind = 'website_audit' AND d.score < 60;
  IF c >= 1 THEN
    SELECT * INTO i FROM public.nrs_catalog_items WHERE id = 'business-website';
    INSERT INTO public.nrs_proposals(workspace_id, rule_key, kind, title, rationale, item_id, est_units, est_retail_cents, est_wholesale_cents, confidence, evidence)
    VALUES (p_workspace, 'r2_low_audit_rebuild', 'new_offering', 'Propose website rebuilds to ' || c || ' audited businesses',
      c || ' delivered audits scored below 60/100. Their problems are documented in the reports you can share with them.',
      i.id, c, i.retail_cents, i.wholesale_cents, CASE WHEN c >= 5 THEN 'medium' ELSE 'low' END,
      jsonb_build_object('deliverable_ids', v_ids, 'source', 'nrs_deliverables.score < 60', 'note', 'Website production is not open yet.'))
    ON CONFLICT (workspace_id, rule_key) WHERE status = 'proposed' DO UPDATE SET est_units = EXCLUDED.est_units, title = EXCLUDED.title,
      rationale = EXCLUDED.rationale, evidence = EXCLUDED.evidence, confidence = EXCLUDED.confidence;
    n := n + 1;
  END IF;
  -- R3: verified-website prospects with no audit yet -> run audits (sales action)
  SELECT count(*), COALESCE(jsonb_agg(o.id) FILTER (WHERE true), '[]') INTO c, v_ids
    FROM public.nrs_opportunities o WHERE o.workspace_id = p_workspace AND o.website_verified AND o.status <> 'rejected'
     AND NOT EXISTS (SELECT 1 FROM public.nrs_orders r WHERE r.opportunity_id = o.id AND r.item_id = 'website-audit');
  IF c >= 1 THEN
    SELECT * INTO i FROM public.nrs_catalog_items WHERE id = 'website-audit';
    INSERT INTO public.nrs_proposals(workspace_id, rule_key, kind, title, rationale, item_id, est_units, est_retail_cents, est_wholesale_cents, confidence, evidence)
    VALUES (p_workspace, 'r3_audit_verified_prospects', 'sales_action', 'Audit ' || c || ' verified prospects before contacting them',
      'These businesses have working websites. An audit gives your outreach specific, verifiable problems to reference.',
      i.id, c, i.retail_cents, i.wholesale_cents, 'medium', jsonb_build_object('opportunity_ids', v_ids))
    ON CONFLICT (workspace_id, rule_key) WHERE status = 'proposed' DO UPDATE SET est_units = EXCLUDED.est_units, title = EXCLUDED.title, evidence = EXCLUDED.evidence;
    n := n + 1;
  END IF;
  -- R4: no active offerings -> start with the validated production capability
  IF NOT EXISTS (SELECT 1 FROM public.nrs_offerings WHERE workspace_id = p_workspace AND active) THEN
    SELECT * INTO i FROM public.nrs_catalog_items WHERE id = 'website-audit';
    INSERT INTO public.nrs_proposals(workspace_id, rule_key, kind, title, rationale, item_id, est_units, est_retail_cents, est_wholesale_cents, confidence, evidence)
    VALUES (p_workspace, 'r4_first_offering', 'new_offering', 'Add the website audit to what your business sells',
      'It is the only production capability that is open for orders and fully automated today.', i.id, NULL, i.retail_cents, i.wholesale_cents, 'high',
      jsonb_build_object('catalog_open', true))
    ON CONFLICT (workspace_id, rule_key) WHERE status = 'proposed' DO NOTHING;
    n := n + 1;
  END IF;
  -- R5: delivered orders without any reported revenue -> close the loop
  SELECT count(*) INTO c FROM public.nrs_orders o WHERE o.workspace_id = p_workspace AND o.status = 'delivered'
     AND NOT EXISTS (SELECT 1 FROM public.nrs_financial_entries f WHERE f.order_id = o.id AND f.kind = 'revenue');
  IF c >= 1 THEN
    INSERT INTO public.nrs_proposals(workspace_id, rule_key, kind, title, rationale, confidence, evidence)
    VALUES (p_workspace, 'r5_unreported_revenue', 'operations', 'Record payment status for ' || c || ' delivered orders',
      'Delivered work with no recorded revenue cannot be measured. Record what each client paid, or zero for free samples.', 'high',
      jsonb_build_object('orders', c))
    ON CONFLICT (workspace_id, rule_key) WHERE status = 'proposed' DO UPDATE SET title = EXCLUDED.title, evidence = EXCLUDED.evidence;
    n := n + 1;
  END IF;
  PERFORM public.nrs_audit(p_workspace, 'system', NULL, 'intelligence.proposals_generated', 'workspace', p_workspace::text,
    n || ' rule(s) produced proposals', 'user:' || v_uid, jsonb_build_object('engine','rules_v1'));
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_admin_set_capability(p_id text, p_maturity text, p_evidence text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF p_maturity IN ('commercially_available','independently_verified') AND char_length(btrim(COALESCE(p_evidence,''))) < 10 THEN
    RAISE EXCEPTION 'this maturity level requires written evidence' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_capabilities SET maturity = p_maturity, evidence = COALESCE(p_evidence, evidence), updated_at = now() WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown capability' USING ERRCODE = '22023'; END IF;
  PERFORM public.nrs_audit(NULL, 'admin', v_uid, 'capability.maturity_changed', 'capability', p_id, p_maturity || ': ' || COALESCE(p_evidence,''), 'admin:' || v_uid);
END $$;

-- ------------------------------------------------------------ grants + RLS
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nrs_business_profiles','nrs_offerings','nrs_capabilities','nrs_partner_applications','nrs_distribution_offers',
    'nrs_financial_entries','nrs_proposals'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT SELECT ON public.nrs_capabilities, public.nrs_distribution_offers TO anon, authenticated;
GRANT SELECT ON public.nrs_business_profiles, public.nrs_offerings, public.nrs_financial_entries, public.nrs_proposals, public.nrs_partner_applications TO authenticated;
CREATE POLICY nrs_caps_read ON public.nrs_capabilities FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY nrs_offers_read ON public.nrs_distribution_offers FOR SELECT TO anon, authenticated USING (status = 'authorized');
CREATE POLICY nrs_profiles_read ON public.nrs_business_profiles FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_offerings_read ON public.nrs_offerings FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_fin_read ON public.nrs_financial_entries FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_proposals_read ON public.nrs_proposals FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_partner_apps_read ON public.nrs_partner_applications FOR SELECT TO authenticated USING (submitted_by = auth.uid() OR public.nrs_is_admin());

REVOKE ALL ON FUNCTION public.nrs_upsert_business_profile(uuid,text,text,text,text,text,text,jsonb), public.nrs_set_offering(uuid,text,text,integer,boolean),
  public.nrs_record_entry(uuid,text,integer,date,uuid,text,text), public.nrs_apply_partner(text,text,text,text,text), public.nrs_decide_proposal(uuid,text),
  public.nrs_generate_proposals(uuid), public.nrs_admin_set_capability(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_upsert_business_profile(uuid,text,text,text,text,text,text,jsonb), public.nrs_set_offering(uuid,text,text,integer,boolean),
  public.nrs_record_entry(uuid,text,integer,date,uuid,text,text), public.nrs_apply_partner(text,text,text,text,text), public.nrs_decide_proposal(uuid,text),
  public.nrs_generate_proposals(uuid), public.nrs_admin_set_capability(text,text,text) TO authenticated;
