// NiteRun Services: Customer Acquisition discovery worker (acquisition.discover_v1).
// Claims one queued run with a single-use capability token, discovers real businesses
// from OpenStreetMap, verifies their websites, stores append-only evidence, scores
// prospects and drafts outreach into the approval queue. It never sends anything.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.83.0';
import {
  INDUSTRIES, LIMITS, overpassQuery, extractCandidates, safeWebsiteUrl, extractTitle, score, draftOutreach,
  type Candidate, type Verification,
} from './logic.ts';

const ALLOWED = new Set([
  'https://niterunservices.com', 'https://www.niterunservices.com', 'https://chaybuilds.github.io',
  'http://127.0.0.1:8778', 'http://localhost:8778',
]);
const UA = 'NiteRunServices-Research/1.0 (+https://niterunservices.com; chayson@niterun.com)';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const enc = new TextEncoder();

function cors(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (origin && ALLOWED.has(origin)) {
    h['access-control-allow-origin'] = origin;
    h['access-control-allow-methods'] = 'POST, OPTIONS';
    h['access-control-allow-headers'] = 'authorization, apikey, content-type, x-client-info';
    h['vary'] = 'Origin';
  }
  return h;
}
const reply = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: cors(origin) });

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = []; let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value); total += value.length;
  }
  try { await reader.cancel(); } catch { /* ignore */ }
  const out = new Uint8Array(Math.min(total, max)); let off = 0;
  for (const c of chunks) { const n = Math.min(c.length, out.length - off); out.set(c.subarray(0, n), off); off += n; if (off >= out.length) break; }
  return out;
}
async function timedFetch(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}
async function verifyWebsite(raw: string): Promise<Verification & { sha?: string; url: string }> {
  let u = safeWebsiteUrl(raw);
  if (!u) return { status: null, ok: false, title: '', final_url: null, error: 'unsafe_or_invalid_url', url: String(raw).slice(0, 300) };
  const start = u.toString();
  for (let hop = 0; hop < 4; hop++) {
    let res: Response;
    try {
      res = await timedFetch(u.toString(), { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,*/*;q=0.5' } }, 8000);
    } catch (e) {
      return { status: null, ok: false, title: '', final_url: u.toString(), error: (e as Error).name === 'AbortError' ? 'timeout' : 'network_error', url: start };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      try { await res.body?.cancel(); } catch { /* ignore */ }
      const next = safeWebsiteUrl(new URL(res.headers.get('location')!, u).toString());
      if (!next) return { status: res.status, ok: false, title: '', final_url: null, error: 'unsafe_redirect', url: start };
      u = next; continue;
    }
    const bytes = await readCapped(res, LIMITS.maxBytes);
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { status: res.status, ok: res.status >= 200 && res.status < 300, title: extractTitle(text), final_url: u.toString(),
      sha: bytes.length ? await sha256(bytes) : undefined, url: start };
  }
  return { status: null, ok: false, title: '', final_url: u.toString(), error: 'too_many_redirects', url: start };
}
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}


const safeJson = (t: string): unknown => { try { return JSON.parse(t); } catch { return null; } };
type Place = { lat: number; lon: number; display_name: string };
async function geocode(city: string, state: string, evidence: (rows: Record<string, unknown>[]) => Promise<string[]>): Promise<Place | null> {
  const tries: { name: string; url: string; init?: RequestInit; pick: (j: unknown) => Place | null }[] = [
    { name: 'nominatim', url: 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ city, state, country: 'USA', format: 'jsonv2', limit: '1' }),
      pick: (j) => { const p = Array.isArray(j) ? j[0] : null; return p && p.lat ? { lat: Number(p.lat), lon: Number(p.lon), display_name: String(p.display_name || city) } : null; } },
    { name: 'photon', url: 'https://photon.komoot.io/api/?' + new URLSearchParams({ q: `${city}, ${state}, USA`, limit: '5', layer: 'city' }),
      pick: (j) => { const fs = (j as { features?: { geometry: { coordinates: number[] }; properties: Record<string, string> }[] })?.features || [];
        const f = fs.find((x) => (x.properties.countrycode || '').toUpperCase() === 'US' && (x.properties.name || '').toLowerCase() === city.toLowerCase()) || null;
        return f ? { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], display_name: [f.properties.name, f.properties.state, 'United States'].filter(Boolean).join(', ') } : null; } },
    { name: 'overpass', url: OVERPASS[0], init: { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: `[out:json][timeout:25];area["ISO3166-2"="US-${state.toUpperCase()}"]->.s;node["place"~"^(city|town|village|suburb)$"]["name"="${city.replace(/["\\]/g, '')}"](area.s);out 1;` }) },
      pick: (j) => { const e = (j as { elements?: { lat: number; lon: number; tags?: { name?: string } }[] })?.elements?.[0]; return e ? { lat: e.lat, lon: e.lon, display_name: `${e.tags?.name || city}, ${state}, United States` } : null; } },
  ];
  for (const t of tries) {
    let res: Response; let bytes: Uint8Array;
    try { res = await timedFetch(t.url, t.init || { headers: { 'user-agent': UA, accept: 'application/json' } }, 15000); bytes = await readCapped(res, 300_000); }
    catch { continue; }
    const text = new TextDecoder().decode(bytes);
    const place = res.ok ? t.pick(safeJson(text)) : null;
    await evidence([{ kind: 'geocode', source_url: t.url.slice(0, 2000), http_status: res.status, content_sha256: await sha256(bytes),
      excerpt: place ? place.display_name.slice(0, 600) : (res.ok ? 'no match' : text.slice(0, 120)), data: place ? { source: t.name, lat: place.lat, lon: place.lon } : { source: t.name } }]);
    if (place) return place;
  }
  return null;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (origin && !ALLOWED.has(origin)) return reply({ error: 'origin not allowed' }, 403, null);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405, origin);
  let body: { run_id?: string; claim_token?: string };
  try { body = await req.json(); } catch { return reply({ error: 'invalid json' }, 400, origin); }
  const runId = String(body.run_id || ''); const token = String(body.claim_token || '');
  if (!/^[0-9a-f-]{36}$/i.test(runId) || !/^[0-9a-f]{64}$/.test(token)) return reply({ error: 'invalid run or token' }, 400, origin);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: claim, error: claimErr } = await db.rpc('nrs_worker_claim', { p_run: runId, p_token: token });
  if (claimErr) return reply({ error: 'claim failed' }, 500, origin);
  if (!claim?.claimed) return reply({ claimed: false, reason: claim?.reason, state: claim?.state }, 409, origin);

  const ws = claim.workspace_id as string; const objectiveId = claim.objective_id as string;
  const icp = claim.icp as { industry: string; city: string; state: string; radius_km: number };
  const audit = (event: string, reason: string, data: Record<string, unknown> = {}, evidence?: string) =>
    db.from('nrs_audit_events').insert({ workspace_id: ws, actor_type: 'system', event, target_type: 'workflow_run',
      target_id: runId, reason: reason.slice(0, 500), authorized_by: 'run_request:' + claim.requested_by, evidence_id: evidence ?? null, data });
  const evidence = async (rows: Record<string, unknown>[]) => {
    const { data, error } = await db.from('nrs_evidence_records').insert(rows.map((r) => ({ workspace_id: ws, run_id: runId, ...r }))).select('id');
    if (error) throw new Error('evidence write failed: ' + error.message);
    return (data || []).map((r: { id: string }) => r.id);
  };
  const mayContinue = async () => {
    const { data } = await db.rpc('nrs_worker_may_continue', { p_run: runId });
    if (data !== true) throw new Error('stopped: run was paused, revoked, cancelled or emergency-stopped');
  };
  const finish = (ok: boolean, summary: Record<string, unknown>, err: string | null) =>
    db.rpc('nrs_worker_finish', { p_run: runId, p_ok: ok, p_summary: summary, p_error: err });

  try {
    if (!INDUSTRIES[icp.industry]) throw new Error('unsupported industry');
    // 1. Geocode the market. Several open OSM geocoders, in order; some block shared cloud IP ranges,
    // so a refusal falls through to the next source. Every attempt that answers is kept as evidence.
    const place = await geocode(icp.city, icp.state, evidence);
    if (!place) throw new Error(`market not found or geocoders unavailable: ${icp.city}, ${icp.state}`);
    await mayContinue();

    // 2. Discover businesses from OpenStreetMap via Overpass (with one fallback mirror).
    const q = overpassQuery(icp.industry, place.lat, place.lon, icp.radius_km);
    let ovRes: Response | null = null; let ovBytes = new Uint8Array(); let endpoint = '';
    for (const ep of OVERPASS) {
      try {
        ovRes = await timedFetch(ep, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ data: q }) }, 30000);
        ovBytes = await readCapped(ovRes, 5_000_000); endpoint = ep;
        if (ovRes.ok) break;
      } catch { ovRes = null; }
    }
    if (!ovRes || !ovRes.ok) throw new Error('business directory source unavailable (Overpass); retry later');
    const payload = safeJson(new TextDecoder().decode(ovBytes)) as { elements?: unknown[] } | null;
    if (!payload) throw new Error('business directory returned an unreadable response; retry later');
    const total = Array.isArray(payload?.elements) ? payload.elements.length : 0;
    const candidates = extractCandidates(payload);
    const [queryEv] = await evidence([{ kind: 'source_query', source_url: endpoint, http_status: ovRes.status, content_sha256: await sha256(ovBytes),
      excerpt: `${total} matching records; ${candidates.length} kept`, data: { query: q, total, kept: candidates.length } }]);
    await audit('discovery.completed', `${candidates.length} businesses kept from ${total} OpenStreetMap records`, { total, kept: candidates.length }, queryEv);
    if (!candidates.length) {
      await finish(true, { source: 'openstreetmap', found: total, kept: 0, websites_checked: 0, verified: 0, approvals_created: 0,
        note: 'No named businesses found for this market. Try a larger radius or another industry.' }, null);
      return reply({ ok: true, run_id: runId, kept: 0 }, 200, origin);
    }
    const recordIds = await evidence(candidates.map((c) => ({ kind: 'source_record', source_url: c.osm_url, excerpt: c.name, data: c.tags })));
    await mayContinue();

    // 3. Verify listed websites (capped, SSRF-guarded, manual redirects).
    const toCheck = candidates.filter((c) => c.website).slice(0, LIMITS.websiteChecks);
    const checks = await pool(toCheck, 4, (c) => verifyWebsite(c.website!));
    const verifyByRef = new Map<string, Verification>(); const fetchEvByRef = new Map<string, string>();
    if (checks.length) {
      const ids = await evidence(checks.map((v, i) => ({ kind: 'web_fetch', source_url: (v.final_url || v.url).slice(0, 2000), http_status: v.status,
        content_sha256: v.sha ?? null, excerpt: v.title || v.error || '', data: { requested: v.url, ok: v.ok, error: v.error ?? null, business: toCheck[i].source_ref } })));
      checks.forEach((v, i) => { verifyByRef.set(toCheck[i].source_ref, v); fetchEvByRef.set(toCheck[i].source_ref, ids[i]); });
    }
    const verified = checks.filter((v) => v.ok).length;
    await audit('verification.completed', `${verified} of ${checks.length} websites responded successfully`, { checked: checks.length, verified });
    await mayContinue();

    // 4. Score and store opportunities (dedupe on objective + OSM reference; keep human decisions).
    const scored = candidates.map((c, i) => ({ c, i, v: verifyByRef.get(c.source_ref), ...score(c, verifyByRef.get(c.source_ref)) }));
    const { data: existing } = await db.from('nrs_opportunities').select('id,source_ref').eq('objective_id', objectiveId)
      .in('source_ref', candidates.map((c) => c.source_ref));
    const existingRefs = new Map((existing || []).map((r: { id: string; source_ref: string }) => [r.source_ref, r.id]));
    const row = (x: typeof scored[number]) => ({
      name: x.c.name, website: x.c.website, phone: x.c.phone, address: x.c.address,
      website_status: x.v?.status ?? null, website_verified: Boolean(x.v?.ok),
      evidence_id: fetchEvByRef.get(x.c.source_ref) ?? recordIds[x.i], score: x.score, score_reasons: x.reasons, updated_at: new Date().toISOString(),
    });
    const fresh = scored.filter((x) => !existingRefs.has(x.c.source_ref));
    if (fresh.length) {
      const { error } = await db.from('nrs_opportunities').insert(fresh.map((x) => ({ workspace_id: ws, objective_id: objectiveId,
        first_run_id: runId, source: 'openstreetmap', source_ref: x.c.source_ref, ...row(x) })));
      if (error) throw new Error('opportunity write failed: ' + error.message);
    }
    for (const x of scored.filter((s) => existingRefs.has(s.c.source_ref))) {
      await db.from('nrs_opportunities').update(row(x)).eq('id', existingRefs.get(x.c.source_ref)!);
    }

    // 5. Draft outreach for the strongest verified prospects into the approval queue.
    const { data: top } = await db.from('nrs_opportunities').select('id,name,status').eq('objective_id', objectiveId)
      .eq('website_verified', true).eq('status', 'new').order('score', { ascending: false }).limit(LIMITS.approvals);
    let drafted = 0;
    for (const op of (top || []) as { id: string; name: string }[]) {
      const d = draftOutreach(op.name, icp.industry, icp.city, String(claim.offer));
      const { data: ins } = await db.from('nrs_approvals').upsert({ workspace_id: ws, objective_id: objectiveId, opportunity_id: op.id,
        run_id: runId, action_kind: 'outreach_draft', payload: { ...d, channel: 'email', send_mode: 'manual_by_customer',
          note: 'Approving records your decision. NiteRun Services does not send this message.' } },
        { onConflict: 'opportunity_id,action_kind', ignoreDuplicates: true }).select('id');
      if (ins && ins.length) drafted++;
    }
    await audit('approvals.drafted', `${drafted} outreach drafts awaiting approval`, { drafted });

    const summary = { source: 'openstreetmap', endpoint, market: place.display_name, found: total, kept: candidates.length,
      new_opportunities: fresh.length, websites_checked: checks.length, verified, approvals_created: drafted };
    await finish(true, summary, null);
    return reply({ ok: true, run_id: runId, summary }, 200, origin);
  } catch (e) {
    const msg = (e as Error).message || 'unknown error';
    await finish(false, {}, msg);
    return reply({ ok: false, run_id: runId, error: msg }, 200, origin);
  }
});
