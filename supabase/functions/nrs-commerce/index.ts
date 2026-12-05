// NiteRun Services: commerce (quotes, acceptance, Stripe Checkout, signed webhooks, refunds, delivery receipts).
// Public endpoint: clients act through unguessable link tokens (only SHA-256 hashes are stored).
// Payments: Stripe test mode unless NRS_STRIPE_ALLOW_LIVE=true is set by the owner. Revenue is recorded as
// verified only from a signature-checked webhook whose amount matches the accepted quote.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.83.0';
import { verifyStripeSignature, stripeMode, checkoutParams } from './stripe-logic.ts';

const ALLOWED = new Set(['https://niterunservices.com', 'https://www.niterunservices.com', 'http://127.0.0.1:8778', 'http://localhost:8778']);
const headers = (o: string | null) => {
  const h: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (o && ALLOWED.has(o)) Object.assign(h, { 'access-control-allow-origin': o, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'apikey, content-type, x-client-info', vary: 'Origin' });
  return h;
};
const reply = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), { status: s, headers: headers(o) });
const TOKEN = /^[0-9a-f]{48}$/;
const stripeKey = () => Deno.env.get('NRS_STRIPE_SECRET_KEY') || Deno.env.get('STRIPE_SECRET_KEY');

async function stripe(path: string, init: { method?: string; body?: URLSearchParams; idem?: string } = {}) {
  const h: Record<string, string> = { authorization: 'Bearer ' + stripeKey() };
  if (init.body) h['content-type'] = 'application/x-www-form-urlencoded';
  if (init.idem) h['idempotency-key'] = init.idem;
  const r = await fetch('https://api.stripe.com/v1/' + path, { method: init.method || 'GET', headers: h, body: init.body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('stripe ' + path.split('?')[0] + ' failed: ' + (j?.error?.message || r.status));
  return j;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // ---------------------------------------------------------------- Stripe webhook (server to server)
  const sig = req.headers.get('stripe-signature');
  if (sig && req.method === 'POST') {
    const raw = await req.text();
    const secret = Deno.env.get('NRS_STRIPE_WEBHOOK_SECRET') || '';
    if (!(await verifyStripeSignature(raw, sig, secret))) return new Response('bad signature', { status: 400 });
    const ev = JSON.parse(raw) as { id: string; type: string; livemode: boolean; data: { object: Record<string, any> } };
    if (ev.livemode && Deno.env.get('NRS_STRIPE_ALLOW_LIVE') !== 'true') return new Response('live events ignored', { status: 200 });
    const { data: fresh } = await db.rpc('nrs_payment_begin', { p_event: ev.id, p_type: ev.type, p_live: ev.livemode });
    if (fresh !== true) return new Response('duplicate', { status: 200 });
    try {
      let outcome = 'ignored';
      const o = ev.data.object;
      if (ev.type === 'checkout.session.completed' && o.payment_status === 'paid' && o.metadata?.nrs_quote_id) {
        const pi = await stripe(`payment_intents/${o.payment_intent}?expand[]=latest_charge.balance_transaction`);
        const fee = Number(pi?.latest_charge?.balance_transaction?.fee ?? 0);
        const { data: res, error } = await db.rpc('nrs_quote_paid', { p_quote: o.metadata.nrs_quote_id, p_session: o.id, p_intent: o.payment_intent,
          p_amount: Number(o.amount_total), p_fee: fee, p_live: ev.livemode });
        if (error) throw new Error(error.message);
        outcome = res?.ok ? (res.duplicate ? 'duplicate_payment' : 'paid') : 'rejected:' + res?.reason;
      } else if (ev.type === 'checkout.session.completed' && o.mode === 'setup' && o.metadata?.nrs_plan_id && o.setup_intent) {
        // Booking storefront: the customer saved a card; the plan goes live and visits are scheduled.
        const si = await stripe(`setup_intents/${o.setup_intent}`);
        const { data: res, error } = await db.rpc('nrs_ops_plan_card_saved', { p_session: o.id, p_payment_method: si.payment_method, p_stripe_customer: o.customer });
        if (error) throw new Error(error.message);
        outcome = res?.ok ? 'plan_activated' : 'rejected:' + res?.reason;
      } else if (ev.type === 'checkout.session.completed' && o.metadata?.nrs_owner_app && (o.payment_status === 'paid' || o.status === 'complete')) {
        const { data: res, error } = await db.rpc('nrs_own_paid', { p_app: o.metadata.nrs_owner_app, p_session: o.id });
        if (error) throw new Error(error.message);
        outcome = res?.ok ? 'owner_signed' : 'rejected:' + res?.reason;
      } else if (ev.type === 'payment_intent.succeeded' && o.metadata?.nrs_visit_id) {
        const pi = await stripe(`payment_intents/${o.id}?expand[]=latest_charge.balance_transaction`);
        const fee = Number(pi?.latest_charge?.balance_transaction?.fee ?? 0);
        const { data: res, error } = await db.rpc('nrs_ops_visit_paid', { p_visit: o.metadata.nrs_visit_id, p_intent: o.id, p_amount: Number(o.amount_received ?? o.amount), p_fee: fee, p_live: ev.livemode });
        if (error) throw new Error(error.message);
        // The charge call may not have recorded the intent yet: fail so Stripe retries this event shortly.
        if (!res?.ok && res?.reason === 'mismatch') throw new Error('visit not ready');
        outcome = res?.ok ? 'visit_paid' : 'rejected:' + res?.reason;
      } else if (ev.type === 'payment_intent.payment_failed' && o.metadata?.nrs_visit_id) {
        const { error } = await db.rpc('nrs_ops_charge_failed', { p_visit: o.metadata.nrs_visit_id, p_intent: o.id, p_message: o.last_payment_error?.message || 'payment failed' });
        if (error) throw new Error(error.message);
        outcome = 'visit_charge_failed';
      } else if (ev.type === 'charge.refunded' && o.payment_intent) {
        const { data: res, error } = await db.rpc('nrs_payment_refunded', { p_intent: o.payment_intent, p_refunded_total: Number(o.amount_refunded), p_live: ev.livemode });
        if (error) throw new Error(error.message);
        outcome = res?.ok ? 'refunded' : 'rejected:' + res?.reason;
      }
      await db.rpc('nrs_payment_finish', { p_event: ev.id, p_outcome: outcome });
      return new Response(JSON.stringify({ received: true, outcome }), { status: 200, headers: { 'content-type': 'application/json' } });
    } catch (e) {
      // Let Stripe retry: forget the event so the next delivery is processed.
      await db.from('nrs_payment_events').delete().eq('event_id', ev.id);
      return new Response('processing error', { status: 500 });
    }
  }

  // ---------------------------------------------------------------- public client actions
  if (origin && !ALLOWED.has(origin)) return reply({ error: 'origin not allowed' }, 403, null);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405, origin);
  let b: { action?: string; token?: string; name?: string };
  try { b = await req.json(); } catch { return reply({ error: 'invalid json' }, 400, origin); }
  const token = String(b.token || '');
  if (!TOKEN.test(token)) return reply({ error: 'invalid link' }, 400, origin);

  const strip = (q: Record<string, unknown>) => { const { workspace_id: _w, ...rest } = q; return rest; };
  switch (b.action) {
    case 'quote': {
      const { data } = await db.rpc('nrs_public_quote', { p_token: token });
      if (!data) return reply({ error: 'not found' }, 404, origin);
      const mode = stripeMode(stripeKey(), Deno.env.get('NRS_STRIPE_ALLOW_LIVE'));
      return reply({ quote: strip(data), card_payments: data.collect_via === 'stripe' && mode.ok, test_mode: mode.ok && !mode.live }, 200, origin);
    }
    case 'accept': {
      const { data } = await db.rpc('nrs_public_accept_quote', { p_token: token, p_name: String(b.name || '').slice(0, 120) });
      return reply(data || { ok: false }, data?.ok ? 200 : 409, origin);
    }
    case 'checkout': {
      const { data: q } = await db.rpc('nrs_public_quote', { p_token: token });
      if (!q) return reply({ error: 'not found' }, 404, origin);
      if (q.collect_via !== 'stripe') return reply({ error: 'This quote is paid directly to the business, not by card here.' }, 409, origin);
      if (q.status !== 'accepted') return reply({ error: q.status === 'paid' ? 'Already paid.' : 'Accept the quote first.' }, 409, origin);
      const mode = stripeMode(stripeKey(), Deno.env.get('NRS_STRIPE_ALLOW_LIVE'));
      if (!mode.ok) return reply({ error: 'Card payments are not available yet (' + mode.reason + ').' }, 503, origin);
      try {
        const s = await stripe('checkout/sessions', { method: 'POST', idem: 'nrs-quote-' + q.id,
          body: checkoutParams({ id: q.id, total_cents: q.total_cents, client_name: q.client_name, client_email: q.client_email, brand: q.brand || 'NiteRun Services' }, token) });
        await db.rpc('nrs_quote_bind_session', { p_quote: q.id, p_session: s.id });
        return reply({ url: s.url, test_mode: !mode.live }, 200, origin);
      } catch (e) { return reply({ error: (e as Error).message }, 502, origin); }
    }
    case 'deliverable': {
      const { data } = await db.rpc('nrs_public_deliverable', { p_token: token });
      if (!data) return reply({ error: 'not found' }, 404, origin);
      return reply({ deliverable: data }, 200, origin);
    }
    default:
      return reply({ error: 'unknown action' }, 400, origin);
  }
});
