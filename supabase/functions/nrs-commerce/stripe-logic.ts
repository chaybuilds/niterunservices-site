// Pure Stripe helpers (Web Crypto only). Shared with Node unit tests.

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function hmacHex(secret: string, payload: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(payload)));
}

// Stripe-Signature: t=<unix>,v1=<hex>[,v1=...]. Rejects stale timestamps (default 5 minutes).
export async function verifyStripeSignature(raw: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), tolerance = 300): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v || '');
  if (!Number.isFinite(t) || !sigs.length || Math.abs(nowSec - t) > tolerance) return false;
  const expected = await hmacHex(secret, `${t}.${raw}`);
  return sigs.some((s) => safeEqual(s, expected));
}

// Live keys are refused unless live mode was explicitly switched on by the owner.
export function stripeMode(key: string | undefined, allowLive: string | undefined): { ok: boolean; live: boolean; reason?: string } {
  if (!key) return { ok: false, live: false, reason: 'payments_not_configured' };
  const live = key.startsWith('sk_live_') || key.startsWith('rk_live_');
  if (live && allowLive !== 'true') return { ok: false, live, reason: 'live_mode_not_enabled' };
  if (!live && !key.startsWith('sk_test_') && !key.startsWith('rk_test_')) return { ok: false, live, reason: 'unrecognized_key' };
  return { ok: true, live };
}

export type QuoteForCheckout = { id: string; total_cents: number; client_name: string; client_email: string | null; brand: string };
export function checkoutParams(q: QuoteForCheckout, token: string, site = 'https://niterunservices.com'): URLSearchParams {
  const p = new URLSearchParams();
  p.set('mode', 'payment');
  p.set('line_items[0][quantity]', '1');
  p.set('line_items[0][price_data][currency]', 'usd');
  p.set('line_items[0][price_data][unit_amount]', String(q.total_cents));
  p.set('line_items[0][price_data][product_data][name]', `${q.brand}: services for ${q.client_name}`.slice(0, 250));
  p.set('metadata[nrs_quote_id]', q.id);
  p.set('payment_intent_data[metadata][nrs_quote_id]', q.id);
  p.set('success_url', `${site}/q/?t=${token}&paid=1`);
  p.set('cancel_url', `${site}/q/?t=${token}`);
  if (q.client_email) p.set('customer_email', q.client_email);
  return p;
}
