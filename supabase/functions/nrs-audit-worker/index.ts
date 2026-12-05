// NiteRun Services: Production department, website audit (production.website_audit_v1).
// The caller must be an owner/admin of the order's workspace (checked server-side).
// Fetches only the public homepage, robots.txt and sitemap.xml, SSRF-guarded.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.83.0';
import { safeWebsiteUrl } from './url-guard.ts';
import { analyze, recommend, pitch, qaReport, type FetchFacts } from './audit-logic.ts';

const ALLOWED = new Set(['https://niterunservices.com', 'https://www.niterunservices.com', 'http://127.0.0.1:8778', 'http://localhost:8778']);
const UA = 'NiteRunServices-Audit/1.0 (+https://niterunservices.com)';
const headers = (o: string | null) => {
  const h: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (o && ALLOWED.has(o)) Object.assign(h, { 'access-control-allow-origin': o, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', vary: 'Origin' });
  return h;
};
const reply = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), { status: s, headers: headers(o) });

async function timed(url: string, init: RequestInit, ms: number) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); }
}
async function readCapped(res: Response, max: number) {
  if (!res.body) return new Uint8Array();
  const r = res.body.getReader(); const parts: Uint8Array[] = []; let n = 0;
  while (n < max) { const { done, value } = await r.read(); if (done || !value) break; parts.push(value); n += value.length; }
  try { await r.cancel(); } catch { /* */ }
  const out = new Uint8Array(Math.min(n, max)); let o = 0;
  for (const p of parts) { const k = Math.min(p.length, out.length - o); out.set(p.subarray(0, k), o); o += k; if (o >= out.length) break; }
  return out;
}
async function follow(start: URL, max = 4): Promise<{ res: Response | null; url: URL | null; error?: string; ms: number }> {
  let u: URL | null = start; const t0 = Date.now();
  for (let i = 0; i <= max && u; i++) {
    let res: Response;
    try { res = await timed(u.toString(), { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,*/*;q=0.5' } }, 10000); }
    catch (e) { return { res: null, url: u, error: (e as Error).name === 'AbortError' ? 'timeout' : 'network_error', ms: Date.now() - t0 }; }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { try { await res.body?.cancel(); } catch { /* */ }
      u = safeWebsiteUrl(new URL(loc, u).toString()); if (!u) return { res: null, url: null, error: 'unsafe_redirect', ms: Date.now() - t0 }; continue; }
    return { res, url: u, ms: Date.now() - t0 };
  }
  return { res: null, url: u, error: 'too_many_redirects', ms: Date.now() - t0 };
}
async function statusOf(url: string): Promise<number | null> {
  try { const r = await timed(url, { redirect: 'follow', headers: { 'user-agent': UA } }, 6000); try { await r.body?.cancel(); } catch { /* */ } return r.status; } catch { return null; }
}
async function sha256(b: Uint8Array) { const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b)); return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join(''); }

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (origin && !ALLOWED.has(origin)) return reply({ error: 'origin not allowed' }, 403, null);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405, origin);
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  let body: { order_id?: string; as_user?: string } = {};
  try { body = await req.json(); } catch { return reply({ error: 'invalid json' }, 400, origin); }
  if (!/^[0-9a-f-]{36}$/i.test(String(body.order_id || ''))) return reply({ error: 'invalid order' }, 400, origin);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  // Two callers: a signed-in owner (JWT), or the AI executive acting under that owner's standing authorization.
  // Either way nrs_audit_claim re-checks that the user is still an owner/admin of the order's workspace.
  let userId: string | null = null;
  const execKey = req.headers.get('x-nrs-executive');
  if (execKey) {
    const { data: okKey } = await db.rpc('nrs_exec_verify_key', { p_key: execKey });
    if (okKey !== true || !/^[0-9a-f-]{36}$/i.test(String(body.as_user || ''))) return reply({ error: 'not authorized' }, 401, origin);
    userId = String(body.as_user);
  } else {
    const { data: u, error: ue } = await db.auth.getUser(jwt);
    if (ue || !u?.user) return reply({ error: 'sign in required' }, 401, origin);
    userId = u.user.id;
  }
  const { data: claim, error: ce } = await db.rpc('nrs_audit_claim', { p_order: body.order_id, p_user: userId });
  if (ce) return reply({ error: 'claim failed' }, 500, origin);
  if (!claim?.claimed) return reply({ claimed: false, reason: claim?.reason }, 409, origin);
  const finish = (ok: boolean, score: number, report: unknown, sha: string | null, err: string | null) =>
    db.rpc('nrs_audit_finish', { p_order: claim.order_id, p_ok: ok, p_score: score, p_report: report, p_sha: sha, p_error: err });
  try {
    const start = safeWebsiteUrl(claim.url);
    if (!start) { await finish(false, 0, {}, null, 'The website address is invalid or not allowed.'); return reply({ ok: false, error: 'invalid url' }, 200, origin); }
    const main = await follow(start);
    let html = ''; let bytes = new Uint8Array();
    if (main.res) { bytes = await readCapped(main.res, 2_000_000); html = new TextDecoder('utf-8', { fatal: false }).decode(bytes); }
    const final = main.url;
    let httpRedirect: boolean | null = null; let robots: number | null = null; let sitemap: number | null = null;
    if (final && main.res && main.res.ok) {
      const origin2 = `${final.protocol}//${final.host}`;
      [robots, sitemap] = await Promise.all([statusOf(origin2 + '/robots.txt'), statusOf(origin2 + '/sitemap.xml')]);
      if (final.protocol === 'https:') {
        const plain = await follow(new URL('http://' + final.host + '/'), 3);
        httpRedirect = Boolean(plain.url && plain.url.protocol === 'https:' && plain.res && plain.res.ok);
        try { await plain.res?.body?.cancel(); } catch { /* */ }
      }
    }
    const facts: FetchFacts = { requested_url: start.toString(), final_url: final ? final.toString() : null, status: main.res ? main.res.status : null,
      ms: main.ms, bytes: bytes.length, html, http_redirects_to_https: httpRedirect, robots_status: robots, sitemap_status: sitemap, error: main.error };
    const result = analyze(facts);
    const recs = recommend(result.findings);
    const draft = pitch(claim.client_name, claim.agency_name, result.findings, result.score);
    const sha = bytes.length ? await sha256(bytes) : null;
    const report = { version: 'website_audit_v1', client_name: claim.client_name, prepared_by: claim.agency_name, url: facts.requested_url,
      audited_at: new Date().toISOString(), score: result.score, facts: result.facts, findings: result.findings, recommendations: recs, pitch: draft,
      method: 'Automated checks of the public homepage, robots.txt and sitemap.xml. No login areas were accessed.' };
    // Quality assurance: nothing is delivered unless every check passes.
    const qa = qaReport(report);
    if (!qa.passed) {
      const failed = qa.checks.filter((c) => !c.ok).map((c) => c.id).join(', ');
      await finish(false, 0, {}, null, 'Quality assurance blocked delivery: ' + failed);
      return reply({ ok: false, error: 'qa_failed', failed }, 200, origin);
    }
    const deliverable = await finish(true, result.score, { ...report, qa }, sha, null);
    // Sales department: refresh the pending outreach draft for this prospect with the audit's real findings.
    if (claim.opportunity_id) {
      const { data: op } = await db.from('nrs_opportunities').select('id,objective_id,first_run_id').eq('id', claim.opportunity_id).single();
      if (op) {
        const payload = { ...draft, channel: 'email', send_mode: 'manual_by_customer', audit_order_id: claim.order_id, audit_score: result.score,
          note: 'Based on a verified website audit. Approving records your decision; NiteRun Services does not send this message.' };
        const { data: existing } = await db.from('nrs_approvals').select('id,status').eq('opportunity_id', op.id).eq('action_kind', 'outreach_draft').maybeSingle();
        if (!existing) await db.from('nrs_approvals').insert({ workspace_id: claim.workspace_id, objective_id: op.objective_id, opportunity_id: op.id,
          run_id: op.first_run_id, action_kind: 'outreach_draft', payload });
        else if (existing.status === 'pending') await db.from('nrs_approvals').update({ payload }).eq('id', existing.id);
      }
    }
    return reply({ ok: true, order_id: claim.order_id, deliverable_id: deliverable.data, score: result.score }, 200, origin);
  } catch (e) {
    const msg = (e as Error).message || 'unknown error';
    await finish(false, 0, {}, null, msg);
    return reply({ ok: false, error: msg }, 200, origin);
  }
});
