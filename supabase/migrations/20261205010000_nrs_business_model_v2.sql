-- NiteRun Services v2: business model (operators, wholesale catalog, orders, deliverables).
-- Additive except: retires the five v1 service rows (no instances reference them).

DELETE FROM public.nrs_service_definitions
 WHERE id IN ('customer-acquisition','amazon-commerce','b2b-brokerage','service-brokerage','affiliate-commerce')
   AND NOT EXISTS (SELECT 1 FROM public.nrs_service_instances i WHERE i.service_id = nrs_service_definitions.id);

ALTER TABLE public.nrs_objectives DROP CONSTRAINT IF EXISTS nrs_objectives_metric_check;
ALTER TABLE public.nrs_objectives ADD CONSTRAINT nrs_objectives_metric_check
  CHECK (metric IN ('qualified_conversations','qualified_opportunities','meetings_booked','delivered_audits','paying_clients'));

CREATE TABLE IF NOT EXISTS public.nrs_catalog_items (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{2,40}$'),
  name text NOT NULL,
  billing text NOT NULL CHECK (billing IN ('one_time','monthly')),
  wholesale_cents integer NOT NULL CHECK (wholesale_cents >= 0),
  retail_cents integer NOT NULL CHECK (retail_cents >= 0),
  fulfillment text NOT NULL CHECK (fulfillment IN ('autonomous','ai_with_review','scoped')),
  open boolean NOT NULL DEFAULT false,
  department text NOT NULL,
  description text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.nrs_catalog_items IS 'Wholesale catalog. Prices are proposed. open=true only when fulfillment is actually built.';

CREATE TABLE IF NOT EXISTS public.nrs_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES public.nrs_catalog_items(id),
  opportunity_id uuid REFERENCES public.nrs_opportunities(id) ON DELETE SET NULL,
  client_name text NOT NULL CHECK (char_length(client_name) BETWEEN 1 AND 200),
  subject_url text NOT NULL CHECK (char_length(subject_url) BETWEEN 4 AND 300),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','producing','delivered','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  lease_expires_at timestamptz,
  wholesale_cents integer NOT NULL,
  retail_cents integer NOT NULL,
  billing_status text NOT NULL DEFAULT 'pilot_no_charge' CHECK (billing_status IN ('pilot_no_charge','unpaid','paid','refunded')),
  deliverable_id uuid,
  error text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_orders_ws ON public.nrs_orders(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.nrs_deliverables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.nrs_orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('website_audit')),
  subject_url text NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  report jsonb NOT NULL,
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nrs_deliverables_ws ON public.nrs_deliverables(workspace_id, created_at DESC);
ALTER TABLE public.nrs_orders ADD CONSTRAINT nrs_orders_deliverable_fk FOREIGN KEY (deliverable_id) REFERENCES public.nrs_deliverables(id) ON DELETE SET NULL;
CREATE TRIGGER nrs_deliverables_append_only BEFORE UPDATE OR DELETE ON public.nrs_deliverables
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.nrs_forbid_mutation();

CREATE OR REPLACE FUNCTION public.nrs_rename_workspace(p_workspace uuid, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace);
BEGIN
  IF char_length(btrim(COALESCE(p_name,''))) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'name must be 2-80 characters' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_workspaces SET name = btrim(p_name) WHERE id = p_workspace;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'workspace.renamed', 'workspace', p_workspace::text, '', 'user:' || v_uid, jsonb_build_object('name', btrim(p_name)));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_create_order(p_workspace uuid, p_item text, p_opportunity uuid, p_url text, p_client_name text, p_retail_cents integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_item record; v_opp record; v_url text; v_client text; v_id uuid;
BEGIN
  SELECT * INTO v_item FROM public.nrs_catalog_items WHERE id = p_item;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown catalog item' USING ERRCODE = '22023'; END IF;
  IF NOT v_item.open THEN RAISE EXCEPTION '% is not open for orders yet', v_item.name USING ERRCODE = '55000'; END IF;
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RAISE EXCEPTION 'execution is stopped platform-wide' USING ERRCODE = '55000'; END IF;
  IF (SELECT paused FROM public.nrs_workspaces WHERE id = p_workspace) THEN RAISE EXCEPTION 'workspace is paused' USING ERRCODE = '55000'; END IF;
  IF (SELECT count(*) FROM public.nrs_orders WHERE workspace_id = p_workspace AND created_at > now() - interval '24 hours') >= 30 THEN
    RAISE EXCEPTION 'daily order limit reached (30 per workspace)' USING ERRCODE = '54000';
  END IF;
  IF p_opportunity IS NOT NULL THEN
    SELECT * INTO v_opp FROM public.nrs_opportunities WHERE id = p_opportunity AND workspace_id = p_workspace;
    IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
    IF v_opp.website IS NULL THEN RAISE EXCEPTION 'this business has no website listed' USING ERRCODE = '22023'; END IF;
    v_url := v_opp.website; v_client := v_opp.name;
  ELSE
    v_url := btrim(COALESCE(p_url,'')); v_client := btrim(COALESCE(p_client_name,''));
    IF v_url !~* '^(https?://)?[a-z0-9.-]+\.[a-z]{2,}(/.*)?$' OR char_length(v_url) > 300 THEN RAISE EXCEPTION 'enter a valid website address' USING ERRCODE = '22023'; END IF;
    IF char_length(v_client) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'enter the client business name' USING ERRCODE = '22023'; END IF;
  END IF;
  SELECT id INTO v_id FROM public.nrs_orders WHERE workspace_id = p_workspace AND item_id = p_item AND lower(subject_url) = lower(v_url)
     AND status IN ('requested','producing') LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF p_retail_cents IS NOT NULL AND (p_retail_cents < 0 OR p_retail_cents > 10000000) THEN RAISE EXCEPTION 'invalid retail price' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.nrs_orders(workspace_id, item_id, opportunity_id, client_name, subject_url, wholesale_cents, retail_cents, created_by)
  VALUES (p_workspace, p_item, p_opportunity, v_client, v_url, v_item.wholesale_cents, COALESCE(p_retail_cents, v_item.retail_cents), v_uid)
  RETURNING id INTO v_id;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'order.requested', 'order', v_id::text, v_item.name || ' for ' || v_client,
    'user:' || v_uid, jsonb_build_object('item', p_item, 'billing', 'pilot_no_charge'));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_retry_order(p_order uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_o record; v_uid uuid;
BEGIN
  SELECT * INTO v_o FROM public.nrs_orders WHERE id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v_o.workspace_id);
  IF v_o.status NOT IN ('failed','requested') AND NOT (v_o.status = 'producing' AND v_o.lease_expires_at < now()) THEN
    RAISE EXCEPTION 'order is %', v_o.status USING ERRCODE = '55000'; END IF;
  IF v_o.attempts >= v_o.max_attempts THEN RAISE EXCEPTION 'retry limit reached' USING ERRCODE = '54000'; END IF;
  UPDATE public.nrs_orders SET status = 'requested', error = NULL, updated_at = now() WHERE id = p_order;
  PERFORM public.nrs_audit(v_o.workspace_id, 'user', v_uid, 'order.retry_requested', 'order', p_order::text, '', 'user:' || v_uid);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_audit_claim(p_order uuid, p_user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_o record; v_ws record;
BEGIN
  SELECT * INTO v_o FROM public.nrs_orders WHERE id = p_order;
  IF NOT FOUND THEN RETURN jsonb_build_object('claimed', false, 'reason', 'not_found'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.nrs_memberships WHERE workspace_id = v_o.workspace_id AND user_id = p_user AND role IN ('owner','admin')) THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'not_authorized'); END IF;
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RETURN jsonb_build_object('claimed', false, 'reason', 'global_stop'); END IF;
  SELECT * INTO v_ws FROM public.nrs_workspaces WHERE id = v_o.workspace_id;
  IF v_ws.paused THEN RETURN jsonb_build_object('claimed', false, 'reason', 'workspace_paused'); END IF;
  UPDATE public.nrs_orders SET status = 'producing', attempts = attempts + 1, lease_expires_at = now() + interval '3 minutes', updated_at = now()
   WHERE id = p_order AND item_id = 'website-audit' AND attempts < max_attempts
     AND (status = 'requested' OR (status = 'producing' AND lease_expires_at < now()))
  RETURNING * INTO v_o;
  IF NOT FOUND THEN RETURN jsonb_build_object('claimed', false, 'reason', 'not_claimable'); END IF;
  PERFORM public.nrs_audit(v_o.workspace_id, 'system', NULL, 'order.producing', 'order', p_order::text,
    'Production department: website audit, attempt ' || v_o.attempts, 'user:' || p_user);
  RETURN jsonb_build_object('claimed', true, 'order_id', v_o.id, 'workspace_id', v_o.workspace_id, 'url', v_o.subject_url,
    'client_name', v_o.client_name, 'opportunity_id', v_o.opportunity_id, 'agency_name', v_ws.name);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_audit_finish(p_order uuid, p_ok boolean, p_score integer, p_report jsonb, p_sha text, p_error text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_o record; v_d uuid;
BEGIN
  SELECT * INTO v_o FROM public.nrs_orders WHERE id = p_order AND status = 'producing' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_ok THEN
    INSERT INTO public.nrs_deliverables(workspace_id, order_id, kind, subject_url, score, report, content_sha256)
    VALUES (v_o.workspace_id, p_order, 'website_audit', v_o.subject_url, p_score, p_report, p_sha) RETURNING id INTO v_d;
    UPDATE public.nrs_orders SET status = 'delivered', deliverable_id = v_d, lease_expires_at = NULL, error = NULL, updated_at = now() WHERE id = p_order;
  ELSE
    UPDATE public.nrs_orders SET status = 'failed', lease_expires_at = NULL, error = left(p_error, 500), updated_at = now() WHERE id = p_order;
  END IF;
  PERFORM public.nrs_audit(v_o.workspace_id, 'system', NULL, CASE WHEN p_ok THEN 'order.delivered' ELSE 'order.failed' END, 'order', p_order::text,
    CASE WHEN p_ok THEN 'Website audit delivered, score ' || p_score ELSE COALESCE(p_error,'') END, 'order:' || p_order,
    jsonb_build_object('deliverable_id', v_d));
  RETURN v_d;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nrs_catalog_items','nrs_orders','nrs_deliverables'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT SELECT ON public.nrs_catalog_items TO anon, authenticated;
GRANT SELECT ON public.nrs_orders, public.nrs_deliverables TO authenticated;
CREATE POLICY nrs_catalog_read ON public.nrs_catalog_items FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY nrs_orders_read ON public.nrs_orders FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
CREATE POLICY nrs_deliverables_read ON public.nrs_deliverables FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));

REVOKE ALL ON FUNCTION public.nrs_rename_workspace(uuid,text), public.nrs_create_order(uuid,text,uuid,text,text,integer),
  public.nrs_retry_order(uuid), public.nrs_audit_claim(uuid,uuid), public.nrs_audit_finish(uuid,boolean,integer,jsonb,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_rename_workspace(uuid,text), public.nrs_create_order(uuid,text,uuid,text,text,integer),
  public.nrs_retry_order(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_audit_claim(uuid,uuid), public.nrs_audit_finish(uuid,boolean,integer,jsonb,text,text) TO service_role;
