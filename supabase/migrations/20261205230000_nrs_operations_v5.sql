-- NiteRun Services v5: the operating engine for remotely run service companies (any enterprise type),
-- customer storefronts with recurring plans, contractor hiring, visit execution with checklist + photo QA,
-- charge-after-QA billing, ratings and issues, 24/7 operations loop, and the owner buy-in storefront
-- gated by disclosure-document receipt and a waiting period.

-- ================================================================ enterprise playbooks
CREATE TABLE IF NOT EXISTS public.nrs_enterprise_types (
  id text PRIMARY KEY CHECK (id ~ '^[a-z_]{3,40}$'),
  name text NOT NULL, unit_noun text NOT NULL DEFAULT 'visit',
  size_labels jsonb NOT NULL,           -- {"s": "...", "m": "...", "l": "...", "xl": "..."}
  checklist jsonb NOT NULL,             -- [{"area": "...", "items": ["..."]}]
  provider_noun text NOT NULL DEFAULT 'provider',
  sort integer NOT NULL DEFAULT 0
);
INSERT INTO public.nrs_enterprise_types(id, name, unit_noun, size_labels, checklist, provider_noun, sort) VALUES
 ('cleaning','Residential cleaning','cleaning','{"s":"Studio to 2 bedrooms","m":"3 bedrooms","l":"4 bedrooms","xl":"5+ bedrooms"}',
  '[{"area":"Kitchen","items":["Counters and backsplash wiped","Sink scrubbed","Appliance fronts wiped","Floor vacuumed and mopped"]},{"area":"Bathrooms","items":["Toilet, tub and shower scrubbed","Mirrors and fixtures shined","Floor mopped"]},{"area":"Bedrooms and living areas","items":["Surfaces dusted","Floors vacuumed","Trash emptied"]}]','cleaner',1),
 ('turnover','Rental turnover','turnover','{"s":"Studio to 1 bedroom","m":"2 bedrooms","l":"3 bedrooms","xl":"4+ bedrooms"}',
  '[{"area":"Linens","items":["Beds stripped and remade","Fresh towels staged"]},{"area":"Kitchen","items":["Dishes done and put away","Counters and appliances wiped","Supplies restocked"]},{"area":"Bathrooms","items":["Fully cleaned","Toiletries restocked"]},{"area":"Inspection","items":["Damage checked and photographed","Trash removed"]}]','turnover tech',2),
 ('detailing','Mobile detailing','detail','{"s":"Coupe or sedan","m":"Small SUV","l":"Large SUV or truck","xl":"Van or oversized"}',
  '[{"area":"Exterior","items":["Hand wash and dry","Wheels and tires cleaned","Windows cleaned"]},{"area":"Interior","items":["Vacuumed","Surfaces wiped","Interior glass cleaned"]}]','detailer',3),
 ('lawn','Lawn care','service','{"s":"Under 5,000 sq ft","m":"5,000-10,000 sq ft","l":"10,000-20,000 sq ft","xl":"Over 20,000 sq ft"}',
  '[{"area":"Lawn","items":["Mowed","Edged","Clippings blown off hard surfaces"]},{"area":"Beds","items":["Weeds pulled","Debris removed"]}]','crew',4),
 ('cleanout','Property cleanout','job','{"s":"Single room","m":"Half house","l":"Full house","xl":"Estate or commercial"}',
  '[{"area":"Removal","items":["Items removed as agreed","Donations separated"]},{"area":"Finish","items":["Floors swept","Final photos taken"]}]','crew',5),
 ('facilities','Commercial facilities','service','{"s":"Under 2,000 sq ft","m":"2,000-5,000 sq ft","l":"5,000-15,000 sq ft","xl":"Over 15,000 sq ft"}',
  '[{"area":"Common areas","items":["Trash emptied","Floors cleaned","Surfaces wiped"]},{"area":"Restrooms","items":["Sanitized","Restocked"]}]','crew',6)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, unit_noun = EXCLUDED.unit_noun, size_labels = EXCLUDED.size_labels, checklist = EXCLUDED.checklist,
  provider_noun = EXCLUDED.provider_noun, sort = EXCLUDED.sort;

-- ================================================================ storefronts and services
CREATE TABLE IF NOT EXISTS public.nrs_storefronts (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  workspace_id uuid NOT NULL UNIQUE REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  enterprise_type text NOT NULL REFERENCES public.nrs_enterprise_types(id),
  brand text NOT NULL CHECK (char_length(brand) BETWEEN 2 AND 80),
  tagline text NOT NULL DEFAULT '' CHECK (char_length(tagline) <= 160),
  city text NOT NULL, state text NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  email text NOT NULL DEFAULT '' CHECK (email = '' OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  service_zips text[] NOT NULL DEFAULT '{}',
  disc_weekly integer NOT NULL DEFAULT 15 CHECK (disc_weekly BETWEEN 0 AND 50),
  disc_biweekly integer NOT NULL DEFAULT 10 CHECK (disc_biweekly BETWEEN 0 AND 50),
  disc_monthly integer NOT NULL DEFAULT 5 CHECK (disc_monthly BETWEEN 0 AND 50),
  provider_pay_pct integer NOT NULL DEFAULT 55 CHECK (provider_pay_pct BETWEEN 10 AND 90),
  card_payments boolean NOT NULL DEFAULT false,   -- true only when the company has Stripe set up
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  price_s integer NOT NULL CHECK (price_s BETWEEN 500 AND 500000), price_m integer NOT NULL CHECK (price_m BETWEEN 500 AND 500000),
  price_l integer NOT NULL CHECK (price_l BETWEEN 500 AND 500000), price_xl integer NOT NULL CHECK (price_xl BETWEEN 500 AND 500000),
  recurring_ok boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true, sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ================================================================ customers, properties, plans, visits
CREATE TABLE IF NOT EXISTS public.nrs_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  email text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  sms_ok boolean NOT NULL DEFAULT false,
  stripe_customer text, stripe_payment_method text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS nrs_customers_email ON public.nrs_customers(workspace_id, lower(email));
CREATE TABLE IF NOT EXISTS public.nrs_properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.nrs_customers(id) ON DELETE CASCADE,
  address text NOT NULL CHECK (char_length(address) BETWEEN 4 AND 200),
  city text NOT NULL, zip text NOT NULL CHECK (zip ~ '^\d{5}$'),
  size text NOT NULL CHECK (size IN ('s','m','l','xl')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.nrs_customers(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES public.nrs_properties(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.nrs_services(id),
  cadence text NOT NULL CHECK (cadence IN ('once','weekly','biweekly','monthly')),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 500 AND 500000),
  start_date date NOT NULL, time_window text NOT NULL CHECK (time_window IN ('morning','midday','afternoon')),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','active','paused','cancelled','completed')),
  collect text NOT NULL DEFAULT 'card' CHECK (collect IN ('card','manual')),
  manage_token_sha256 text NOT NULL UNIQUE CHECK (manage_token_sha256 ~ '^[a-f0-9]{64}$'),
  stripe_setup_session text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  email text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 30),
  zip text NOT NULL CHECK (zip ~ '^\d{5}$'),
  experience text NOT NULL DEFAULT '' CHECK (char_length(experience) <= 1500),
  availability text NOT NULL DEFAULT '' CHECK (char_length(availability) <= 300),
  has_insurance boolean NOT NULL DEFAULT false, has_transport boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','active','paused','rejected')),
  screen_score integer, screen_notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  insurance_path text, insurance_expires date, id_path text, background_status text NOT NULL DEFAULT 'not_started'
    CHECK (background_status IN ('not_started','pending','clear','consider')),
  agreement_accepted_at timestamptz,
  portal_token_sha256 text UNIQUE CHECK (portal_token_sha256 IS NULL OR portal_token_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS nrs_providers_email ON public.nrs_providers(workspace_id, lower(email));
CREATE TABLE IF NOT EXISTS public.nrs_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.nrs_plans(id) ON DELETE CASCADE,
  scheduled_date date NOT NULL, time_window text NOT NULL,
  price_cents integer NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','assigned','in_progress','completed','charge_pending','paid','charge_failed','collected','missed','cancelled','skipped')),
  provider_id uuid REFERENCES public.nrs_providers(id) ON DELETE SET NULL,
  checked_in_at timestamptz, checked_out_at timestamptz,
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb, qa jsonb NOT NULL DEFAULT '{}'::jsonb,
  payment_intent text, charged_cents integer, fee_cents integer, charge_error text,
  provider_pay_cents integer, payout_status text NOT NULL DEFAULT 'none' CHECK (payout_status IN ('none','owed','paid')), paid_out_at timestamptz,
  rating integer CHECK (rating BETWEEN 1 AND 5), rating_comment text, rating_token_sha256 text UNIQUE,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, scheduled_date)
);
CREATE INDEX IF NOT EXISTS nrs_visits_ws_date ON public.nrs_visits(workspace_id, scheduled_date);
CREATE TABLE IF NOT EXISTS public.nrs_visit_photos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  visit_id uuid NOT NULL REFERENCES public.nrs_visits(id) ON DELETE CASCADE,
  path text NOT NULL, area text NOT NULL DEFAULT '', phase text NOT NULL CHECK (phase IN ('before','after')),
  sha256 text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.nrs_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.nrs_workspaces(id) ON DELETE CASCADE,
  visit_id uuid REFERENCES public.nrs_visits(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('low_rating','complaint','damage','missed','charge_failed')),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolution text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);

-- ================================================================ owner buy-in (franchise) storefront
CREATE TABLE IF NOT EXISTS public.nrs_franchise_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  fdd_path text,                                    -- private storage path of the disclosure document
  attorney text NOT NULL CHECK (char_length(attorney) BETWEEN 2 AND 160),
  cleared_on date NOT NULL,
  initial_fee_cents integer NOT NULL CHECK (initial_fee_cents >= 0),
  monthly_fee_cents integer NOT NULL CHECK (monthly_fee_cents >= 0),
  royalty_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (royalty_pct BETWEEN 0 AND 50),
  wait_days integer NOT NULL DEFAULT 14 CHECK (wait_days >= 14),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  active boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS nrs_franchise_one_active ON public.nrs_franchise_offers((true)) WHERE active;
CREATE TABLE IF NOT EXISTS public.nrs_owner_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  email text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  city text NOT NULL CHECK (char_length(city) BETWEEN 2 AND 80), state text NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  enterprise_type text NOT NULL REFERENCES public.nrs_enterprise_types(id),
  capital_range text NOT NULL DEFAULT '' CHECK (char_length(capital_range) <= 60),
  background text NOT NULL DEFAULT '' CHECK (char_length(background) <= 2000),
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','disclosure_sent','disclosure_received','approved','declined','signed')),
  offer_id uuid REFERENCES public.nrs_franchise_offers(id),
  fdd_token_sha256 text UNIQUE, fdd_sent_at timestamptz, fdd_received_at timestamptz, fdd_received_name text,
  eligible_at timestamptz, stripe_session text, signed_at timestamptz, workspace_id uuid REFERENCES public.nrs_workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- tasks: operations reminders for the owner
ALTER TABLE public.nrs_tasks DROP CONSTRAINT IF EXISTS nrs_tasks_kind_check;
ALTER TABLE public.nrs_tasks ADD CONSTRAINT nrs_tasks_kind_check CHECK (kind IN ('research.discover','production.audit','production.fulfill_order',
  'intelligence.proposals','sales.personalize','sales.followup_reminder','production.deliver_reminder',
  'ops.new_booking','ops.new_applicant','ops.assign_visit','ops.credentials','ops.charge_failed','ops.issue','ops.payouts'));

-- ================================================================ helpers
CREATE OR REPLACE FUNCTION public.nrs_ops_price(p_service uuid, p_size text, p_cadence text, p_ws uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT (round(CASE p_size WHEN 's' THEN s.price_s WHEN 'm' THEN s.price_m WHEN 'l' THEN s.price_l ELSE s.price_xl END
     * (100 - CASE p_cadence WHEN 'weekly' THEN f.disc_weekly WHEN 'biweekly' THEN f.disc_biweekly WHEN 'monthly' THEN f.disc_monthly ELSE 0 END) / 100.0 / 100) * 100)::int
  FROM public.nrs_services s JOIN public.nrs_storefronts f ON f.workspace_id = s.workspace_id WHERE s.id = p_service AND s.workspace_id = p_ws;
$$;
CREATE OR REPLACE FUNCTION public.nrs_ops_task(p_ws uuid, p_kind text, p_title text, p_payload jsonb, p_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.nrs_enqueue(p_ws, NULL, 'owner', 'Operations', p_kind, left(p_title, 200), p_payload, p_key) $$;

-- ================================================================ public: menu, booking, applying
CREATE OR REPLACE FUNCTION public.nrs_ops_menu(p_slug text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('slug', f.slug, 'brand', f.brand, 'tagline', f.tagline, 'city', f.city, 'state', f.state, 'phone', f.phone, 'email', f.email,
    'zips', f.service_zips, 'discounts', jsonb_build_object('weekly', f.disc_weekly, 'biweekly', f.disc_biweekly, 'monthly', f.disc_monthly),
    'card_payments', f.card_payments, 'type', jsonb_build_object('id', t.id, 'name', t.name, 'unit', t.unit_noun, 'sizes', t.size_labels, 'provider', t.provider_noun, 'checklist', t.checklist),
    'services', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description, 'recurring_ok', s.recurring_ok,
       'prices', jsonb_build_object('s', s.price_s, 'm', s.price_m, 'l', s.price_l, 'xl', s.price_xl)) ORDER BY s.sort, s.name)
       FROM public.nrs_services s WHERE s.workspace_id = f.workspace_id AND s.active), '[]'::jsonb))
  FROM public.nrs_storefronts f JOIN public.nrs_enterprise_types t ON t.id = f.enterprise_type WHERE f.slug = p_slug AND f.active;
$$;

CREATE OR REPLACE FUNCTION public.nrs_ops_book(p_slug text, p_name text, p_email text, p_phone text, p_sms_ok boolean, p_address text, p_city text, p_zip text,
  p_size text, p_service uuid, p_cadence text, p_date date, p_window text, p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f record; s record; c uuid; pr uuid; pl uuid; tok text := public.nrs_token(); price integer; em text := lower(btrim(p_email));
BEGIN
  SELECT * INTO f FROM public.nrs_storefronts WHERE slug = p_slug AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'This business is not taking bookings.' USING ERRCODE = '55000'; END IF;
  IF (SELECT paused FROM public.nrs_workspaces WHERE id = f.workspace_id) THEN RAISE EXCEPTION 'This business is not taking bookings right now.' USING ERRCODE = '55000'; END IF;
  SELECT * INTO s FROM public.nrs_services WHERE id = p_service AND workspace_id = f.workspace_id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a service.' USING ERRCODE = '22023'; END IF;
  IF p_cadence NOT IN ('once','weekly','biweekly','monthly') OR (p_cadence <> 'once' AND NOT s.recurring_ok) THEN RAISE EXCEPTION 'That service is one-time only.' USING ERRCODE = '22023'; END IF;
  IF p_size NOT IN ('s','m','l','xl') OR p_window NOT IN ('morning','midday','afternoon') THEN RAISE EXCEPTION 'Choose a size and time window.' USING ERRCODE = '22023'; END IF;
  IF p_date < current_date + 1 OR p_date > current_date + 90 THEN RAISE EXCEPTION 'Pick a date from tomorrow up to 90 days out.' USING ERRCODE = '22023'; END IF;
  IF btrim(COALESCE(p_zip,'')) !~ '^\d{5}$' THEN RAISE EXCEPTION 'Enter a 5-digit ZIP code.' USING ERRCODE = '22023'; END IF;
  IF cardinality(f.service_zips) > 0 AND NOT (btrim(p_zip) = ANY(f.service_zips)) THEN RAISE EXCEPTION 'We do not serve that ZIP code yet.' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.nrs_plans p JOIN public.nrs_customers cu ON cu.id = p.customer_id WHERE cu.workspace_id = f.workspace_id AND lower(cu.email) = em AND p.created_at > now() - interval '24 hours') >= 3
     OR (SELECT count(*) FROM public.nrs_plans WHERE workspace_id = f.workspace_id AND created_at > now() - interval '24 hours') >= 200 THEN
    RAISE EXCEPTION 'Too many bookings today. Please call us.' USING ERRCODE = '54000'; END IF;
  price := public.nrs_ops_price(s.id, p_size, p_cadence, f.workspace_id);
  INSERT INTO public.nrs_customers(workspace_id, name, email, phone, sms_ok) VALUES (f.workspace_id, btrim(p_name), em, COALESCE(btrim(p_phone),''), COALESCE(p_sms_ok,false))
  ON CONFLICT (workspace_id, lower(email)) DO UPDATE SET name = EXCLUDED.name, phone = CASE WHEN EXCLUDED.phone <> '' THEN EXCLUDED.phone ELSE public.nrs_customers.phone END,
    sms_ok = EXCLUDED.sms_ok RETURNING id INTO c;
  INSERT INTO public.nrs_properties(workspace_id, customer_id, address, city, zip, size, notes) VALUES (f.workspace_id, c, btrim(p_address), btrim(p_city), btrim(p_zip), p_size, COALESCE(btrim(p_notes),'')) RETURNING id INTO pr;
  INSERT INTO public.nrs_plans(workspace_id, customer_id, property_id, service_id, cadence, price_cents, start_date, time_window, manage_token_sha256, collect)
  VALUES (f.workspace_id, c, pr, s.id, p_cadence, price, p_date, p_window, public.nrs_sha(tok), CASE WHEN f.card_payments THEN 'card' ELSE 'manual' END) RETURNING id INTO pl;
  PERFORM public.nrs_audit(f.workspace_id, 'system', NULL, 'ops.booking_requested', 'plan', pl::text, s.name || ' · ' || p_cadence || ' · ' || (price::numeric/100)::text || ' USD', 'customer:storefront');
  PERFORM public.nrs_ops_task(f.workspace_id, 'ops.new_booking', 'New booking: ' || btrim(p_name) || ' (' || s.name || ', ' || p_cadence || ')', jsonb_build_object('plan_id', pl), 'book:' || pl);
  RETURN jsonb_build_object('plan_id', pl, 'manage_token', tok, 'price_cents', price, 'card', f.card_payments, 'customer_id', c, 'email', em, 'brand', f.brand,
    'stripe_customer', (SELECT stripe_customer FROM public.nrs_customers WHERE id = c));
END $$;

CREATE OR REPLACE FUNCTION public.nrs_ops_bind_setup(p_plan uuid, p_session text, p_stripe_customer text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.nrs_plans SET stripe_setup_session = p_session, updated_at = now() WHERE id = p_plan;
  UPDATE public.nrs_customers SET stripe_customer = p_stripe_customer WHERE id = (SELECT customer_id FROM public.nrs_plans WHERE id = p_plan) AND stripe_customer IS NULL;
$$;

-- Visit generation: rolling 6 weeks for active plans; a plan keeps its last provider when that provider is active.
CREATE OR REPLACE FUNCTION public.nrs_ops_generate(p_ws uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p record; d date; n integer := 0; step interval; prov uuid; horizon date := current_date + 42; lastd date;
BEGIN
  FOR p IN SELECT * FROM public.nrs_plans WHERE workspace_id = p_ws AND status = 'active' LOOP
    step := CASE p.cadence WHEN 'weekly' THEN interval '7 days' WHEN 'biweekly' THEN interval '14 days' WHEN 'monthly' THEN interval '1 month' ELSE NULL END;
    prov := NULL;
    SELECT v.provider_id INTO prov FROM public.nrs_visits v JOIN public.nrs_providers r ON r.id = v.provider_id AND r.status = 'active'
      WHERE v.plan_id = p.id AND v.provider_id IS NOT NULL ORDER BY v.scheduled_date DESC LIMIT 1;
    SELECT max(scheduled_date) INTO lastd FROM public.nrs_visits WHERE plan_id = p.id;
    d := CASE WHEN lastd IS NULL THEN GREATEST(p.start_date, current_date + 1) ELSE (lastd + step)::date END;
    IF step IS NULL THEN
      IF lastd IS NULL THEN
        INSERT INTO public.nrs_visits(workspace_id, plan_id, scheduled_date, time_window, price_cents, provider_id, status)
        VALUES (p_ws, p.id, d, p.time_window, p.price_cents, prov, CASE WHEN prov IS NULL THEN 'scheduled' ELSE 'assigned' END) ON CONFLICT DO NOTHING;
        n := n + 1;
      END IF;
      CONTINUE;
    END IF;
    WHILE d <= horizon LOOP
      INSERT INTO public.nrs_visits(workspace_id, plan_id, scheduled_date, time_window, price_cents, provider_id, status)
      VALUES (p_ws, p.id, d, p.time_window, p.price_cents, prov, CASE WHEN prov IS NULL THEN 'scheduled' ELSE 'assigned' END) ON CONFLICT DO NOTHING;
      n := n + 1; d := (d + step)::date;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_ops_plan_card_saved(p_session text, p_payment_method text, p_stripe_customer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p record;
BEGIN
  SELECT * INTO p FROM public.nrs_plans WHERE stripe_setup_session = p_session FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_session'); END IF;
  UPDATE public.nrs_customers SET stripe_customer = p_stripe_customer, stripe_payment_method = p_payment_method WHERE id = p.customer_id;
  IF p.status = 'requested' THEN UPDATE public.nrs_plans SET status = 'active', collect = 'card', updated_at = now() WHERE id = p.id; END IF;
  PERFORM public.nrs_ops_generate(p.workspace_id);
  PERFORM public.nrs_audit(p.workspace_id, 'system', NULL, 'ops.plan_activated', 'plan', p.id::text, 'Card saved with Stripe', 'stripe:' || p_session);
  RETURN jsonb_build_object('ok', true, 'plan_id', p.id);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_ops_apply(p_slug text, p_name text, p_email text, p_phone text, p_zip text, p_experience text, p_availability text,
  p_has_insurance boolean, p_has_transport boolean, p_agree boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f record; v_id uuid; score integer := 0; notes jsonb := '[]'::jsonb; em text := lower(btrim(p_email));
BEGIN
  SELECT * INTO f FROM public.nrs_storefronts WHERE slug = p_slug AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'This business is not hiring.' USING ERRCODE = '55000'; END IF;
  IF NOT COALESCE(p_agree,false) THEN RAISE EXCEPTION 'Please confirm the application statement.' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.nrs_providers WHERE workspace_id = f.workspace_id AND created_at > now() - interval '24 hours') >= 100 THEN
    RAISE EXCEPTION 'Applications are paused for today.' USING ERRCODE = '54000'; END IF;
  -- Screening: transparent, rule-based, explainable. The owner makes the decision.
  IF p_has_insurance THEN score := score + 30; notes := notes || '"Has own liability insurance (+30)"'::jsonb; ELSE notes := notes || '"No insurance yet (must provide before first job)"'::jsonb; END IF;
  IF p_has_transport THEN score := score + 25; notes := notes || '"Reliable transportation (+25)"'::jsonb; END IF;
  IF char_length(btrim(COALESCE(p_experience,''))) >= 60 THEN score := score + 25; notes := notes || '"Described relevant experience (+25)"'::jsonb; END IF;
  IF cardinality(f.service_zips) = 0 OR btrim(p_zip) = ANY(f.service_zips) THEN score := score + 20; notes := notes || '"Lives in the service area (+20)"'::jsonb;
  ELSE notes := notes || '"Outside the listed service ZIP codes"'::jsonb; END IF;
  INSERT INTO public.nrs_providers(workspace_id, name, email, phone, zip, experience, availability, has_insurance, has_transport, screen_score, screen_notes, agreement_accepted_at)
  VALUES (f.workspace_id, btrim(p_name), em, btrim(p_phone), btrim(p_zip), COALESCE(btrim(p_experience),''), COALESCE(btrim(p_availability),''),
    COALESCE(p_has_insurance,false), COALESCE(p_has_transport,false), score, notes, now())
  ON CONFLICT (workspace_id, lower(email)) DO NOTHING RETURNING nrs_providers.id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;
  PERFORM public.nrs_audit(f.workspace_id, 'system', NULL, 'ops.provider_applied', 'provider', v_id::text, btrim(p_name) || ' · score ' || score, 'applicant:storefront');
  PERFORM public.nrs_ops_task(f.workspace_id, 'ops.new_applicant', 'Review applicant: ' || btrim(p_name) || ' (score ' || score || '/100)', jsonb_build_object('provider_id', v_id), 'appl:' || v_id);
  RETURN jsonb_build_object('ok', true);
END $$;

-- ================================================================ provider portal (edge function, service_role, by token)
CREATE OR REPLACE FUNCTION public.nrs_ops_provider_by_token(p_token text)
RETURNS public.nrs_providers LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT * FROM public.nrs_providers WHERE portal_token_sha256 = public.nrs_sha(COALESCE(p_token,'')) AND status IN ('active','paused');
$$;

CREATE OR REPLACE FUNCTION public.nrs_ops_portal(p_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.nrs_providers; f record;
BEGIN
  r := public.nrs_ops_provider_by_token(p_token);
  IF r.id IS NULL THEN RETURN NULL; END IF;
  SELECT s.*, t.checklist, t.unit_noun, t.provider_noun INTO f FROM public.nrs_storefronts s JOIN public.nrs_enterprise_types t ON t.id = s.enterprise_type WHERE s.workspace_id = r.workspace_id;
  RETURN jsonb_build_object('provider', jsonb_build_object('name', r.name, 'status', r.status, 'insurance_expires', r.insurance_expires, 'has_insurance_doc', r.insurance_path IS NOT NULL,
      'has_id_doc', r.id_path IS NOT NULL, 'zip', r.zip),
    'brand', f.brand, 'phone', f.phone, 'unit', f.unit_noun, 'checklist', f.checklist,
    'mine', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'date', v.scheduled_date, 'window', v.time_window, 'status', v.status, 'service', sv.name,
        'address', pr.address || ', ' || pr.city || ' ' || pr.zip, 'size', pr.size, 'notes', pr.notes, 'customer', split_part(cu.name, ' ', 1),
        'pay_cents', COALESCE(v.provider_pay_cents, round(v.price_cents * f.provider_pay_pct / 100.0)::int), 'checklist', v.checklist,
        'photos', (SELECT count(*) FROM public.nrs_visit_photos ph WHERE ph.visit_id = v.id)) ORDER BY v.scheduled_date)
      FROM public.nrs_visits v JOIN public.nrs_plans p ON p.id = v.plan_id JOIN public.nrs_services sv ON sv.id = p.service_id
      JOIN public.nrs_properties pr ON pr.id = p.property_id JOIN public.nrs_customers cu ON cu.id = p.customer_id
      WHERE v.provider_id = r.id AND (v.status IN ('assigned','in_progress') OR (v.status IN ('completed','charge_pending','paid','collected') AND v.scheduled_date > current_date - 14))), '[]'::jsonb),
    'open', CASE WHEN r.status = 'active' AND r.insurance_path IS NOT NULL THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'date', v.scheduled_date, 'window', v.time_window,
        'service', sv.name, 'zip', pr.zip, 'size', pr.size, 'pay_cents', round(v.price_cents * f.provider_pay_pct / 100.0)::int) ORDER BY v.scheduled_date)
      FROM public.nrs_visits v JOIN public.nrs_plans p ON p.id = v.plan_id JOIN public.nrs_services sv ON sv.id = p.service_id JOIN public.nrs_properties pr ON pr.id = p.property_id
      WHERE v.workspace_id = r.workspace_id AND v.status = 'scheduled' AND v.provider_id IS NULL AND v.scheduled_date BETWEEN current_date AND current_date + 14), '[]'::jsonb) ELSE '[]'::jsonb END);
END $$;

-- Provider actions: claim an open visit, release it, check in, complete (with QA).
CREATE OR REPLACE FUNCTION public.nrs_ops_provider_act(p_token text, p_visit uuid, p_action text, p_checklist jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.nrs_providers; v record; f record; area jsonb; item text; missing text[] := '{}'; before integer; after integer; v_qa jsonb; pay integer;
BEGIN
  r := public.nrs_ops_provider_by_token(p_token);
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'link_invalid'); END IF;
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) OR (SELECT paused FROM public.nrs_workspaces WHERE id = r.workspace_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'business_paused'); END IF;
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit AND workspace_id = r.workspace_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  SELECT s.*, t.checklist AS tpl INTO f FROM public.nrs_storefronts s JOIN public.nrs_enterprise_types t ON t.id = s.enterprise_type WHERE s.workspace_id = r.workspace_id;
  IF p_action = 'claim' THEN
    IF r.status <> 'active' OR r.insurance_path IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'upload_insurance_first'); END IF;
    IF v.status <> 'scheduled' OR v.provider_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_taken'); END IF;
    UPDATE public.nrs_visits SET provider_id = r.id, status = 'assigned', updated_at = now() WHERE id = v.id;
  ELSIF p_action = 'release' THEN
    IF v.provider_id IS DISTINCT FROM r.id OR v.status <> 'assigned' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_yours'); END IF;
    UPDATE public.nrs_visits SET provider_id = NULL, status = 'scheduled', updated_at = now() WHERE id = v.id;
    PERFORM public.nrs_ops_task(r.workspace_id, 'ops.assign_visit', 'Released by ' || r.name || ': visit on ' || v.scheduled_date, jsonb_build_object('visit_id', v.id), 'rel:' || v.id || ':' || now()::date);
  ELSIF p_action = 'checkin' THEN
    IF v.provider_id IS DISTINCT FROM r.id OR v.status <> 'assigned' THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_yours'); END IF;
    IF v.scheduled_date > current_date THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_today'); END IF;
    UPDATE public.nrs_visits SET status = 'in_progress', checked_in_at = now(), updated_at = now() WHERE id = v.id;
  ELSIF p_action = 'complete' THEN
    IF v.provider_id IS DISTINCT FROM r.id OR v.status <> 'in_progress' THEN RETURN jsonb_build_object('ok', false, 'reason', 'check_in_first'); END IF;
    FOR area IN SELECT * FROM jsonb_array_elements(f.tpl) LOOP
      FOR item IN SELECT * FROM jsonb_array_elements_text(area->'items') LOOP
        IF COALESCE((p_checklist->>(area->>'area' || ' / ' || item))::boolean, false) IS NOT TRUE THEN missing := missing || (area->>'area' || ' / ' || item); END IF;
      END LOOP;
    END LOOP;
    SELECT count(*) FILTER (WHERE phase = 'before'), count(*) FILTER (WHERE phase = 'after') INTO before, after FROM public.nrs_visit_photos WHERE visit_id = v.id;
    v_qa := jsonb_build_object('checked_at', now(), 'missing', to_jsonb(missing), 'before_photos', before, 'after_photos', after,
      'passed', cardinality(missing) = 0 AND before >= 1 AND after >= 1);
    IF NOT (v_qa->>'passed')::boolean THEN
      UPDATE public.nrs_visits SET checklist = COALESCE(p_checklist,'{}'), qa = v_qa, updated_at = now() WHERE id = v.id;
      RETURN jsonb_build_object('ok', false, 'reason', 'qa_failed', 'qa', v_qa);
    END IF;
    pay := round(v.price_cents * f.provider_pay_pct / 100.0)::int;
    UPDATE public.nrs_visits SET status = 'completed', checklist = p_checklist, qa = v_qa, checked_out_at = now(), provider_pay_cents = pay, payout_status = 'owed', updated_at = now() WHERE id = v.id;
    PERFORM public.nrs_audit(r.workspace_id, 'system', NULL, 'ops.visit_completed', 'visit', v.id::text, r.name || ' · QA passed (' || before || ' before / ' || after || ' after photos)', 'provider:' || r.id);
    RETURN jsonb_build_object('ok', true, 'completed', true, 'visit_id', v.id);
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_action');
  END IF;
  PERFORM public.nrs_audit(r.workspace_id, 'system', NULL, 'ops.visit_' || p_action, 'visit', v.id::text, r.name, 'provider:' || r.id);
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_ops_photo_add(p_token text, p_visit uuid, p_path text, p_area text, p_phase text, p_sha text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.nrs_providers;
BEGIN
  r := public.nrs_ops_provider_by_token(p_token);
  IF r.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.nrs_visits WHERE id = p_visit AND provider_id = r.id AND status IN ('assigned','in_progress')) THEN RETURN false; END IF;
  IF (SELECT count(*) FROM public.nrs_visit_photos WHERE visit_id = p_visit) >= 40 THEN RETURN false; END IF;
  INSERT INTO public.nrs_visit_photos(workspace_id, visit_id, path, area, phase, sha256) VALUES (r.workspace_id, p_visit, p_path, left(COALESCE(p_area,''),80), p_phase, p_sha);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.nrs_ops_provider_doc(p_token text, p_kind text, p_path text, p_expires date)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.nrs_providers;
BEGIN
  r := public.nrs_ops_provider_by_token(p_token);
  IF r.id IS NULL THEN RETURN false; END IF;
  IF p_kind = 'insurance' THEN
    IF p_expires IS NULL OR p_expires <= current_date THEN RAISE EXCEPTION 'Enter the policy expiration date.' USING ERRCODE = '22023'; END IF;
    UPDATE public.nrs_providers SET insurance_path = p_path, insurance_expires = p_expires, updated_at = now() WHERE id = r.id;
  ELSIF p_kind = 'id' THEN UPDATE public.nrs_providers SET id_path = p_path, updated_at = now() WHERE id = r.id;
  ELSE RETURN false; END IF;
  PERFORM public.nrs_audit(r.workspace_id, 'system', NULL, 'ops.provider_document', 'provider', r.id::text, p_kind || ' uploaded', 'provider:' || r.id);
  RETURN true;
END $$;

-- ================================================================ billing after QA
CREATE OR REPLACE FUNCTION public.nrs_ops_charge_context(p_visit uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('visit_id', v.id, 'status', v.status, 'price_cents', v.price_cents, 'workspace_id', v.workspace_id, 'collect', p.collect,
    'customer', c.stripe_customer, 'payment_method', c.stripe_payment_method, 'email', c.email, 'brand', f.brand, 'card_payments', f.card_payments, 'date', v.scheduled_date)
  FROM public.nrs_visits v JOIN public.nrs_plans p ON p.id = v.plan_id JOIN public.nrs_customers c ON c.id = p.customer_id JOIN public.nrs_storefronts f ON f.workspace_id = v.workspace_id
  WHERE v.id = p_visit;
$$;
CREATE OR REPLACE FUNCTION public.nrs_ops_charge_started(p_visit uuid, p_intent text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.nrs_visits SET status = 'charge_pending', payment_intent = p_intent, charge_error = NULL, updated_at = now() WHERE id = p_visit AND status IN ('completed','charge_failed');
$$;
CREATE OR REPLACE FUNCTION public.nrs_ops_visit_paid(p_visit uuid, p_intent text, p_amount integer, p_fee integer, p_live boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v record;
BEGIN
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_visit'); END IF;
  IF v.status = 'paid' THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;
  IF v.payment_intent IS DISTINCT FROM p_intent OR p_amount <> v.price_cents THEN RETURN jsonb_build_object('ok', false, 'reason', 'mismatch'); END IF;
  UPDATE public.nrs_visits SET status = 'paid', charged_cents = p_amount, fee_cents = p_fee, updated_at = now() WHERE id = v.id;
  INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
  VALUES (v.workspace_id, 'revenue', p_amount, current_date, 'Visit ' || v.scheduled_date || ' · Stripe ' || p_intent || CASE WHEN p_live THEN '' ELSE ' (TEST MODE)' END, 'verified', 'stripe');
  IF COALESCE(p_fee,0) > 0 THEN INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
    VALUES (v.workspace_id, 'expense', p_fee, current_date, 'Stripe fee ' || p_intent, 'verified', 'stripe'); END IF;
  PERFORM public.nrs_audit(v.workspace_id, 'system', NULL, 'ops.visit_paid', 'visit', v.id::text, (p_amount::numeric/100)::text || ' USD', 'stripe:' || p_intent);
  RETURN jsonb_build_object('ok', true);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_charge_failed(p_visit uuid, p_intent text, p_message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v record;
BEGIN
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit FOR UPDATE;
  IF NOT FOUND OR v.status = 'paid' THEN RETURN; END IF;
  UPDATE public.nrs_visits SET status = 'charge_failed', charge_error = left(p_message,300), updated_at = now() WHERE id = v.id;
  INSERT INTO public.nrs_issues(workspace_id, visit_id, kind, description) VALUES (v.workspace_id, v.id, 'charge_failed', left(COALESCE(p_message,''),500));
  PERFORM public.nrs_ops_task(v.workspace_id, 'ops.charge_failed', 'Card declined for visit on ' || v.scheduled_date, jsonb_build_object('visit_id', v.id), 'cf:' || v.id || ':' || COALESCE(p_intent,''));
END $$;

-- ================================================================ customer self-service (by manage token)
CREATE OR REPLACE FUNCTION public.nrs_ops_manage(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('plan', jsonb_build_object('id', p.id, 'status', p.status, 'cadence', p.cadence, 'price_cents', p.price_cents, 'service', s.name,
      'window', p.time_window, 'address', pr.address || ', ' || pr.city, 'collect', p.collect, 'start_date', p.start_date),
    'customer', c.name, 'brand', f.brand, 'phone', f.phone, 'email', f.email, 'slug', f.slug,
    'visits', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'date', v.scheduled_date, 'status', v.status, 'price_cents', v.price_cents, 'rating', v.rating,
       'can_rate', v.status IN ('completed','charge_pending','paid','collected') AND v.rating IS NULL,
       'can_skip', v.status IN ('scheduled','assigned') AND v.scheduled_date > current_date + 1) ORDER BY v.scheduled_date DESC)
       FROM (SELECT * FROM public.nrs_visits WHERE plan_id = p.id ORDER BY scheduled_date DESC LIMIT 20) v), '[]'::jsonb))
  FROM public.nrs_plans p JOIN public.nrs_services s ON s.id = p.service_id JOIN public.nrs_properties pr ON pr.id = p.property_id
  JOIN public.nrs_customers c ON c.id = p.customer_id JOIN public.nrs_storefronts f ON f.workspace_id = p.workspace_id
  WHERE p.manage_token_sha256 = public.nrs_sha(COALESCE(p_token,''));
$$;
CREATE OR REPLACE FUNCTION public.nrs_ops_manage_act(p_token text, p_action text, p_visit uuid, p_rating integer, p_comment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p record; v record;
BEGIN
  SELECT * INTO p FROM public.nrs_plans WHERE manage_token_sha256 = public.nrs_sha(COALESCE(p_token,'')) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'link_invalid'); END IF;
  IF p_action = 'cancel' THEN
    UPDATE public.nrs_plans SET status = 'cancelled', updated_at = now() WHERE id = p.id AND status IN ('requested','active','paused');
    UPDATE public.nrs_visits SET status = 'cancelled', updated_at = now() WHERE plan_id = p.id AND status IN ('scheduled','assigned') AND scheduled_date > current_date;
  ELSIF p_action = 'pause' THEN UPDATE public.nrs_plans SET status = 'paused', updated_at = now() WHERE id = p.id AND status = 'active';
    UPDATE public.nrs_visits SET status = 'cancelled', updated_at = now() WHERE plan_id = p.id AND status IN ('scheduled','assigned') AND scheduled_date > current_date + 1;
  ELSIF p_action = 'resume' THEN UPDATE public.nrs_plans SET status = 'active', updated_at = now() WHERE id = p.id AND status = 'paused'; PERFORM public.nrs_ops_generate(p.workspace_id);
  ELSIF p_action = 'skip' THEN
    UPDATE public.nrs_visits SET status = 'skipped', updated_at = now() WHERE id = p_visit AND plan_id = p.id AND status IN ('scheduled','assigned') AND scheduled_date > current_date + 1;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'too_late_to_skip'); END IF;
  ELSIF p_action = 'rate' THEN
    IF p_rating NOT BETWEEN 1 AND 5 THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_rating'); END IF;
    UPDATE public.nrs_visits SET rating = p_rating, rating_comment = left(COALESCE(p_comment,''),1000), updated_at = now()
     WHERE id = p_visit AND plan_id = p.id AND status IN ('completed','charge_pending','paid','collected') AND rating IS NULL RETURNING * INTO v;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'cannot_rate'); END IF;
    IF p_rating <= 3 THEN
      INSERT INTO public.nrs_issues(workspace_id, visit_id, kind, description) VALUES (p.workspace_id, v.id, 'low_rating', p_rating || '/5: ' || left(COALESCE(p_comment,''),900));
      PERFORM public.nrs_ops_task(p.workspace_id, 'ops.issue', 'Low rating (' || p_rating || '/5) for visit on ' || v.scheduled_date, jsonb_build_object('visit_id', v.id), 'rate:' || v.id);
    END IF;
  ELSE RETURN jsonb_build_object('ok', false, 'reason', 'bad_action'); END IF;
  PERFORM public.nrs_audit(p.workspace_id, 'system', NULL, 'ops.customer_' || p_action, 'plan', p.id::text, COALESCE(p_visit::text,''), 'customer:manage_link');
  RETURN jsonb_build_object('ok', true);
END $$;

-- ================================================================ owner controls (signed-in owner/admin of the company)
CREATE OR REPLACE FUNCTION public.nrs_ops_create_storefront(p_workspace uuid, p_slug text, p_type text, p_brand text, p_city text, p_state text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace);
BEGIN
  INSERT INTO public.nrs_storefronts(slug, workspace_id, enterprise_type, brand, city, state)
  VALUES (lower(btrim(p_slug)), p_workspace, p_type, btrim(p_brand), btrim(p_city), upper(btrim(p_state)));
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'ops.storefront_created', 'storefront', lower(btrim(p_slug)), p_type, 'user:' || v_uid);
  RETURN lower(btrim(p_slug));
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_save_storefront(p_workspace uuid, p_brand text, p_tagline text, p_phone text, p_email text, p_zips text[],
  p_dw integer, p_db integer, p_dm integer, p_pay_pct integer, p_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); z text;
BEGIN
  FOREACH z IN ARRAY COALESCE(p_zips,'{}') LOOP IF z !~ '^\d{5}$' THEN RAISE EXCEPTION 'ZIP codes must be 5 digits: %', z USING ERRCODE = '22023'; END IF; END LOOP;
  UPDATE public.nrs_storefronts SET brand = btrim(p_brand), tagline = btrim(COALESCE(p_tagline,'')), phone = btrim(COALESCE(p_phone,'')), email = btrim(COALESCE(p_email,'')),
    service_zips = COALESCE(p_zips,'{}'), disc_weekly = p_dw, disc_biweekly = p_db, disc_monthly = p_dm, provider_pay_pct = p_pay_pct, active = p_active, updated_at = now()
   WHERE workspace_id = p_workspace;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'ops.storefront_saved', 'storefront', p_workspace::text, '', 'user:' || v_uid,
    jsonb_build_object('pay_pct', p_pay_pct, 'discounts', jsonb_build_array(p_dw, p_db, p_dm), 'active', p_active));
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_save_service(p_workspace uuid, p_id uuid, p_name text, p_description text, p_s integer, p_m integer, p_l integer, p_xl integer,
  p_recurring boolean, p_active boolean, p_sort integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := public.nrs_require_manager(p_workspace); v_id uuid;
BEGIN
  IF p_id IS NULL THEN
    INSERT INTO public.nrs_services(workspace_id, name, description, price_s, price_m, price_l, price_xl, recurring_ok, active, sort)
    VALUES (p_workspace, btrim(p_name), btrim(COALESCE(p_description,'')), p_s, p_m, p_l, p_xl, COALESCE(p_recurring,true), COALESCE(p_active,true), COALESCE(p_sort,0)) RETURNING id INTO v_id;
  ELSE
    UPDATE public.nrs_services SET name = btrim(p_name), description = btrim(COALESCE(p_description,'')), price_s = p_s, price_m = p_m, price_l = p_l, price_xl = p_xl,
      recurring_ok = COALESCE(p_recurring,true), active = COALESCE(p_active,true), sort = COALESCE(p_sort,0) WHERE id = p_id AND workspace_id = p_workspace RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  END IF;
  PERFORM public.nrs_audit(p_workspace, 'user', v_uid, 'ops.service_saved', 'service', v_id::text, btrim(p_name), 'user:' || v_uid, jsonb_build_object('prices', jsonb_build_array(p_s,p_m,p_l,p_xl)));
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_plan_status(p_plan uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p record; v_uid uuid;
BEGIN
  SELECT * INTO p FROM public.nrs_plans WHERE id = p_plan; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(p.workspace_id);
  IF p_status NOT IN ('active','paused','cancelled') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_plans SET status = p_status, updated_at = now() WHERE id = p.id;
  IF p_status = 'active' THEN PERFORM public.nrs_ops_generate(p.workspace_id);
  ELSE UPDATE public.nrs_visits SET status = 'cancelled', updated_at = now() WHERE plan_id = p.id AND status IN ('scheduled','assigned') AND scheduled_date > current_date; END IF;
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE assignee = 'owner' AND status = 'open' AND kind = 'ops.new_booking' AND payload->>'plan_id' = p.id::text;
  PERFORM public.nrs_audit(p.workspace_id, 'user', v_uid, 'ops.plan_' || p_status, 'plan', p.id::text, '', 'user:' || v_uid);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_assign(p_visit uuid, p_provider uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v record; v_uid uuid;
BEGIN
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v.workspace_id);
  IF v.status NOT IN ('scheduled','assigned') THEN RAISE EXCEPTION 'visit is %', v.status USING ERRCODE = '55000'; END IF;
  IF p_provider IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.nrs_providers WHERE id = p_provider AND workspace_id = v.workspace_id AND status = 'active') THEN
    RAISE EXCEPTION 'provider is not active' USING ERRCODE = '55000'; END IF;
  UPDATE public.nrs_visits SET provider_id = p_provider, status = CASE WHEN p_provider IS NULL THEN 'scheduled' ELSE 'assigned' END, updated_at = now() WHERE id = v.id;
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE assignee = 'owner' AND status = 'open' AND kind = 'ops.assign_visit' AND payload->>'visit_id' = v.id::text;
  PERFORM public.nrs_audit(v.workspace_id, 'user', v_uid, 'ops.visit_assigned', 'visit', v.id::text, COALESCE(p_provider::text,'unassigned'), 'user:' || v_uid);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_visit_set(p_visit uuid, p_status text, p_date date, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v record; v_uid uuid;
BEGIN
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v.workspace_id);
  IF p_status = 'reschedule' THEN
    IF v.status NOT IN ('scheduled','assigned') OR p_date IS NULL OR p_date < current_date THEN RAISE EXCEPTION 'cannot reschedule' USING ERRCODE = '55000'; END IF;
    UPDATE public.nrs_visits SET scheduled_date = p_date, note = left(COALESCE(p_note,''),300), updated_at = now() WHERE id = v.id;
  ELSIF p_status IN ('cancelled','missed') THEN
    IF v.status NOT IN ('scheduled','assigned','in_progress') THEN RAISE EXCEPTION 'visit is %', v.status USING ERRCODE = '55000'; END IF;
    UPDATE public.nrs_visits SET status = p_status, note = left(COALESCE(p_note,''),300), updated_at = now() WHERE id = v.id;
    IF p_status = 'missed' THEN INSERT INTO public.nrs_issues(workspace_id, visit_id, kind, description) VALUES (v.workspace_id, v.id, 'missed', COALESCE(p_note,'')); END IF;
  ELSE RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  PERFORM public.nrs_audit(v.workspace_id, 'user', v_uid, 'ops.visit_' || p_status, 'visit', v.id::text, COALESCE(p_note,''), 'user:' || v_uid);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_provider_decide(p_provider uuid, p_status text, p_background text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_uid uuid; tok text := NULL;
BEGIN
  SELECT * INTO r FROM public.nrs_providers WHERE id = p_provider FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(r.workspace_id);
  IF p_status NOT IN ('active','paused','rejected') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  IF p_background IS NOT NULL AND p_background NOT IN ('not_started','pending','clear','consider') THEN RAISE EXCEPTION 'bad background status' USING ERRCODE = '22023'; END IF;
  IF p_status = 'active' AND r.portal_token_sha256 IS NULL THEN tok := public.nrs_token(); END IF;
  UPDATE public.nrs_providers SET status = p_status, background_status = COALESCE(p_background, background_status),
    portal_token_sha256 = CASE WHEN tok IS NOT NULL THEN public.nrs_sha(tok) ELSE portal_token_sha256 END, updated_at = now() WHERE id = r.id;
  IF p_status IN ('paused','rejected') THEN
    UPDATE public.nrs_visits SET provider_id = NULL, status = 'scheduled', updated_at = now() WHERE provider_id = r.id AND status = 'assigned' AND scheduled_date >= current_date;
  END IF;
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE assignee = 'owner' AND status = 'open' AND kind = 'ops.new_applicant' AND payload->>'provider_id' = r.id::text;
  PERFORM public.nrs_audit(r.workspace_id, 'user', v_uid, 'ops.provider_' || p_status, 'provider', r.id::text, r.name, 'user:' || v_uid);
  RETURN tok;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_provider_link(p_provider uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; tok text := public.nrs_token();
BEGIN
  SELECT * INTO r FROM public.nrs_providers WHERE id = p_provider; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  PERFORM public.nrs_require_manager(r.workspace_id);
  IF r.status NOT IN ('active','paused') THEN RAISE EXCEPTION 'approve the provider first' USING ERRCODE = '55000'; END IF;
  UPDATE public.nrs_providers SET portal_token_sha256 = public.nrs_sha(tok), updated_at = now() WHERE id = r.id;
  RETURN tok;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_manage_link(p_plan uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p record; tok text := public.nrs_token();
BEGIN
  SELECT * INTO p FROM public.nrs_plans WHERE id = p_plan; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  PERFORM public.nrs_require_manager(p.workspace_id);
  UPDATE public.nrs_plans SET manage_token_sha256 = public.nrs_sha(tok), updated_at = now() WHERE id = p.id;
  RETURN tok;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_mark_collected(p_visit uuid, p_amount integer, p_method text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v record; v_uid uuid;
BEGIN
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v.workspace_id);
  IF v.status NOT IN ('completed','charge_failed') THEN RAISE EXCEPTION 'visit is %', v.status USING ERRCODE = '55000'; END IF;
  IF p_amount NOT BETWEEN 1 AND 500000 THEN RAISE EXCEPTION 'bad amount' USING ERRCODE = '22023'; END IF;
  UPDATE public.nrs_visits SET status = 'collected', charged_cents = p_amount, updated_at = now() WHERE id = v.id;
  INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
  VALUES (v.workspace_id, 'revenue', p_amount, current_date, 'Visit ' || v.scheduled_date || ' collected by ' || left(COALESCE(p_method,'other'),40), 'reported', 'manual');
  PERFORM public.nrs_audit(v.workspace_id, 'user', v_uid, 'ops.visit_collected', 'visit', v.id::text, (p_amount::numeric/100)::text || ' USD reported', 'user:' || v_uid);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_payout(p_visit uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v record; v_uid uuid; r record;
BEGIN
  SELECT * INTO v FROM public.nrs_visits WHERE id = p_visit FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(v.workspace_id);
  IF v.payout_status <> 'owed' THEN RAISE EXCEPTION 'nothing owed' USING ERRCODE = '55000'; END IF;
  SELECT * INTO r FROM public.nrs_providers WHERE id = v.provider_id;
  UPDATE public.nrs_visits SET payout_status = 'paid', paid_out_at = now(), updated_at = now() WHERE id = v.id;
  INSERT INTO public.nrs_financial_entries(workspace_id, kind, amount_cents, occurred_on, memo, verification, source)
  VALUES (v.workspace_id, 'expense', v.provider_pay_cents, current_date, 'Provider pay: ' || COALESCE(r.name,'provider') || ' for visit ' || v.scheduled_date, 'reported', 'manual');
  PERFORM public.nrs_audit(v.workspace_id, 'user', v_uid, 'ops.payout_recorded', 'visit', v.id::text, (v.provider_pay_cents::numeric/100)::text || ' USD to ' || COALESCE(r.name,''), 'user:' || v_uid);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_ops_resolve_issue(p_issue uuid, p_resolution text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i record; v_uid uuid;
BEGIN
  SELECT * INTO i FROM public.nrs_issues WHERE id = p_issue; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  v_uid := public.nrs_require_manager(i.workspace_id);
  UPDATE public.nrs_issues SET status = 'resolved', resolution = left(COALESCE(p_resolution,''),1000), resolved_at = now() WHERE id = i.id;
  UPDATE public.nrs_tasks SET status = 'done', finished_at = now() WHERE assignee = 'owner' AND status = 'open' AND kind IN ('ops.issue','ops.charge_failed') AND payload->>'visit_id' = i.visit_id::text;
  PERFORM public.nrs_audit(i.workspace_id, 'user', v_uid, 'ops.issue_resolved', 'issue', i.id::text, left(COALESCE(p_resolution,''),200), 'user:' || v_uid);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_admin_set_card_payments(p_workspace uuid, p_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- Card payments settle to NiteRun's Stripe account, so only platform-run companies may use them until Stripe Connect exists.
  IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  UPDATE public.nrs_storefronts SET card_payments = p_on, updated_at = now() WHERE workspace_id = p_workspace;
  PERFORM public.nrs_audit(p_workspace, 'admin', auth.uid(), 'ops.card_payments_' || CASE WHEN p_on THEN 'on' ELSE 'off' END, 'storefront', p_workspace::text, '', 'admin:' || auth.uid());
END $$;

-- ================================================================ the 24/7 operations loop (runs inside the executive tick)
CREATE OR REPLACE FUNCTION public.nrs_ops_tick()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f record; v record; r record; gen integer := 0; missed integer := 0; wk text := to_char(now(), 'IYYY-IW');
BEGIN
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RETURN jsonb_build_object('stopped', true); END IF;
  FOR f IN SELECT s.* FROM public.nrs_storefronts s JOIN public.nrs_workspaces w ON w.id = s.workspace_id WHERE NOT w.paused LOOP
    gen := gen + public.nrs_ops_generate(f.workspace_id);
    -- Visits nobody has claimed within 3 days: the owner assigns them.
    FOR v IN SELECT * FROM public.nrs_visits WHERE workspace_id = f.workspace_id AND status = 'scheduled' AND provider_id IS NULL AND scheduled_date <= current_date + 3 LOOP
      PERFORM public.nrs_ops_task(f.workspace_id, 'ops.assign_visit', 'Assign a provider: visit on ' || v.scheduled_date || ' (' || v.time_window || ')', jsonb_build_object('visit_id', v.id), 'assign:' || v.id);
    END LOOP;
    -- Past visits never started become missed, with an issue to resolve.
    FOR v IN UPDATE public.nrs_visits SET status = 'missed', updated_at = now() WHERE workspace_id = f.workspace_id AND status IN ('scheduled','assigned') AND scheduled_date < current_date RETURNING * LOOP
      INSERT INTO public.nrs_issues(workspace_id, visit_id, kind, description) VALUES (f.workspace_id, v.id, 'missed', 'No check-in recorded for ' || v.scheduled_date);
      PERFORM public.nrs_ops_task(f.workspace_id, 'ops.issue', 'Missed visit on ' || v.scheduled_date || ': contact the customer', jsonb_build_object('visit_id', v.id), 'missed:' || v.id);
      missed := missed + 1;
    END LOOP;
    -- Insurance expiring within 30 days (or missing) for active providers.
    FOR r IN SELECT * FROM public.nrs_providers WHERE workspace_id = f.workspace_id AND status = 'active' AND (insurance_expires IS NULL OR insurance_expires <= current_date + 30) LOOP
      PERFORM public.nrs_ops_task(f.workspace_id, 'ops.credentials', CASE WHEN r.insurance_expires IS NULL THEN 'Insurance missing: ' ELSE 'Insurance expires ' || r.insurance_expires || ': ' END || r.name,
        jsonb_build_object('provider_id', r.id), 'cred:' || r.id || ':' || COALESCE(r.insurance_expires::text,'none'));
    END LOOP;
    -- Weekly payout reminder.
    IF EXISTS (SELECT 1 FROM public.nrs_visits WHERE workspace_id = f.workspace_id AND payout_status = 'owed') THEN
      PERFORM public.nrs_ops_task(f.workspace_id, 'ops.payouts', 'Pay providers for completed visits (week ' || wk || ')', '{}'::jsonb, 'payout:' || wk);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('generated', gen, 'missed', missed);
END $$;

CREATE OR REPLACE FUNCTION public.nrs_executive_tick()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w record; planned integer := 0; sent integer; ops jsonb;
BEGIN
  IF NOT (SELECT global_execution_enabled FROM public.nrs_controls WHERE id = 1) THEN RETURN jsonb_build_object('stopped', true); END IF;
  ops := public.nrs_ops_tick();
  FOR w IN SELECT DISTINCT workspace_id FROM public.nrs_executive_grants WHERE status = 'active' LOOP
    planned := planned + public.nrs_executive_plan(w.workspace_id);
  END LOOP;
  sent := public.nrs_executive_dispatch(NULL, 8);
  RETURN jsonb_build_object('planned', planned, 'dispatched', sent, 'operations', ops);
END $$;

-- ================================================================ owner buy-in storefront (franchise)
CREATE OR REPLACE FUNCTION public.nrs_admin_set_offer(p_version text, p_attorney text, p_cleared_on date, p_initial integer, p_monthly integer, p_royalty numeric,
  p_wait_days integer, p_summary text, p_active boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  IF p_active THEN UPDATE public.nrs_franchise_offers SET active = false WHERE active; END IF;
  INSERT INTO public.nrs_franchise_offers(version, attorney, cleared_on, initial_fee_cents, monthly_fee_cents, royalty_pct, wait_days, summary, active, created_by)
  VALUES (btrim(p_version), btrim(p_attorney), p_cleared_on, p_initial, p_monthly, COALESCE(p_royalty,0), GREATEST(COALESCE(p_wait_days,14),14), COALESCE(p_summary,''), COALESCE(p_active,false), auth.uid())
  RETURNING id INTO v_id;
  PERFORM public.nrs_audit(NULL, 'admin', auth.uid(), 'franchise.offer_saved', 'franchise_offer', v_id::text, btrim(p_version) || ' cleared by ' || btrim(p_attorney), 'admin:' || auth.uid());
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_franchise_set_fdd(p_offer uuid, p_path text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.nrs_franchise_offers SET fdd_path = p_path WHERE id = p_offer;
$$;
CREATE OR REPLACE FUNCTION public.nrs_own_offer()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('open', true, 'version', version, 'initial_fee_cents', initial_fee_cents, 'monthly_fee_cents', monthly_fee_cents, 'royalty_pct', royalty_pct,
    'wait_days', wait_days, 'summary', summary,
    'types', (SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY sort) FROM public.nrs_enterprise_types))
  FROM public.nrs_franchise_offers WHERE active AND fdd_path IS NOT NULL;
$$;
CREATE OR REPLACE FUNCTION public.nrs_own_apply(p_name text, p_email text, p_phone text, p_city text, p_state text, p_type text, p_capital text, p_background text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM public.nrs_owner_applications WHERE created_at > now() - interval '24 hours') >= 100
     OR (SELECT count(*) FROM public.nrs_owner_applications WHERE lower(email) = lower(btrim(p_email)) AND created_at > now() - interval '24 hours') >= 2 THEN
    RAISE EXCEPTION 'Too many applications today.' USING ERRCODE = '54000'; END IF;
  INSERT INTO public.nrs_owner_applications(name, email, phone, city, state, enterprise_type, capital_range, background)
  VALUES (btrim(p_name), lower(btrim(p_email)), COALESCE(btrim(p_phone),''), btrim(p_city), upper(btrim(p_state)), p_type, COALESCE(btrim(p_capital),''), COALESCE(btrim(p_background),''));
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_admin_owner_app(p_app uuid, p_action text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a record; o record; tok text := NULL;
BEGIN
  IF NOT public.nrs_is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.nrs_owner_applications WHERE id = p_app FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = '42501'; END IF;
  IF p_action = 'send_disclosure' THEN
    SELECT * INTO o FROM public.nrs_franchise_offers WHERE active AND fdd_path IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Upload the attorney-cleared disclosure document and activate the offer first.' USING ERRCODE = '55000'; END IF;
    tok := public.nrs_token();
    UPDATE public.nrs_owner_applications SET status = 'disclosure_sent', offer_id = o.id, fdd_token_sha256 = public.nrs_sha(tok), fdd_sent_at = now(),
      fdd_received_at = NULL, eligible_at = NULL WHERE id = a.id;
  ELSIF p_action = 'approve' THEN
    IF a.status <> 'disclosure_received' THEN RAISE EXCEPTION 'The applicant must confirm receipt of the disclosure document first.' USING ERRCODE = '55000'; END IF;
    UPDATE public.nrs_owner_applications SET status = 'approved' WHERE id = a.id;
  ELSIF p_action = 'decline' THEN UPDATE public.nrs_owner_applications SET status = 'declined' WHERE id = a.id;
  ELSE RAISE EXCEPTION 'bad action' USING ERRCODE = '22023'; END IF;
  PERFORM public.nrs_audit(NULL, 'admin', auth.uid(), 'franchise.' || p_action, 'owner_application', a.id::text, a.name, 'admin:' || auth.uid());
  RETURN tok;
END $$;
CREATE OR REPLACE FUNCTION public.nrs_own_disclosure(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'status', a.status, 'sent_at', a.fdd_sent_at, 'received_at', a.fdd_received_at,
    'eligible_at', a.eligible_at, 'version', o.version, 'fdd_path', o.fdd_path, 'initial_fee_cents', o.initial_fee_cents, 'monthly_fee_cents', o.monthly_fee_cents,
    'royalty_pct', o.royalty_pct, 'wait_days', o.wait_days, 'offer_active', o.active, 'can_pay', a.status = 'approved' AND now() >= a.eligible_at AND o.active)
  FROM public.nrs_owner_applications a JOIN public.nrs_franchise_offers o ON o.id = a.offer_id
  WHERE a.fdd_token_sha256 = public.nrs_sha(COALESCE(p_token,''));
$$;
CREATE OR REPLACE FUNCTION public.nrs_own_ack(p_token text, p_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a record; o record;
BEGIN
  SELECT * INTO a FROM public.nrs_owner_applications WHERE fdd_token_sha256 = public.nrs_sha(COALESCE(p_token,'')) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'link_invalid'); END IF;
  IF a.fdd_received_at IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'already', true); END IF;
  IF char_length(btrim(COALESCE(p_name,''))) < 2 THEN RETURN jsonb_build_object('ok', false, 'reason', 'name_required'); END IF;
  SELECT * INTO o FROM public.nrs_franchise_offers WHERE id = a.offer_id;
  UPDATE public.nrs_owner_applications SET status = 'disclosure_received', fdd_received_at = now(), fdd_received_name = btrim(p_name),
    eligible_at = now() + make_interval(days => o.wait_days) WHERE id = a.id;
  PERFORM public.nrs_audit(NULL, 'system', NULL, 'franchise.disclosure_received', 'owner_application', a.id::text, 'Receipt signed by ' || btrim(p_name), 'applicant:disclosure_link');
  RETURN jsonb_build_object('ok', true);
END $$;
CREATE OR REPLACE FUNCTION public.nrs_own_bind_checkout(p_app uuid, p_session text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.nrs_owner_applications SET stripe_session = p_session WHERE id = p_app AND status = 'approved' AND now() >= eligible_at;
$$;
CREATE OR REPLACE FUNCTION public.nrs_own_paid(p_app uuid, p_session text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.nrs_owner_applications WHERE id = p_app FOR UPDATE;
  IF NOT FOUND OR a.stripe_session IS DISTINCT FROM p_session THEN RETURN jsonb_build_object('ok', false, 'reason', 'mismatch'); END IF;
  IF a.status = 'signed' THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;
  IF a.status <> 'approved' OR now() < a.eligible_at THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_eligible'); END IF;
  UPDATE public.nrs_owner_applications SET status = 'signed', signed_at = now() WHERE id = a.id;
  PERFORM public.nrs_audit(NULL, 'system', NULL, 'franchise.paid', 'owner_application', a.id::text, a.name || ' paid via Stripe', 'stripe:' || p_session);
  RETURN jsonb_build_object('ok', true);
END $$;

-- ================================================================ access
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['nrs_enterprise_types','nrs_storefronts','nrs_services','nrs_customers','nrs_properties','nrs_plans','nrs_providers','nrs_visits',
    'nrs_visit_photos','nrs_issues','nrs_franchise_offers','nrs_owner_applications'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['nrs_storefronts','nrs_services','nrs_customers','nrs_properties','nrs_visit_photos','nrs_issues'] LOOP
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id))', t || '_read', t);
  END LOOP;
END $$;
GRANT SELECT ON public.nrs_enterprise_types TO anon, authenticated;
CREATE POLICY nrs_enterprise_types_read ON public.nrs_enterprise_types FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT (id, workspace_id, customer_id, property_id, service_id, cadence, price_cents, start_date, time_window, status, collect, created_at, updated_at) ON public.nrs_plans TO authenticated;
CREATE POLICY nrs_plans_read ON public.nrs_plans FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
GRANT SELECT (id, workspace_id, name, email, phone, zip, experience, availability, has_insurance, has_transport, status, screen_score, screen_notes,
  insurance_path, insurance_expires, id_path, background_status, agreement_accepted_at, created_at, updated_at) ON public.nrs_providers TO authenticated;
CREATE POLICY nrs_providers_read ON public.nrs_providers FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
GRANT SELECT (id, workspace_id, plan_id, scheduled_date, time_window, price_cents, status, provider_id, checked_in_at, checked_out_at, checklist, qa, payment_intent,
  charged_cents, fee_cents, charge_error, provider_pay_cents, payout_status, paid_out_at, rating, rating_comment, note, created_at, updated_at) ON public.nrs_visits TO authenticated;
CREATE POLICY nrs_visits_read ON public.nrs_visits FOR SELECT TO authenticated USING (public.nrs_can_read(workspace_id));
GRANT SELECT (id, version, attorney, cleared_on, initial_fee_cents, monthly_fee_cents, royalty_pct, wait_days, summary, active, fdd_path, created_at) ON public.nrs_franchise_offers TO authenticated;
CREATE POLICY nrs_franchise_offers_admin ON public.nrs_franchise_offers FOR SELECT TO authenticated USING (public.nrs_is_admin());
GRANT SELECT (id, name, email, phone, city, state, enterprise_type, capital_range, background, status, offer_id, fdd_sent_at, fdd_received_at, fdd_received_name,
  eligible_at, signed_at, created_at) ON public.nrs_owner_applications TO authenticated;
CREATE POLICY nrs_owner_apps_admin ON public.nrs_owner_applications FOR SELECT TO authenticated USING (public.nrs_is_admin());

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['nrs_ops_price(uuid,text,text,uuid)','nrs_ops_task(uuid,text,text,jsonb,text)','nrs_ops_menu(text)',
   'nrs_ops_book(text,text,text,text,boolean,text,text,text,text,uuid,text,date,text,text)','nrs_ops_bind_setup(uuid,text,text)','nrs_ops_generate(uuid)',
   'nrs_ops_plan_card_saved(text,text,text)','nrs_ops_apply(text,text,text,text,text,text,text,boolean,boolean,boolean)','nrs_ops_provider_by_token(text)','nrs_ops_portal(text)',
   'nrs_ops_provider_act(text,uuid,text,jsonb)','nrs_ops_photo_add(text,uuid,text,text,text,text)','nrs_ops_provider_doc(text,text,text,date)','nrs_ops_charge_context(uuid)',
   'nrs_ops_charge_started(uuid,text)','nrs_ops_visit_paid(uuid,text,integer,integer,boolean)','nrs_ops_charge_failed(uuid,text,text)','nrs_ops_manage(text)',
   'nrs_ops_manage_act(text,text,uuid,integer,text)','nrs_ops_create_storefront(uuid,text,text,text,text,text)',
   'nrs_ops_save_storefront(uuid,text,text,text,text,text[],integer,integer,integer,integer,boolean)',
   'nrs_ops_save_service(uuid,uuid,text,text,integer,integer,integer,integer,boolean,boolean,integer)','nrs_ops_plan_status(uuid,text)','nrs_ops_assign(uuid,uuid)',
   'nrs_ops_visit_set(uuid,text,date,text)','nrs_ops_provider_decide(uuid,text,text)','nrs_ops_provider_link(uuid)','nrs_ops_manage_link(uuid)',
   'nrs_ops_mark_collected(uuid,integer,text)','nrs_ops_payout(uuid)','nrs_ops_resolve_issue(uuid,text)','nrs_admin_set_card_payments(uuid,boolean)','nrs_ops_tick()',
   'nrs_admin_set_offer(text,text,date,integer,integer,numeric,integer,text,boolean)','nrs_franchise_set_fdd(uuid,text)','nrs_own_offer()',
   'nrs_own_apply(text,text,text,text,text,text,text,text)','nrs_admin_owner_app(uuid,text)','nrs_own_disclosure(text)','nrs_own_ack(text,text)',
   'nrs_own_bind_checkout(uuid,text)','nrs_own_paid(uuid,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.nrs_ops_create_storefront(uuid,text,text,text,text,text), public.nrs_ops_save_storefront(uuid,text,text,text,text,text[],integer,integer,integer,integer,boolean),
  public.nrs_ops_save_service(uuid,uuid,text,text,integer,integer,integer,integer,boolean,boolean,integer), public.nrs_ops_plan_status(uuid,text), public.nrs_ops_assign(uuid,uuid),
  public.nrs_ops_visit_set(uuid,text,date,text), public.nrs_ops_provider_decide(uuid,text,text), public.nrs_ops_provider_link(uuid), public.nrs_ops_manage_link(uuid),
  public.nrs_ops_mark_collected(uuid,integer,text), public.nrs_ops_payout(uuid), public.nrs_ops_resolve_issue(uuid,text), public.nrs_admin_set_card_payments(uuid,boolean),
  public.nrs_admin_set_offer(text,text,date,integer,integer,numeric,integer,text,boolean), public.nrs_admin_owner_app(uuid,text), public.nrs_ops_menu(text), public.nrs_own_offer() TO authenticated;
GRANT EXECUTE ON FUNCTION public.nrs_ops_menu(text), public.nrs_own_offer() TO anon;

-- Private storage for visit photos, provider documents and the disclosure document. Only the service role reads or writes;
-- owners get short-lived signed links through the operations function after a workspace check.
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('nrs-ops', 'nrs-ops', false, 10485760, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO NOTHING;
