// Pure helpers for the AI executive worker. No network access; shared with Node unit tests.

export type ModelConfig = { provider: 'anthropic'; model: string; inCentsPerMTok: number; outCentsPerMTok: number };

// Model selection: one configured model, with prices supplied as configuration so cost tracking
// never depends on a hard-coded guess. Missing key => not configured (honest skip, no fake output).
export function modelConfig(env: (k: string) => string | undefined): ModelConfig | null {
  if (!env('ANTHROPIC_API_KEY')) return null;
  const num = (k: string, d: number) => { const v = Number(env(k)); return Number.isFinite(v) && v > 0 ? v : d; };
  return { provider: 'anthropic', model: env('NRS_MODEL') || 'claude-haiku-5-5',
    inCentsPerMTok: num('NRS_MODEL_IN_CENTS_PER_MTOK', 100), outCentsPerMTok: num('NRS_MODEL_OUT_CENTS_PER_MTOK', 500) };
}

export function costCents(cfg: ModelConfig, inTok: number, outTok: number): number {
  return Math.ceil((inTok * cfg.inCentsPerMTok + outTok * cfg.outCentsPerMTok) / 1_000_000);
}

// Budget guard: refuse when the worst case for this call would exceed the monthly budget.
export function withinBudget(cfg: ModelConfig, budgetCents: number, spentCents: number, maxIn = 3000, maxOut = 700): boolean {
  return spentCents + costCents(cfg, maxIn, maxOut) <= budgetCents;
}

type Finding = { severity?: string; title?: string; impact?: string; fix?: string };
export type DraftContext = { business: string; website: string | null; brand: string | null; audit_score: number | null;
  findings: Finding[]; lessons: string[]; draft: { subject?: string; body?: string } };

export function personalizePrompt(c: DraftContext): string {
  const issues = (c.findings || []).filter((f) => f.severity && f.severity !== 'pass').slice(0, 4)
    .map((f) => `- ${f.title}: ${f.impact} Fix: ${f.fix}`).join('\n') || '- (no audit yet; do not invent problems)';
  return [
    `Rewrite a short first-contact email from ${c.brand || 'a local digital agency'} to ${c.business}${c.website ? ' (' + c.website + ')' : ''}.`,
    c.audit_score != null ? `A real automated website audit scored their site ${c.audit_score}/100. Verified findings:\n${issues}` : 'No audit has been run. Do not claim any specific website problems.',
    c.lessons.length ? `Lessons from this business's past outcomes:\n${c.lessons.map((l) => '- ' + l).join('\n')}` : '',
    `Current draft subject: ${c.draft.subject || ''}\nCurrent draft body:\n${c.draft.body || ''}`,
    'Rules: under 130 words; plain and specific; mention at most two verified findings; no prices, guarantees, statistics or claims not in the findings; no urgency tricks; end by asking if they want the full report; keep the [Your name] placeholder.',
    'Reply with JSON only: {"subject": "...", "body": "..."}',
  ].filter(Boolean).join('\n\n');
}

// Validate model output before it can reach the approval queue.
export function parseDraft(text: string, c: DraftContext): { subject: string; body: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: { subject?: unknown; body?: unknown };
  try { j = JSON.parse(m[0]); } catch { return null; }
  const subject = typeof j.subject === 'string' ? j.subject.trim() : '';
  const body = typeof j.body === 'string' ? j.body.trim() : '';
  if (subject.length < 5 || subject.length > 120 || body.length < 60 || body.length > 1500) return null;
  if (/\$\s?\d|guarantee|100%|#1\b/i.test(subject + ' ' + body)) return null;
  if (c.audit_score == null && /\b\d{1,3}\s?\/\s?100\b/.test(body)) return null;
  return { subject, body };
}

export function backoffMinutes(attempt: number): number { return 5 * 2 ** Math.max(0, attempt); }
