// Pure website-audit analysis. No network access; the worker passes fetched facts in.
// Shared with Node unit tests (node --experimental-strip-types).

export type FetchFacts = {
  requested_url: string; final_url: string | null; status: number | null; ms: number | null; bytes: number;
  html: string; http_redirects_to_https: boolean | null; robots_status: number | null; sitemap_status: number | null; error?: string;
};
export type Finding = { id: string; area: string; severity: 'critical' | 'high' | 'medium' | 'low' | 'pass'; title: string; detail: string; impact: string; fix: string; weight: number };

const count = (re: RegExp, s: string) => (s.match(re) || []).length;
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };
export function metaContent(html: string, key: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const t of tags) { const n = (attr(t, 'name') || attr(t, 'property') || '').toLowerCase(); if (n === key) return (attr(t, 'content') || '').trim(); }
  return null;
}
export function titleOf(html: string): string { const m = html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; }

export function analyze(f: FetchFacts, now = new Date()): { score: number; findings: Finding[]; facts: Record<string, unknown> } {
  const F: Finding[] = [];
  const add = (x: Finding) => F.push(x);
  if (!f.status || f.status >= 400 || f.error) {
    add({ id: 'site_unreachable', area: 'Availability', severity: 'critical', weight: 100, title: 'The website did not load',
      detail: f.error ? `The request failed (${f.error}).` : `The server answered with HTTP ${f.status}.`,
      impact: 'Visitors and search engines cannot reach the business online.', fix: 'Restore hosting or the domain, then re-run the audit.' });
    return { score: 0, findings: F, facts: { status: f.status, error: f.error ?? null } };
  }
  const html = f.html; const lower = html.toLowerCase();
  const https = !!f.final_url && f.final_url.startsWith('https://');
  add(https ? { id: 'https', area: 'Security', severity: 'pass', weight: 0, title: 'Secure connection (HTTPS)', detail: 'The site loads over HTTPS.', impact: '', fix: '' }
    : { id: 'https', area: 'Security', severity: 'critical', weight: 22, title: 'No secure connection (HTTPS)', detail: 'The site loads over plain HTTP.',
      impact: 'Browsers label the site "Not secure", which drives visitors away and hurts search ranking.', fix: 'Install a free TLS certificate and redirect all traffic to HTTPS.' });
  if (https && f.http_redirects_to_https === false) add({ id: 'http_redirect', area: 'Security', severity: 'medium', weight: 5, title: 'HTTP does not redirect to HTTPS',
    detail: 'The insecure address does not forward to the secure one.', impact: 'Some visitors and links still reach the insecure version.', fix: 'Add a permanent redirect from http:// to https://.' });
  if (f.ms != null) {
    if (f.ms > 4000) add({ id: 'speed', area: 'Speed', severity: 'high', weight: 12, title: `Slow first response (${(f.ms / 1000).toFixed(1)}s)`, detail: 'The homepage took over 4 seconds to respond.',
      impact: 'Slow sites lose a large share of mobile visitors before the page appears.', fix: 'Use faster hosting or caching and reduce server work on the homepage.' });
    else if (f.ms > 2000) add({ id: 'speed', area: 'Speed', severity: 'medium', weight: 6, title: `Sluggish first response (${(f.ms / 1000).toFixed(1)}s)`, detail: 'The homepage took over 2 seconds to respond.',
      impact: 'Visitors on phones notice delays over 2 seconds.', fix: 'Enable caching and a CDN.' });
    else add({ id: 'speed', area: 'Speed', severity: 'pass', weight: 0, title: `Fast first response (${(f.ms / 1000).toFixed(1)}s)`, detail: '', impact: '', fix: '' });
  }
  if (f.bytes > 1_500_000) add({ id: 'weight', area: 'Speed', severity: 'medium', weight: 5, title: 'Heavy homepage HTML', detail: `The HTML alone is about ${Math.round(f.bytes / 1000)} KB.`,
    impact: 'Large pages load slowly on mobile data.', fix: 'Remove unused scripts and inline content.' });
  const viewport = metaContent(html, 'viewport');
  add(viewport ? { id: 'mobile', area: 'Mobile', severity: 'pass', weight: 0, title: 'Mobile viewport set', detail: '', impact: '', fix: '' }
    : { id: 'mobile', area: 'Mobile', severity: 'high', weight: 15, title: 'Not set up for phones', detail: 'No mobile viewport tag was found.',
      impact: 'On phones the page renders zoomed out and hard to use; most local searches happen on phones.', fix: 'Use a responsive layout with a viewport meta tag.' });
  const title = titleOf(html);
  if (!title) add({ id: 'title', area: 'Search', severity: 'high', weight: 10, title: 'Missing page title', detail: 'The homepage has no <title>.', impact: 'Search results show a generic or empty headline.', fix: 'Add a title with the business name, service and city.' });
  else if (title.length < 10 || title.length > 65) add({ id: 'title', area: 'Search', severity: 'low', weight: 3, title: 'Page title length is off', detail: `"${title.slice(0, 80)}" is ${title.length} characters.`,
    impact: 'Titles that are too short or long are truncated or unhelpful in search results.', fix: 'Aim for 10–60 characters: name, service, city.' });
  else add({ id: 'title', area: 'Search', severity: 'pass', weight: 0, title: 'Page title present', detail: title, impact: '', fix: '' });
  const desc = metaContent(html, 'description');
  if (!desc) add({ id: 'description', area: 'Search', severity: 'medium', weight: 7, title: 'Missing search description', detail: 'No meta description was found.',
    impact: 'Search engines pick random text for the snippet under the link.', fix: 'Write a 120–160 character description of what the business offers and where.' });
  else add({ id: 'description', area: 'Search', severity: 'pass', weight: 0, title: 'Search description present', detail: desc.slice(0, 160), impact: '', fix: '' });
  const h1 = count(/<h1\b/gi, html);
  if (h1 === 0) add({ id: 'h1', area: 'Search', severity: 'medium', weight: 5, title: 'No main heading', detail: 'The homepage has no H1 heading.', impact: 'Search engines and screen readers cannot tell what the page is about.', fix: 'Add one clear H1 naming the main service.' });
  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  const noAlt = imgs.filter((t) => attr(t, 'alt') == null).length;
  if (imgs.length && noAlt / imgs.length > 0.3) add({ id: 'alt', area: 'Accessibility', severity: 'low', weight: 4, title: `${noAlt} of ${imgs.length} images have no description`,
    detail: 'Images are missing alt text.', impact: 'Hurts accessibility and image search visibility.', fix: 'Add short alt text describing each image.' });
  const hasPhone = /href\s*=\s*["']tel:/i.test(html) || /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(html.replace(/<[^>]+>/g, ' '));
  if (!hasPhone) add({ id: 'phone', area: 'Conversion', severity: 'high', weight: 10, title: 'No phone number on the homepage', detail: 'No visible phone number or tap-to-call link was found.',
    impact: 'Local customers who want to call cannot do it from the first page they see.', fix: 'Show the phone number in the header with a tap-to-call link.' });
  else if (!/href\s*=\s*["']tel:/i.test(html)) add({ id: 'tap_to_call', area: 'Conversion', severity: 'low', weight: 3, title: 'Phone number is not tap-to-call',
    detail: 'A number appears but is not a clickable tel: link.', impact: 'Phone visitors must copy the number by hand.', fix: 'Wrap the number in a tel: link.' });
  const contact = /href\s*=\s*["'][^"']*contact/i.test(html) || /<form\b/i.test(html) || /href\s*=\s*["']mailto:/i.test(html) || /book|schedule|appointment|quote/i.test(lower);
  if (!contact) add({ id: 'contact', area: 'Conversion', severity: 'high', weight: 10, title: 'No clear way to get in touch or book', detail: 'No contact form, booking link, email link or contact page link was found on the homepage.',
    impact: 'Interested visitors leave without becoming leads.', fix: 'Add a visible "Contact" or "Book now" button above the fold.' });
  const og = metaContent(html, 'og:title') || metaContent(html, 'og:image');
  if (!og) add({ id: 'social', area: 'Search', severity: 'low', weight: 2, title: 'No social sharing preview', detail: 'Open Graph tags are missing.', impact: 'Links shared on social media and texts show no image or title.', fix: 'Add og:title, og:description and og:image tags.' });
  if (https) { const mixed = count(/\b(src|href)\s*=\s*["']http:\/\/(?!localhost)[^"']+\.(js|css|png|jpe?g|gif|webp|svg)/gi, html);
    if (mixed) add({ id: 'mixed', area: 'Security', severity: 'medium', weight: 5, title: `${mixed} insecure resource link(s)`, detail: 'The secure page loads files over plain HTTP.', impact: 'Browsers may block them or show security warnings.', fix: 'Load every asset over https://.' }); }
  const years = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1])).filter((y) => y > 1990);
  if (years.length && Math.max(...years) < now.getFullYear() - 1) add({ id: 'stale', area: 'Trust', severity: 'low', weight: 4, title: `Footer says © ${Math.max(...years)}`,
    detail: 'The copyright year is out of date.', impact: 'Visitors may assume the business is inactive.', fix: 'Update the footer year (or make it automatic).' });
  if (f.robots_status != null && f.robots_status >= 400) add({ id: 'robots', area: 'Search', severity: 'low', weight: 2, title: 'No robots.txt', detail: `robots.txt returned HTTP ${f.robots_status}.`, impact: 'Minor: search crawlers get no guidance.', fix: 'Add a simple robots.txt pointing to the sitemap.' });
  if (f.sitemap_status != null && f.sitemap_status >= 400) add({ id: 'sitemap', area: 'Search', severity: 'low', weight: 3, title: 'No sitemap.xml', detail: `sitemap.xml returned HTTP ${f.sitemap_status}.`, impact: 'Search engines may miss pages.', fix: 'Publish a sitemap.xml and submit it to Google Search Console.' });
  const generator = metaContent(html, 'generator');
  const penalty = F.reduce((s, x) => s + x.weight, 0);
  const order = { critical: 0, high: 1, medium: 2, low: 3, pass: 4 } as const;
  F.sort((a, b) => order[a.severity] - order[b.severity] || b.weight - a.weight);
  return { score: Math.max(0, Math.min(100, 100 - penalty)), findings: F,
    facts: { status: f.status, final_url: f.final_url, https, response_ms: f.ms, html_bytes: f.bytes, title, generator: generator || null, images: imgs.length } };
}

export function recommend(findings: Finding[]): { item: string; reason: string }[] {
  const ids = new Set(findings.filter((f) => f.severity !== 'pass').map((f) => f.id));
  const out: { item: string; reason: string }[] = [];
  if (ids.has('site_unreachable') || ids.has('mobile') || (ids.has('https') && ids.has('contact'))) out.push({ item: 'business-website', reason: 'Core problems (mobile, security or contact paths) are easier to fix with a rebuilt site.' });
  else if (ids.has('contact') || ids.has('phone')) out.push({ item: 'landing-page', reason: 'A focused landing page with clear calls and booking would capture more leads.' });
  if (ids.has('https') || ids.has('speed') || ids.has('stale') || ids.has('mixed')) out.push({ item: 'website-maintenance', reason: 'Ongoing maintenance keeps security, speed and content current.' });
  if (ids.has('description') || ids.has('title') || ids.has('h1') || ids.has('sitemap')) out.push({ item: 'content-production', reason: 'Search basics and fresh content help the business get found.' });
  return out.slice(0, 3);
}

export function pitch(client: string, agency: string, findings: Finding[], score: number) {
  const top = findings.filter((f) => f.severity !== 'pass').slice(0, 2);
  const lines = top.map((f) => `• ${f.title}: ${f.impact}`).join('\n');
  return {
    subject: `${client}: ${top.length ? top.length + ' quick fixes for your website' : 'your website check'}`,
    body: `Hi ${client} team,\n\nI ran a quick check of your website. It scored ${score}/100.` +
      (top.length ? ` The two things I'd fix first:\n\n${lines}\n\n` : ' It is in good shape overall.\n\n') +
      `I put the full findings in a short report. Want me to send it over?\n\n[Your name]\n${agency}`,
  };
}

// Quality assurance gate. A report must pass every check before it is delivered.
export type QaResult = { passed: boolean; checked_at: string; checks: { id: string; ok: boolean; detail: string }[] };
export function qaReport(r: { client_name?: unknown; url?: unknown; score?: unknown; findings?: unknown; recommendations?: unknown; method?: unknown; facts?: unknown }, now = new Date()): QaResult {
  const findings = Array.isArray(r.findings) ? (r.findings as Finding[]) : [];
  const issues = findings.filter((f) => f.severity !== 'pass');
  const unreachable = findings.some((f) => f.id === 'site_unreachable');
  const checks = [
    { id: 'client_named', ok: typeof r.client_name === 'string' && r.client_name.trim().length > 0, detail: 'Report names the client.' },
    { id: 'subject_url', ok: typeof r.url === 'string' && /^https?:\/\//.test(r.url), detail: 'Report records the audited address.' },
    { id: 'score_range', ok: Number.isInteger(r.score) && (r.score as number) >= 0 && (r.score as number) <= 100, detail: 'Score is an integer from 0 to 100.' },
    { id: 'has_findings', ok: findings.length > 0, detail: 'At least one finding is recorded.' },
    { id: 'findings_actionable', ok: issues.every((f) => f.title && f.detail && f.impact.length > 10 && f.fix.length > 5), detail: 'Every problem states detail, impact and a fix.' },
    { id: 'coverage', ok: unreachable || findings.length >= 6, detail: 'A reachable site is checked across at least six areas.' },
    { id: 'score_consistent', ok: unreachable ? r.score === 0 : !(issues.some((f) => f.severity === 'critical') && (r.score as number) > 90), detail: 'Score agrees with the severity of findings.' },
    { id: 'method_disclosed', ok: typeof r.method === 'string' && r.method.length > 20, detail: 'Method and limits are disclosed.' },
    { id: 'recommendations', ok: Array.isArray(r.recommendations) && (r.recommendations as unknown[]).length <= 3, detail: 'Recommendations are present and capped at three.' },
  ];
  return { passed: checks.every((c) => c.ok), checked_at: now.toISOString(), checks };
}
