// NiteRun Services: AI Executive worker.
// Invoked by pg_net from the database scheduler (nrs_executive_tick, every 10 minutes) with a dispatch key
// whose SHA-256 is stored in nrs_runtime_keys. Runs with the browser closed. Each task is leased, idempotent,
// retried with exponential backoff, re-checked against the owner's standing authorization, and audited.
// It never sends messages, never moves money and never acts outside the authorized scopes.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.83.0';
import { modelConfig, costCents, withinBudget, personalizePrompt, parseDraft, type DraftContext } from './exec-logic.ts';

const BASE = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });

async function callFn(name: string, body: unknown, headers: Record<string, string> = {}, ms = 110_000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(`${BASE}/functions/v1/${name}`, { method: 'POST', signal: c.signal,
      // The research worker sits behind the platform JWT gate; the anon key satisfies the gate. Its own claim token is the real authorization.
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ANON, apikey: ANON, ...headers }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, body: j as Record<string, unknown> };
  } finally { clearTimeout(t); }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const key = req.headers.get('x-nrs-executive') || '';
  const db = createClient(BASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: okKey } = await db.rpc('nrs_exec_verify_key', { p_key: key });
  if (okKey !== true) return json({ error: 'not authorized' }, 401);
  let body: { task_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'invalid json' }, 400); }
  const taskId = String(body.task_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return json({ error: 'invalid task' }, 400);

  const { data: loaded, error: le } = await db.rpc('nrs_exec_load', { p_task: taskId });
  if (le) return json({ error: 'load failed' }, 500);
  if (!loaded?.ok) return json({ skipped: loaded?.reason });
  const task = loaded.task as { id: string; workspace_id: string; kind: string; payload: Record<string, string>; attempts: number };
  const grantedBy = loaded.granted_by as string | null;
  const finish = (ok: boolean, result: Record<string, unknown>, err: string | null) =>
    db.rpc('nrs_exec_finish', { p_task: task.id, p_ok: ok, p_result: result, p_error: err });
  const memo = (kind: string, content: string, data: Record<string, unknown> = {}) =>
    db.from('nrs_executive_memory').insert({ workspace_id: task.workspace_id, kind, content: content.slice(0, 1000), source: 'task:' + task.id, data });

  try {
    let result: Record<string, unknown> = {};
    switch (task.kind) {
      case 'research.discover': {
        const { data: run } = await db.rpc('nrs_exec_request_run', { p_task: task.id, p_objective: task.payload.objective_id });
        if (!run?.ok) { result = { skipped: run?.reason }; break; }
        if (run.already) { result = { run_id: run.run_id, already: run.already }; break; }
        const r = await callFn('nrs-research-worker', { run_id: run.run_id, claim_token: run.claim_token });
        if (r.body.ok !== true) throw new Error('discovery failed: ' + String(r.body.error || r.body.reason || r.status));
        result = { run_id: run.run_id, summary: r.body.summary };
        const s = (r.body.summary || {}) as Record<string, number>;
        await memo('fact', `Discovery run kept ${s.kept ?? 0} businesses, ${s.verified ?? 0} verified websites, ${s.approvals_created ?? 0} drafts.`, { run_id: run.run_id });
        break;
      }
      case 'production.audit': {
        const { data: o } = await db.rpc('nrs_exec_audit_order', { p_task: task.id, p_opportunity: task.payload.opportunity_id });
        if (!o?.ok) { result = { skipped: o?.reason }; break; }
        const { data: ord } = await db.from('nrs_orders').select('status').eq('id', o.order_id).single();
        if (ord?.status === 'delivered') { result = { order_id: o.order_id, already: 'delivered' }; break; }
        const r = await callFn('nrs-audit-worker', { order_id: o.order_id, as_user: grantedBy }, { 'x-nrs-executive': key });
        if (r.body.ok !== true) throw new Error('audit failed: ' + String(r.body.error || r.body.reason || r.status));
        result = { order_id: o.order_id, score: r.body.score };
        break;
      }
      case 'production.fulfill_order': {
        const { data: f } = await db.rpc('nrs_exec_fulfill_order', { p_task: task.id });
        if (!f?.ok) throw new Error('order not found');
        if (f.item_id !== 'website-audit') { result = { order_id: f.order_id, fulfilled_by: 'operator' }; break; }
        if (f.status !== 'delivered') {
          const { data: ord } = await db.from('nrs_orders').select('created_by').eq('id', f.order_id).single();
          const r = await callFn('nrs-audit-worker', { order_id: f.order_id, as_user: ord?.created_by }, { 'x-nrs-executive': key });
          if (r.body.ok !== true) throw new Error('fulfillment failed: ' + String(r.body.error || r.body.reason || r.status));
          result = { order_id: f.order_id, score: r.body.score };
        } else result = { order_id: f.order_id, already: 'delivered' };
        await db.rpc('nrs_exec_after_fulfill', { p_task: task.id });
        break;
      }
      case 'intelligence.proposals': {
        const { data: n, error } = await db.rpc('nrs_exec_proposals', { p_task: task.id });
        if (error) throw new Error('review failed: ' + error.message);
        result = { proposals: n };
        break;
      }
      case 'sales.personalize': {
        const approvalId = task.payload.approval_id;
        const { data: ctx } = await db.rpc('nrs_exec_context', { p_task: task.id, p_approval: approvalId });
        if (!ctx || ctx.status !== 'pending') { result = { skipped: 'draft_not_pending' }; break; }
        const cfg = modelConfig((k) => Deno.env.get(k));
        const log = (status: string, inT = 0, outT = 0, cost = 0) => db.rpc('nrs_exec_ai_log', { p_ws: task.workspace_id, p_task: task.id,
          p_provider: cfg?.provider || 'none', p_model: cfg?.model || 'none', p_purpose: 'sales.personalize', p_in: inT, p_out: outT, p_cost: cost, p_status: status });
        if (!cfg) {
          await log('not_configured');
          await db.rpc('nrs_exec_set_draft', { p_task: task.id, p_approval: approvalId, p_subject: null, p_body: null, p_meta: { status: 'model_not_configured' } });
          result = { skipped: 'model_not_configured' }; break;
        }
        if (!withinBudget(cfg, Number(loaded.ai_budget_cents), Number(loaded.ai_spent_cents))) {
          await log('refused_budget');
          result = { skipped: 'ai_budget_exhausted' }; break;
        }
        const c: DraftContext = { business: ctx.business, website: ctx.website, brand: ctx.brand, audit_score: ctx.audit_score,
          findings: ctx.findings || [], lessons: ctx.lessons || [], draft: ctx.draft || {} };
        const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 45_000);
        let r: Response;
        try {
          r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ac.signal,
            headers: { 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model: cfg.model, max_tokens: 700, messages: [{ role: 'user', content: personalizePrompt(c) }] }) });
        } finally { clearTimeout(tm); }
        const j = await r.json().catch(() => ({}));
        const inT = Number(j?.usage?.input_tokens || 0); const outT = Number(j?.usage?.output_tokens || 0);
        const cost = costCents(cfg, inT, outT);
        if (!r.ok) { await log('error', inT, outT, cost); throw new Error('model call failed: HTTP ' + r.status); }
        await log('ok', inT, outT, cost);
        const text = (j?.content || []).map((b: { text?: string }) => b.text || '').join('');
        const d = parseDraft(text, c);
        if (!d) {
          await db.rpc('nrs_exec_set_draft', { p_task: task.id, p_approval: approvalId, p_subject: null, p_body: null, p_meta: { status: 'rejected_by_validator', model: cfg.model } });
          result = { skipped: 'output_failed_validation', cost_cents: cost }; break;
        }
        await db.rpc('nrs_exec_set_draft', { p_task: task.id, p_approval: approvalId, p_subject: d.subject, p_body: d.body,
          p_meta: { status: 'personalized', model: cfg.model, at: new Date().toISOString() } });
        result = { personalized: true, model: cfg.model, cost_cents: cost };
        break;
      }
      default:
        throw new Error('unsupported task kind ' + task.kind);
    }
    await finish(true, result, null);
    return json({ ok: true, task_id: task.id, result });
  } catch (e) {
    const msg = ((e as Error).message || 'unknown error').slice(0, 500);
    await finish(false, {}, msg);
    if (task.attempts >= 3) await memo('lesson', `Task ${task.kind} failed after ${task.attempts} attempts: ${msg}`);
    return json({ ok: false, task_id: task.id, error: msg });
  }
});
