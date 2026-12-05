// NiteRun Services operations function: storefront bookings, contractor hiring, provider job portal with photo uploads,
// charge-after-QA billing, customer self-service, owner tools, and the owner buy-in (franchise) flow.
// Public actions authenticate by unguessable link tokens (only SHA-256 fingerprints are stored). Owner actions require a
// signed-in user and are re-checked by row-level security. Card collection runs in Stripe test mode unless the owner sets
// NRS_STRIPE_ALLOW_LIVE=true.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.83.0';
import { TOKEN, UUID, SLUG, validateBooking, applyValidate, sniff, EXT, decodeBase64 } from './ops-logic.ts';
import { stripeMode } from './stripe-logic.ts';

const SITE = 'https://niterunservices.com';
const ALLOWED = new Set([SITE, 'https://www.niterunservices.com', 'http://127.0.0.1:8778', 'http://localhost:8778']);
const BUCKET = 'nrs-ops';
const headers = (o: string | null) => {
  const h: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (o && ALLOWED.has(o)) Object.assign(h, { 'access-control-allow-origin': o, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', vary: 'Origin' });
  return h;
};
const stripeKey = () => Deno.env.get('NRS_STRIPE_SECRET_KEY') || Deno.env.get('STRIPE_SECRET_KEY');
const mode = () => stripeMode(stripeKey(), Deno.env.get('NRS_STRIPE_ALLOW_LIVE'));

async function stripe(path: string, init: { method?: string; body?: URLSearchParams; idem?: string } = {}) {
  const h: Record<string, string> = { authorization: 'Bearer ' + stripeKey() };
  if (init.body) h['content-type'] = 'application/x-www-form-urlencoded';
  if (init.idem) h['idempotency-key'] = init.idem;
  const r = await fetch('https://api.stripe.com/v1/' + path, { method: init.method || 'GET', headers: h, body: init.body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j?.error?.message || 'stripe error ' + r.status) as Error & { stripe?: unknown }; e.stripe = j?.error; throw e; }
  return j;
}
async function sha256(b: Uint8Array) { const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b)); return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join(''); }

// Charge a completed, QA-passed visit to the customer's saved card. The ledger records revenue only from the signed webhook.
async function tryCharge(db: SupabaseClient, visitId: string) {
  const { data: c } = await db.rpc('nrs_ops_charge_context', { p_visit: visitId });
  if (!c || !['completed', 'charge_failed'].includes(c.status)) return { charged: false, reason: 'not_chargeable' };
  if (!(c.card_payments && c.collect === 'card' && c.customer && c.payment_method)) return { charged: false, reason: 'collect_manually' };
  const m = mode(); if (!m.ok) return { charged: false, reason: m.reason };
  const p = new URLSearchParams({ amount: String(c.price_cents), currency: 'usd', customer: c.customer, payment_method: c.payment_method, off_session: 'true',
    confirm: 'true', description: `${c.brand}: visit on ${c.date}`, 'metadata[nrs_visit_id]': visitId });
  try {
    const pi = await stripe('payment_intents', { method: 'POST', body: p, idem: `nrs-visit-${visitId}-${c.status === 'charge_failed' ? Date.now() : 'first'}` });
    await db.rpc('nrs_ops_charge_started', { p_visit: visitId, p_intent: pi.id });
    return { charged: true, status: pi.status, test_mode: !m.live };
  } catch (e) {
    const se = (e as { stripe?: { payment_intent?: { id?: string } } }).stripe;
    await db.rpc('nrs_ops_charge_started', { p_visit: visitId, p_intent: se?.payment_intent?.id || 'failed' });
    await db.rpc('nrs_ops_charge_failed', { p_visit: visitId, p_intent: se?.payment_intent?.id || null, p_message: (e as Error).message });
    return { charged: false, reason: 'card_declined', message: (e as Error).message };
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: headers(origin) });
  if (origin && !ALLOWED.has(origin)) return new Response(JSON.stringify({ error: 'origin not allowed' }), { status: 403 });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405);
  let b: Record<string, any>;
  try { b = await req.json(); } catch { return reply({ error: 'invalid json' }, 400); }
  if (JSON.stringify(b).length > 9_000_000) return reply({ error: 'too large' }, 413);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const err = (e: { message?: string } | null, s = 400) => reply({ error: e?.message || 'Something went wrong.' }, s);
  const token = String(b.token || '');
  const needToken = () => TOKEN.test(token);

  // Owner actions: a signed-in user; reads go through a user-scoped client so row-level security decides access.
  const userDb = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false }, global: { headers: { authorization: req.headers.get('authorization') || '' } } });
  const sign = async (paths: string[]) => {
    if (!paths.length) return [];
    const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, 600);
    return (data || []).map((d) => d.signedUrl);
  };

  switch (b.action) {
    case 'menu': {
      if (!SLUG.test(String(b.slug || ''))) return reply({ error: 'unknown business' }, 404);
      const { data } = await db.rpc('nrs_ops_menu', { p_slug: b.slug });
      return data ? reply({ menu: data, test_mode: mode().ok && !mode().live }) : reply({ error: 'unknown business' }, 404);
    }
    case 'book': {
      if (!SLUG.test(String(b.slug || ''))) return reply({ error: 'unknown business' }, 404);
      const v = validateBooking(b.booking || {});
      if (!v.ok) return reply({ error: v.error }, 400);
      const x = v.value;
      const { data: bk, error } = await db.rpc('nrs_ops_book', { p_slug: b.slug, p_name: x.name, p_email: x.email, p_phone: x.phone, p_sms_ok: x.sms_ok,
        p_address: x.address, p_city: x.city, p_zip: x.zip, p_size: x.size, p_service: x.service, p_cadence: x.cadence, p_date: x.date, p_window: x.window, p_notes: x.notes });
      if (error) return err(error);
      const manage = `${SITE}/clean/manage/?t=${bk.manage_token}`;
      const m = mode();
      if (!bk.card || !m.ok) return reply({ ok: true, manage_url: manage, card: false, price_cents: bk.price_cents });
      try {
        let cust = bk.stripe_customer;
        if (!cust) cust = (await stripe('customers', { method: 'POST', idem: `nrs-cust-${bk.customer_id}`,
          body: new URLSearchParams({ email: bk.email, name: x.name, 'metadata[nrs_customer_id]': bk.customer_id }) })).id;
        const s = await stripe('checkout/sessions', { method: 'POST', idem: `nrs-setup-${bk.plan_id}`, body: new URLSearchParams({
          mode: 'setup', customer: cust, currency: 'usd', 'payment_method_types[0]': 'card', success_url: manage + '&saved=1', cancel_url: manage,
          'metadata[nrs_plan_id]': bk.plan_id, 'setup_intent_data[metadata][nrs_plan_id]': bk.plan_id }) });
        await db.rpc('nrs_ops_bind_setup', { p_plan: bk.plan_id, p_session: s.id, p_stripe_customer: cust });
        return reply({ ok: true, checkout_url: s.url, manage_url: manage, card: true, test_mode: !m.live, price_cents: bk.price_cents });
      } catch (e) {
        return reply({ ok: true, manage_url: manage, card: false, price_cents: bk.price_cents, note: 'Booking saved. Card setup is unavailable right now; we will contact you.' });
      }
    }
    case 'apply': {
      if (!SLUG.test(String(b.slug || ''))) return reply({ error: 'unknown business' }, 404);
      const a = b.application || {}; const bad = applyValidate(a); if (bad) return reply({ error: bad }, 400);
      const { data, error } = await db.rpc('nrs_ops_apply', { p_slug: b.slug, p_name: a.name, p_email: a.email, p_phone: a.phone, p_zip: a.zip,
        p_experience: a.experience || '', p_availability: a.availability || '', p_has_insurance: a.has_insurance === true, p_has_transport: a.has_transport === true, p_agree: true });
      return error ? err(error) : reply(data);
    }
    case 'portal': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data } = await db.rpc('nrs_ops_portal', { p_token: token });
      return data ? reply({ portal: data }) : reply({ error: 'This link is no longer active. Ask the owner for a new one.' }, 404);
    }
    case 'act': {
      if (!needToken() || !UUID.test(String(b.visit_id || ''))) return reply({ error: 'invalid request' }, 400);
      const { data, error } = await db.rpc('nrs_ops_provider_act', { p_token: token, p_visit: b.visit_id, p_action: String(b.op || ''), p_checklist: b.checklist || {} });
      if (error) return err(error);
      if (data?.completed) return reply({ ...data, charge: await tryCharge(db, b.visit_id) });
      return reply(data, data?.ok ? 200 : 409);
    }
    case 'photo':
    case 'doc': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data: prov } = await db.rpc('nrs_ops_provider_by_token', { p_token: token });
      if (!prov?.id) return reply({ error: 'This link is no longer active.' }, 404);
      const bytes = decodeBase64(String(b.data || ''), b.action === 'photo' ? 6_000_000 : 8_000_000);
      const type = bytes ? sniff(bytes) : null;
      if (!bytes || !type || (b.action === 'photo' && type === 'application/pdf')) return reply({ error: 'Upload a JPG, PNG or WebP photo' + (b.action === 'doc' ? ' or a PDF' : '') + ' under 6 MB.' }, 400);
      const digest = await sha256(bytes);
      if (b.action === 'photo') {
        if (!UUID.test(String(b.visit_id || '')) || !['before', 'after'].includes(b.phase)) return reply({ error: 'invalid request' }, 400);
        const path = `${prov.workspace_id}/visits/${b.visit_id}/${b.phase}-${crypto.randomUUID()}.${EXT[type]}`;
        const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: false });
        if (up.error) return reply({ error: 'Upload failed. Try again.' }, 502);
        const { data: ok } = await db.rpc('nrs_ops_photo_add', { p_token: token, p_visit: b.visit_id, p_path: path, p_area: String(b.area || ''), p_phase: b.phase, p_sha: digest });
        if (!ok) { await db.storage.from(BUCKET).remove([path]); return reply({ error: 'This visit is not open for photos.' }, 409); }
        return reply({ ok: true });
      }
      if (!['insurance', 'id'].includes(b.kind)) return reply({ error: 'invalid request' }, 400);
      const path = `${prov.workspace_id}/providers/${prov.id}/${b.kind}-${Date.now()}.${EXT[type]}`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: false });
      if (up.error) return reply({ error: 'Upload failed. Try again.' }, 502);
      const { error } = await db.rpc('nrs_ops_provider_doc', { p_token: token, p_kind: b.kind, p_path: path, p_expires: b.expires || null });
      if (error) { await db.storage.from(BUCKET).remove([path]); return err(error); }
      return reply({ ok: true });
    }
    case 'manage': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data } = await db.rpc('nrs_ops_manage', { p_token: token });
      return data ? reply({ manage: data }) : reply({ error: 'This link is no longer active.' }, 404);
    }
    case 'manage_act': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data, error } = await db.rpc('nrs_ops_manage_act', { p_token: token, p_action: String(b.op || ''), p_visit: UUID.test(String(b.visit_id || '')) ? b.visit_id : null,
        p_rating: Number.isInteger(b.rating) ? b.rating : null, p_comment: String(b.comment || '').slice(0, 1000) });
      return error ? err(error) : reply(data, data?.ok ? 200 : 409);
    }

    // ---------------------------------------------------------------- owner buy-in (franchise)
    case 'own_offer': {
      const { data } = await db.rpc('nrs_own_offer');
      return reply({ offer: data || { open: false } });
    }
    case 'own_apply': {
      const a = b.application || {};
      if (String(a.name || '').trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(a.email || '')) || !/^[A-Za-z]{2}$/.test(String(a.state || '')) || String(a.city || '').trim().length < 2)
        return reply({ error: 'Enter your name, email, city and 2-letter state.' }, 400);
      const { error } = await db.rpc('nrs_own_apply', { p_name: a.name, p_email: a.email, p_phone: a.phone || '', p_city: a.city, p_state: a.state, p_type: a.type || 'cleaning',
        p_capital: a.capital || '', p_background: a.background || '' });
      return error ? err(error) : reply({ ok: true });
    }
    case 'own_disclosure': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data } = await db.rpc('nrs_own_disclosure', { p_token: token });
      if (!data) return reply({ error: 'This link is no longer active.' }, 404);
      const [url] = await sign(data.fdd_path ? [data.fdd_path] : []);
      const { fdd_path: _p, ...rest } = data;
      return reply({ disclosure: { ...rest, document_url: url || null } });
    }
    case 'own_ack': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data } = await db.rpc('nrs_own_ack', { p_token: token, p_name: String(b.name || '').slice(0, 120) });
      return reply(data || { ok: false }, data?.ok ? 200 : 409);
    }
    case 'own_checkout': {
      if (!needToken()) return reply({ error: 'invalid link' }, 400);
      const { data: d } = await db.rpc('nrs_own_disclosure', { p_token: token });
      if (!d) return reply({ error: 'This link is no longer active.' }, 404);
      if (!d.can_pay) return reply({ error: 'Payment opens after approval and the waiting period ends on ' + (d.eligible_at || 'a date set when you confirm receipt') + '.' }, 409);
      const m = mode(); if (!m.ok) return reply({ error: 'Payments are not available yet (' + m.reason + ').' }, 503);
      const p = new URLSearchParams({ customer_email: d.email, success_url: `${SITE}/own/disclosure/?t=${token}&paid=1`, cancel_url: `${SITE}/own/disclosure/?t=${token}`,
        'metadata[nrs_owner_app]': d.id });
      let i = 0;
      if (d.initial_fee_cents > 0) { p.set(`line_items[${i}][quantity]`, '1'); p.set(`line_items[${i}][price_data][currency]`, 'usd');
        p.set(`line_items[${i}][price_data][unit_amount]`, String(d.initial_fee_cents)); p.set(`line_items[${i}][price_data][product_data][name]`, 'Initial franchise fee'); i++; }
      if (d.monthly_fee_cents > 0) { p.set(`line_items[${i}][quantity]`, '1'); p.set(`line_items[${i}][price_data][currency]`, 'usd');
        p.set(`line_items[${i}][price_data][unit_amount]`, String(d.monthly_fee_cents)); p.set(`line_items[${i}][price_data][recurring][interval]`, 'month');
        p.set(`line_items[${i}][price_data][product_data][name]`, 'Monthly platform fee'); i++; }
      if (!i) return reply({ error: 'No fees are configured.' }, 409);
      p.set('mode', d.monthly_fee_cents > 0 ? 'subscription' : 'payment');
      if (d.monthly_fee_cents > 0) p.set('subscription_data[metadata][nrs_owner_app]', d.id);
      try {
        const s = await stripe('checkout/sessions', { method: 'POST', body: p, idem: `nrs-own-${d.id}` });
        await db.rpc('nrs_own_bind_checkout', { p_app: d.id, p_session: s.id });
        return reply({ url: s.url, test_mode: !m.live });
      } catch (e) { return reply({ error: (e as Error).message }, 502); }
    }

    // ---------------------------------------------------------------- owner tools (signed in)
    case 'owner_photos': {
      if (!UUID.test(String(b.visit_id || ''))) return reply({ error: 'invalid request' }, 400);
      const { data: rows, error } = await userDb().from('nrs_visit_photos').select('path,area,phase,created_at').eq('visit_id', b.visit_id).order('id');
      if (error) return reply({ error: 'sign in required' }, 401);
      const urls = await sign((rows || []).map((r) => r.path));
      return reply({ photos: (rows || []).map((r, k) => ({ area: r.area, phase: r.phase, at: r.created_at, url: urls[k] })) });
    }
    case 'owner_doc': {
      if (!UUID.test(String(b.provider_id || '')) || !['insurance', 'id'].includes(b.kind)) return reply({ error: 'invalid request' }, 400);
      const { data: r, error } = await userDb().from('nrs_providers').select('insurance_path,id_path').eq('id', b.provider_id).maybeSingle();
      if (error || !r) return reply({ error: 'not found' }, 404);
      const path = b.kind === 'insurance' ? r.insurance_path : r.id_path;
      const [url] = await sign(path ? [path] : []);
      return url ? reply({ url }) : reply({ error: 'No document uploaded yet.' }, 404);
    }
    case 'owner_charge': {
      if (!UUID.test(String(b.visit_id || ''))) return reply({ error: 'invalid request' }, 400);
      const u = userDb();
      const { data: v } = await u.from('nrs_visits').select('id,workspace_id').eq('id', b.visit_id).maybeSingle();
      if (!v) return reply({ error: 'not found' }, 404);
      const { data: me } = await u.auth.getUser();
      const { data: mem } = await u.from('nrs_memberships').select('role').eq('workspace_id', v.workspace_id).eq('user_id', me?.user?.id || '').maybeSingle();
      if (!mem || !['owner', 'admin'].includes(mem.role)) return reply({ error: 'owners only' }, 403);
      return reply({ charge: await tryCharge(db, v.id) });
    }
    case 'owner_fdd_upload': {
      if (!UUID.test(String(b.offer_id || ''))) return reply({ error: 'invalid request' }, 400);
      const u = userDb(); const { data: me } = await u.auth.getUser();
      const { data: adm } = await u.from('nrs_admins').select('user_id').eq('user_id', me?.user?.id || '').maybeSingle();
      if (!adm) return reply({ error: 'admins only' }, 403);
      const bytes = decodeBase64(String(b.data || ''), 8_000_000);
      if (!bytes || sniff(bytes) !== 'application/pdf') return reply({ error: 'Upload the disclosure document as a PDF under 8 MB.' }, 400);
      const path = `franchise/${b.offer_id}/disclosure-${Date.now()}.pdf`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false });
      if (up.error) return reply({ error: 'Upload failed.' }, 502);
      await db.rpc('nrs_franchise_set_fdd', { p_offer: b.offer_id, p_path: path });
      await db.from('nrs_audit_events').insert({ workspace_id: null, actor_type: 'admin', actor_id: me?.user?.id, event: 'franchise.disclosure_uploaded',
        target_type: 'franchise_offer', target_id: b.offer_id, reason: 'sha256 ' + (await sha256(bytes)).slice(0, 16), authorized_by: 'admin:' + me?.user?.id, data: {} });
      return reply({ ok: true });
    }
    default:
      return reply({ error: 'unknown action' }, 400);
  }
});
