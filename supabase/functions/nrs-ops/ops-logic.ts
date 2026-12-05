// Pure helpers for the operations function. No network; shared with Node unit tests.

export const TOKEN = /^[0-9a-f]{48}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SLUG = /^[a-z0-9-]{3,40}$/;

const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export type Booking = { name: string; email: string; phone: string; sms_ok: boolean; address: string; city: string; zip: string; size: string;
  service: string; cadence: string; date: string; window: string; notes: string };

export function validateBooking(b: Record<string, unknown>, today = new Date()): { ok: true; value: Booking } | { ok: false; error: string } {
  const v: Booking = { name: clean(b.name, 120), email: clean(b.email, 180).toLowerCase(), phone: clean(b.phone, 30), sms_ok: b.sms_ok === true,
    address: clean(b.address, 200), city: clean(b.city, 80), zip: clean(b.zip, 5), size: clean(b.size, 2), service: clean(b.service, 40),
    cadence: clean(b.cadence, 10), date: clean(b.date, 10), window: clean(b.window, 10), notes: clean(b.notes, 1000) };
  if (v.name.length < 2) return { ok: false, error: 'Enter your name.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return { ok: false, error: 'Enter a valid email.' };
  if (v.phone && v.phone.replace(/\D/g, '').length < 10) return { ok: false, error: 'Enter a 10-digit phone number or leave it blank.' };
  if (v.address.length < 4 || v.city.length < 2) return { ok: false, error: 'Enter the service address.' };
  if (!/^\d{5}$/.test(v.zip)) return { ok: false, error: 'Enter a 5-digit ZIP code.' };
  if (!['s', 'm', 'l', 'xl'].includes(v.size)) return { ok: false, error: 'Choose a home size.' };
  if (!UUID.test(v.service)) return { ok: false, error: 'Choose a service.' };
  if (!['once', 'weekly', 'biweekly', 'monthly'].includes(v.cadence)) return { ok: false, error: 'Choose how often.' };
  if (!['morning', 'midday', 'afternoon'].includes(v.window)) return { ok: false, error: 'Choose a time window.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || Number.isNaN(Date.parse(v.date))) return { ok: false, error: 'Choose a date.' };
  const t0 = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const days = (Date.parse(v.date) - t0) / 864e5;
  if (days < 1 || days > 90) return { ok: false, error: 'Pick a date from tomorrow up to 90 days out.' };
  return { ok: true, value: v };
}

// Same formula as nrs_ops_price: size price minus the plan discount, rounded to whole dollars.
export function planPrice(prices: Record<string, number>, size: string, cadence: string, disc: Record<string, number>): number {
  const base = prices[size] ?? 0;
  const pct = cadence === 'weekly' ? disc.weekly : cadence === 'biweekly' ? disc.biweekly : cadence === 'monthly' ? disc.monthly : 0;
  return Math.round(base * (100 - (pct || 0)) / 100 / 100) * 100;
}

// Uploaded files: decoded size, type sniffed from magic bytes (never trusted from the client).
export function sniff(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (bytes.length > 5 && String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-') return 'application/pdf';
  return null;
}
export const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

export function decodeBase64(b64: string, maxBytes: number): Uint8Array | null {
  const s = (b64 || '').replace(/^data:[^,]+,/, '');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(s) || s.length > Math.ceil(maxBytes / 3) * 4 + 8) return null;
  try { const bin = atob(s.replace(/\s/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out.length <= maxBytes ? out : null; }
  catch { return null; }
}

// Checklist keys the database QA expects: "<area> / <item>".
export function checklistKeys(tpl: { area: string; items: string[] }[]): string[] {
  return tpl.flatMap((a) => a.items.map((i) => `${a.area} / ${i}`));
}

export function applyValidate(b: Record<string, unknown>): string | null {
  if (clean(b.name, 120).length < 2) return 'Enter your full name.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean(b.email, 180))) return 'Enter a valid email.';
  if (clean(b.phone, 30).replace(/\D/g, '').length < 10) return 'Enter a 10-digit phone number.';
  if (!/^\d{5}$/.test(clean(b.zip, 5))) return 'Enter your 5-digit ZIP code.';
  if (b.agree !== true) return 'Confirm the statement at the bottom of the form.';
  return null;
}
