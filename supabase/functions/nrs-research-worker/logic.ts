// Pure, dependency-free logic for the Customer Acquisition discovery workflow.
// Shared by the Deno edge function and the Node unit tests (node --experimental-strip-types).

export const INDUSTRIES: Record<string, { label: string; selectors: string[] }> = {
  restaurants: { label: 'restaurant', selectors: ['["amenity"="restaurant"]'] },
  cafes: { label: 'cafe', selectors: ['["amenity"="cafe"]'] },
  dentists: { label: 'dental practice', selectors: ['["amenity"="dentist"]', '["healthcare"="dentist"]'] },
  gyms: { label: 'gym', selectors: ['["leisure"="fitness_centre"]'] },
  auto_repair: { label: 'auto repair shop', selectors: ['["shop"="car_repair"]'] },
  hair_salons: { label: 'hair salon', selectors: ['["shop"="hairdresser"]'] },
  beauty: { label: 'beauty business', selectors: ['["shop"="beauty"]'] },
  real_estate: { label: 'real estate office', selectors: ['["office"="estate_agent"]'] },
  law_firms: { label: 'law firm', selectors: ['["office"="lawyer"]'] },
  accountants: { label: 'accounting firm', selectors: ['["office"="accountant"]'] },
  insurance_agents: { label: 'insurance agency', selectors: ['["office"="insurance"]'] },
  hotels: { label: 'hotel', selectors: ['["tourism"="hotel"]'] },
  veterinary: { label: 'veterinary clinic', selectors: ['["amenity"="veterinary"]'] },
  car_dealers: { label: 'car dealership', selectors: ['["shop"="car"]'] },
  contractors: { label: 'contractor', selectors: ['["craft"~"^(hvac|plumber|electrician|roofer|carpenter|painter)$"]'] },
};

export const LIMITS = { prospects: 25, websiteChecks: 12, approvals: 3, maxBytes: 200_000 };

export function overpassQuery(industry: string, lat: number, lon: number, radiusKm: number): string {
  const def = INDUSTRIES[industry];
  if (!def) throw new Error('unsupported industry');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('bad coordinates');
  const r = Math.round(Math.min(Math.max(radiusKm, 1), 40) * 1000);
  const parts = def.selectors.map((s) => `nwr${s}["name"](around:${r},${lat.toFixed(5)},${lon.toFixed(5)});`).join('');
  return `[out:json][timeout:25];(${parts});out center tags 120;`;
}

export type Candidate = {
  source_ref: string; name: string; website: string | null; phone: string | null; address: string | null;
  has_hours: boolean; osm_url: string; tags: Record<string, string>;
};

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export function extractCandidates(payload: unknown, limit = LIMITS.prospects): Candidate[] {
  const elements = (payload as { elements?: unknown[] })?.elements;
  if (!Array.isArray(elements)) return [];
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const raw of elements) {
    const el = raw as { type?: string; id?: number; tags?: Record<string, string> };
    if (!el || !['node', 'way', 'relation'].includes(String(el.type)) || !Number.isInteger(el.id)) continue;
    const tags = el.tags || {};
    const name = clip(tags.name, 200);
    if (!name) continue;
    const ref = `${el.type}/${el.id}`;
    const key = name.toLowerCase();
    if (seen.has(ref) || seen.has('n:' + key)) continue;
    seen.add(ref); seen.add('n:' + key);
    const website = clip(tags.website || tags['contact:website'] || tags.url, 300) || null;
    const phone = clip(tags.phone || tags['contact:phone'], 40) || null;
    const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
    const address = clip([street, tags['addr:city'], tags['addr:state'], tags['addr:postcode']].filter(Boolean).join(', '), 240) || null;
    const keep: Record<string, string> = {};
    for (const k of ['name', 'website', 'contact:website', 'phone', 'contact:phone', 'opening_hours', 'addr:street', 'addr:city',
      'addr:state', 'addr:postcode', 'amenity', 'shop', 'office', 'craft', 'leisure', 'tourism', 'healthcare']) {
      if (tags[k]) keep[k] = clip(tags[k], 200);
    }
    out.push({ source_ref: ref, name, website, phone, address, has_hours: Boolean(tags.opening_hours),
      osm_url: `https://www.openstreetmap.org/${ref}`, tags: keep });
  }
  // Businesses with a listed website first, then by name for deterministic ordering.
  out.sort((a, b) => Number(Boolean(b.website)) - Number(Boolean(a.website)) || a.name.localeCompare(b.name));
  return out.slice(0, limit);
}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|.*\.localhost|metadata\.google\.internal)$/i;
export function safeWebsiteUrl(input: string | null): URL | null {
  if (!input) return null;
  let s = input.trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  if (u.username || u.password) return null;
  if (u.port && !['80', '443'].includes(u.port)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (PRIVATE_HOST.test(host)) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return null; // no IP literals
  if (!host.includes('.')) return null;
  u.hash = '';
  return u;
}

export function extractTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]{0,400}?)<\/title>/i);
  if (!m) return '';
  return m[1].replace(/\s+/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim().slice(0, 200);
}

export type Verification = { status: number | null; ok: boolean; title: string; final_url: string | null; error?: string };

export function score(c: Candidate, v: Verification | undefined): { score: number; reasons: string[] } {
  const reasons: string[] = ['Listed on OpenStreetMap with a business name (+20)'];
  let s = 20;
  if (c.website && v?.ok) { s += 35; reasons.push(`Website responded ${v.status} (+35)`); }
  else if (c.website && v) reasons.push(`Website listed but did not verify${v.status ? ' (HTTP ' + v.status + ')' : ''} (+0)`);
  else if (c.website) reasons.push('Website listed, not checked this run (+0)');
  else reasons.push('No website listed (+0)');
  if (c.phone) { s += 20; reasons.push('Public phone number listed (+20)'); }
  if (c.address) { s += 10; reasons.push('Street address listed (+10)'); }
  if (c.has_hours) { s += 15; reasons.push('Opening hours listed, suggests an active business (+15)'); }
  return { score: Math.min(s, 100), reasons };
}

export function draftOutreach(name: string, industry: string, city: string, offer: string) {
  const label = INDUSTRIES[industry]?.label || 'business';
  return {
    subject: `Quick question for ${name}`,
    body: `Hi ${name} team,\n\nI came across ${name} while looking at ${label}s in ${city}. ${offer.trim()}\n\n` +
      `Would a 15-minute call next week be worth it to see if this is a fit? If not, no worries at all.\n\n[Your name]\n[Your business]`,
  };
}
