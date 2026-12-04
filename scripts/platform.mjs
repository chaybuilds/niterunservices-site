// NiteRun Services platform pages: marketplace, service pages, auth, dashboard and admin shells.
// Static HTML generated at build time. Service content comes from platform/service-definitions.json,
// the same file that seeds the nrs_service_definitions registry, so pages and database never disagree.
import {readFileSync} from 'node:fs';

export const DEFS=JSON.parse(readFileSync(new URL('../platform/service-definitions.json',import.meta.url),'utf8'));
export const SUPABASE={url:'https://vliouhmiaoxxdwlrrhnd.supabase.co',key:'sb_publishable_B3S06FwenV-lXWKhu129sw_NCKwK7la'};

const STATUS={
 staging_pilot:{label:'Free pilot · available now',short:'Pilot',cls:'st-live'},
 in_development:{label:'In development · not available yet',short:'In development',cls:'st-dev'},
 planned:{label:'Planned · not in development yet',short:'Planned',cls:'st-plan'}
};
const INDUSTRY_LABELS={restaurants:'Restaurants',cafes:'Cafes',dentists:'Dental practices',gyms:'Gyms & fitness',auto_repair:'Auto repair',
 hair_salons:'Hair salons',beauty:'Beauty businesses',real_estate:'Real estate offices',law_firms:'Law firms',accountants:'Accounting firms',
 insurance_agents:'Insurance agencies',hotels:'Hotels',veterinary:'Veterinary clinics',car_dealers:'Car dealerships',contractors:'Trades & contractors'};
const OUTCOME_LABELS={qualified_opportunities:'Qualified opportunities',qualified_conversations:'Qualified sales conversations',meetings_booked:'Meetings booked',
 authorized_supplier_agreement:'Authorized supplier agreement',qualified_sku:'Economically qualified SKU',compliant_listing:'Compliant listing',profitable_order:'Profitable completed order',
 buyer_requirement:'Genuine buyer requirement',qualified_supplier_options:'Qualified supplier options',completed_transaction:'Completed transaction with collected fee',
 matched_request:'Request matched to a qualified provider',fulfilled_service:'Fulfilled service',reconciled_fee:'Reconciled referral fee',
 approved_program:'Approved affiliate program',compliant_campaign:'Compliant published campaign',verified_commission:'Independently verified commission'};
const INTEGRATION_LABELS={amazon_sp_api:'Amazon Selling Partner API',affiliate_network:'Affiliate network account',gmail:'Gmail'};

export function platformKit({esc,href,icon}){
 const badge=a=>`<span class="st ${STATUS[a].cls}">${STATUS[a].short}</span>`;
 const nav=(depth)=>{
  const links=[['Services','services/'],['How it works','how-it-works/'],['Pricing','pricing/'],['Security','security/'],['Integrations','integrations/'],['About','about/']];
  const html=links.map(([t,r])=>`<a href="${href(depth,r)}">${t}</a>`).join('');
  return `<header class="header"><div class="header-inner wrap">
  <a class="wordmark" href="${href(depth)}" aria-label="NiteRun Services home"><span class="mark"><span>N</span></span><span class="brand-stack"><strong>NITERUN</strong><small>SERVICES</small></span></a>
  <nav class="nav-desktop" aria-label="Primary navigation">${html}</nav>
  <div class="nav-actions"><a class="nav-login" href="${href(depth,'login/')}">Log in</a><a class="nav-quote" href="${href(depth,'signup/')}">Start free pilot <span aria-hidden="true">↗</span></a>
  <details class="mobile-menu"><summary aria-label="Open navigation menu"><span></span><span></span><span></span></summary><nav aria-label="Mobile navigation">${html}<a href="${href(depth,'local/')}">Local home services</a><a href="${href(depth,'login/')}">Log in</a><a href="${href(depth,'signup/')}">Start free pilot</a></nav></details></div>
  </div></header>`;
 };
 const foot=(depth)=>`<footer class="footer"><div class="wrap footer-grid">
  <div class="footer-brand"><a class="wordmark" href="${href(depth)}"><span class="mark"><span>N</span></span><span class="brand-stack"><strong>NITERUN</strong><small>SERVICES</small></span></a><p>AI systems that perform authorized commercial work toward measurable outcomes, with every action, approval and piece of evidence on the record.</p></div>
  <div><h3>Platform</h3><a href="${href(depth,'services/')}">All services</a><a href="${href(depth,'how-it-works/')}">How it works</a><a href="${href(depth,'pricing/')}">Pricing</a><a href="${href(depth,'integrations/')}">Integrations</a><a href="${href(depth,'security/')}">Security</a></div>
  <div><h3>Company</h3><a href="${href(depth,'about/')}">About</a><a href="${href(depth,'support/')}">Support</a><a href="${href(depth,'local/')}">Local home services (NC)</a><a href="${href(depth,'legal/terms/')}">Terms</a><a href="${href(depth,'legal/privacy/')}">Privacy</a></div>
  </div><div class="wrap footer-bottom"><span>© ${new Date().getFullYear()} NiteRun Services · operated by NITE Run Delivery LLC.</span><span>No guaranteed earnings, results or returns. Forecasts are not revenue.</span></div></footer>`;
 const shell=({title,desc,route,depth,content,robots='index,follow',bodyClass='',scripts=[]})=>`<!doctype html><html lang="en"><head>
 <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="theme-color" content="#0b201b"><meta name="color-scheme" content="light">
 <title>${esc(title)} | NiteRun Services</title>
 <meta name="description" content="${esc(desc)}"><meta name="robots" content="${robots}">
 <link rel="canonical" href="https://niterunservices.com${route}">
 <meta property="og:type" content="website"><meta property="og:title" content="${esc(title)} | NiteRun Services"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="https://niterunservices.com${route}">
 <link rel="icon" href="${href(depth,'assets/favicon.svg')}" type="image/svg+xml">
 <link rel="stylesheet" href="${href(depth,'assets/site.css')}"><link rel="stylesheet" href="${href(depth,'assets/platform.css')}">
 ${scripts.map(s=>`<script defer src="${href(depth,'assets/'+s)}"></script>`).join('')}
 </head><body class="platform ${bodyClass}">
 <a class="skip-link" href="#content">Skip to content</a>${nav(depth)}
 <main id="content" tabindex="-1">${content}</main>${foot(depth)}
 </body></html>`;
 const hero=(eyebrow,h1,lead,actions='',art='')=>`<section class="route-hero p-hero"><div class="wrap route-hero-inner"><div class="route-copy"><span class="eyebrow"><span class="eyebrow-rule"></span> ${eyebrow}</span><h1>${h1}</h1><p>${lead}</p>${actions}</div>${art}</div></section>`;
 const card=(d,depth)=>`<a class="svc-card" href="${href(depth,'services/'+d.slug+'/')}"><div class="svc-top">${badge(d.availability)}<span class="svc-num">v${d.version}</span></div>
  <h3>${esc(d.name)}</h3><p>${esc(d.tagline)}</p><span class="svc-link">${d.availability==='staging_pilot'?'Start the pilot':'See details'} ${icon('arrow',18)}</span></a>`;
 const list=items=>'<ul class="ticks">'+items.map(x=>`<li>${icon('check',16)}<span>${esc(x)}</span></li>`).join('')+'</ul>';
 return {shell,hero,card,list,badge,STATUS,INDUSTRY_LABELS,OUTCOME_LABELS,INTEGRATION_LABELS};
}

export function platformPages(kit,{href,esc,icon}){
 const {shell,hero,card,list,badge,STATUS,OUTCOME_LABELS,INTEGRATION_LABELS}=kit;
 const pages=[];
 const add=(path,o)=>pages.push([path,shell(o)]);
 const live=DEFS.find(d=>d.availability==='staging_pilot');

 add('index.html',{title:'AI that does the work of building and operating your business',route:'/',depth:0,bodyClass:'home',
  desc:'Choose a commercial service, connect your tools, set measurable objectives and let AI systems perform authorized work toward real outcomes.',
  content:`<section class="hero p-home-hero"><div class="wrap hero-layout">
   <div class="hero-copy"><div class="eyebrow"><span class="eyebrow-rule"></span> NITERUN SERVICES · COMMERCIAL AI SYSTEMS</div>
   <h1 id="hero-title">AI that does the work of <em>building and operating</em> your business.</h1>
   <p class="hero-lead">Choose a commercial service, connect your tools, establish your objectives and let intelligent systems perform authorized work toward measurable outcomes.</p>
   <div class="hero-actions"><a class="btn btn-primary" href="signup/">Start the free pilot ${icon('arrow',19)}</a><a class="btn btn-outline" href="services/">Explore services</a></div>
   <div class="hero-details"><span>${icon('check',17)} Every action needs your authority</span><span>${icon('check',17)} Evidence for every result</span><span>${icon('check',17)} Pause or stop anytime</span></div></div>
   <div class="hero-art"><div class="console" aria-label="Example of the activity timeline layout" role="img">
    <div class="console-head"><span></span><span></span><span></span><b>ACTIVITY · EXAMPLE LAYOUT</b></div>
    <div class="console-row"><i class="dot g"></i><div><strong>Objective set</strong><small>3 qualified conversations · dental practices · Wilmington, NC</small></div></div>
    <div class="console-row"><i class="dot g"></i><div><strong>Market discovered</strong><small>Public business records stored as evidence</small></div></div>
    <div class="console-row"><i class="dot g"></i><div><strong>Websites verified</strong><small>HTTP status, title and fingerprint kept</small></div></div>
    <div class="console-row"><i class="dot y"></i><div><strong>Outreach drafted</strong><small>Waiting for your approval · nothing sent</small></div></div>
    <p class="console-note">Illustration of the dashboard layout. Not real activity.</p></div></div>
  </div><div class="hero-border wrap"><span>DISCOVER → QUALIFY → PLAN → AUTHORIZE → EXECUTE → VERIFY → LEARN</span><span>EST. 2026</span></div></section>
  <section class="section"><div class="wrap"><div class="section-heading"><div><div class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> THE SERVICES</div><h2>Five commercial systems.<br><i>One honest status board.</i></h2></div><p>Each service shows exactly where it stands. Only ${esc(live.name)} is available today, as a free pilot. The rest are labeled in development or planned until they can deliver.</p></div>
  <div class="svc-grid">${DEFS.map(d=>card(d,0)).join('')}</div></div></section>
  <section class="section section-how"><div class="wrap"><div class="section-heading"><div><div class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> HOW IT WORKS</div><h2>You set the objective.<br><i>You hold the authority.</i></h2></div><p>The system researches, prepares and executes only what you have authorized, then shows its evidence.</p></div>
  <div class="steps"><div><span class="step-num">01</span><h3>Pick a service</h3><p>Choose a commercial system and tell it about your business and offer.</p></div><div><span class="step-num">02</span><h3>Set a measurable objective</h3><p>A target, a market, a budget and the things it must never do.</p></div><div><span class="step-num">03</span><h3>Choose its authority</h3><p>Research only, or supervised execution where you approve every external action.</p></div><div><span class="step-num">04</span><h3>Watch the evidence</h3><p>Every step is logged: what happened, when, why, who authorized it and what proves it.</p></div></div></div></section>
  <section class="section section-values"><div class="wrap values"><div class="value-primary"><span class="overline">THE NITERUN STANDARD</span><h2>Proposed, executed, reported<br>and <em>verified</em> are different things.</h2></div>
  <div class="value-items"><div>${icon('shield',28)}<h3>No fabricated results.</h3><p>We never invent traffic, leads, reviews, conversions or revenue. Forecasts are labeled as forecasts.</p></div><div>${icon('check',28)}<h3>Your authority, on record.</h3><p>Consequential actions need explicit approval. No agent can raise its own permissions or budget.</p></div></div></div></section>
  <section class="section p-cta"><div class="wrap p-cta-inner"><div><h2>Start with one objective.</h2><p>The Customer Acquisition pilot is free while it is in pilot. No card, no contract.</p></div><a class="btn btn-primary" href="signup/">Create your workspace ${icon('arrow',19)}</a></div></section>
  <section class="section p-local"><div class="wrap p-local-inner">${icon('pin',22)}<p><strong>Looking for cleaning, detailing, washing or holiday lighting in North Carolina?</strong> Our local request service is <a href="local/">here</a>.</p></div></section>`});

 add('services/index.html',{title:'Commercial AI services',route:'/services/',depth:1,desc:'Five commercial AI systems with honest availability: Customer Acquisition, Amazon Commerce, B2B Brokerage, Service Brokerage and Affiliate & Creator Commerce.',
  content:hero('ALL SERVICES','Pick the work.<br><em>Keep the authority.</em>','Every service runs on the same engine: persistent objectives, authorized execution, evidence and verification. Availability below is exact.')+
  `<section class="section"><div class="wrap"><div class="svc-grid">${DEFS.map(d=>card(d,1)).join('')}</div>
  <div class="status-key"><span>${badge('staging_pilot')} usable today, free, limited</span><span>${badge('in_development')} being built, cannot be activated</span><span>${badge('planned')} on the roadmap</span></div></div></section>`});

 for(const d of DEFS){
  const s=STATUS[d.availability];
  const integ=(d.required_integrations||[]).length?d.required_integrations.map(i=>INTEGRATION_LABELS[i]||i).join(', '):'None required';
  const planned=(d.optional_integrations_planned||[]).map(i=>INTEGRATION_LABELS[i]||i).join(', ');
  const cta=d.availability==='staging_pilot'?`<a class="btn btn-primary" href="../../signup/?service=${d.id}">Start the free pilot ${icon('arrow',19)}</a>`
   :`<a class="btn btn-primary" href="mailto:chayson@niterun.com?subject=${encodeURIComponent('Interest: '+d.name)}">Tell us you're interested ${icon('arrow',19)}</a>`;
  const extra=d.live_intake_path?`<p class="note-line">Need a local service now? Our NC request intake is live at <a href="../../${d.live_intake_path}">NiteRun Services local</a>.</p>`:'';
  add('services/'+d.slug+'/index.html',{title:d.name,route:'/services/'+d.slug+'/',depth:2,desc:d.tagline+' Status: '+s.label+'.',
   content:hero('SERVICE · '+esc(d.name.toUpperCase()),esc(d.name)+'<br><em>'+esc(d.tagline)+'</em>',
    `<span class="st ${s.cls} st-lg">${s.label}</span>`,cta+extra)+
   `<section class="section"><div class="wrap svc-detail">
    <div class="svc-block"><h2>What the system actually does</h2>${list(d.what_it_does)}</div>
    <div class="svc-block"><h2>Who it is for</h2><p>${esc(d.for)}</p></div>
    <div class="svc-block"><h2>Required accounts</h2>${list(d.prerequisites)}<p class="muted">Integrations required: ${esc(integ)}${planned?'. Planned: '+esc(planned):''}.</p></div>
    <div class="svc-block"><h2>Supported outcomes</h2>${list(d.outcomes.map(o=>OUTCOME_LABELS[o]||o))}</div>
    <div class="svc-block"><h2>First verified milestone</h2><p>${esc(d.first_milestone)}</p></div>
    <div class="svc-block"><h2>Costs and limitations</h2>${list(d.limitations)}<p class="muted">Pricing experiment under evaluation: $${d.financial_model.price_experiment_usd_month}/month. Paid plans are not on sale. ${d.availability==='staging_pilot'?'The pilot is free.':'Nothing can be purchased for this service today.'}</p></div>
    <div class="svc-block"><h2>Current operational status</h2><p><span class="st ${s.cls}">${s.short}</span> Automation available: ${d.automation_modes.map(m=>m==='research'?'research mode':'supervised execution').join(', ')}. Risk class: ${esc(d.risk_class)}.</p></div>
   </div></section>`});
 }

 add('how-it-works/index.html',{title:'How it works',route:'/how-it-works/',depth:1,desc:'The NiteRun Services lifecycle: discover, qualify, plan, authorize, execute, verify, reconcile, learn and repeat.',
  content:hero('HOW IT WORKS','A lifecycle,<br><em>not a chatbot.</em>','Every service instance follows the same persistent lifecycle. Work survives restarts, failures are retried within limits, and nothing consequential happens without your authority.')+
  `<section class="section"><div class="wrap lifecycle">${[
   ['Discover','Find real opportunities from named, recorded sources.'],['Qualify','Score them using verified signals, with the reasons shown.'],
   ['Plan','Show you the operating plan before anything runs.'],['Authorize','You choose research only or supervised execution. You approve each external action.'],
   ['Execute','Run authorized work with bounded retries, idempotency and leases. No runaway loops.'],['Verify','Store evidence: source, time, HTTP status and a content fingerprint.'],
   ['Reconcile','Separate proposed, executed, reported and verified results.'],['Learn','Compare what was predicted with what actually happened.'],['Repeat','Run again on your schedule, inside your limits.']]
   .map(([t,p],i)=>`<div class="lc"><span class="step-num">${String(i+1).padStart(2,'0')}</span><h3>${t}</h3><p>${p}</p></div>`).join('')}</div></section>
  <section class="section section-how"><div class="wrap"><div class="section-heading"><div><div class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> AUTHORITY LEVELS</div><h2>Three modes.<br><i>Two available today.</i></h2></div><p>No agent can raise its own permissions or spending limits.</p></div>
  <div class="steps"><div><span class="step-num">A</span><h3>Research mode</h3><p>Discovers and prepares recommendations. Takes no external commercial action. <b>Available.</b></p></div>
  <div><span class="step-num">B</span><h3>Supervised execution</h3><p>Prepares actions and waits for your approval on each one. <b>Available</b> (approvals recorded; sending is not yet built).</p></div>
  <div><span class="step-num">C</span><h3>Bounded autonomy</h3><p>Executes pre-authorized low-risk actions within budgets. <b>Not available</b> until supervised execution is proven.</p></div>
  <div><span class="step-num">!</span><h3>Emergency stop</h3><p>Pause a service, pause a workspace, or stop execution platform-wide. Queued work is cancelled.</p></div></div></div></section>`});

 add('pricing/index.html',{title:'Pricing',route:'/pricing/',depth:1,desc:'NiteRun Services pricing: the Customer Acquisition pilot is free. Paid plans are pricing experiments and are not on sale yet.',
  content:hero('PRICING','Free while it is<br><em>a pilot.</em>','We do not sell subscriptions until a service can deliver and billing controls have passed testing. These monthly prices are experiments we are evaluating, not offers.')+
  `<section class="section"><div class="wrap"><div class="price-table" role="table" aria-label="Pricing by service">
   <div class="pt-row pt-head" role="row"><span role="columnheader">Service</span><span role="columnheader">Status</span><span role="columnheader">Pricing experiment</span><span role="columnheader">Today</span></div>
   ${DEFS.map(d=>`<div class="pt-row" role="row"><span role="cell"><a href="../services/${d.slug}/">${esc(d.name)}</a></span><span role="cell">${badge(d.availability)}</span><span role="cell">$${d.financial_model.price_experiment_usd_month}/mo</span><span role="cell">${d.availability==='staging_pilot'?'<b>Free pilot</b>':'Not available'}</span></div>`).join('')}
   <div class="pt-row" role="row"><span role="cell">All-access platform</span><span role="cell"><span class="st st-plan">Planned</span></span><span role="cell">$199/mo</span><span role="cell">Not available</span></div>
  </div><p class="muted">Performance-based fees, if ever offered, will be in a separate written agreement. We do not promise earnings, returns or results. Stripe checkout will be enabled only after a service is deliverable.</p>
  <a class="btn btn-primary" href="../signup/">Start the free pilot ${icon('arrow',19)}</a></div></section>`});

 add('security/index.html',{title:'Security',route:'/security/',depth:1,desc:'How NiteRun Services isolates customer data, controls authority and records evidence.',
  content:hero('SECURITY','Isolation, authority<br><em>and a paper trail.</em>','What we built in, and what we have not built yet.')+
  `<section class="section"><div class="wrap rich-text">
   <h2>Tenant isolation</h2><p>Every record belongs to a workspace. The database enforces row-level security: you can read only workspaces you are a member of. Clients cannot write to tables directly; every change goes through server functions that check your role first. We test cross-tenant access on every release.</p>
   <h2>Authority</h2><p>Only workspace owners and admins can activate services, create objectives, start runs and approve actions. Unavailable services and unavailable automation levels are refused by the database, not just hidden in the interface. No agent can change its own permissions or limits.</p>
   <h2>Evidence and audit</h2><p>Evidence records and the activity log are append-only: they cannot be edited, even by our own workers. Each entry records what happened, when, why, what authorized it and which evidence supports it.</p>
   <h2>Controls</h2><p>Pause or revoke a service, pause a whole workspace, or trigger a platform-wide emergency stop. Running work checks these controls between every step.</p>
   <h2>Untrusted content</h2><p>Websites the system visits are treated as data, never as instructions. Website checks refuse private addresses and unsafe redirects.</p>
   <h2>Credentials</h2><p>We never ask for passwords to your other accounts. Integrations, when available, will use official OAuth flows with tokens stored server-side only.</p>
   <h2>Not built yet</h2><p>No third-party security audit has been completed. Integration token storage, billing and email sending are not live. Report issues to <a href="mailto:chayson@niterun.com?subject=Security%20report">chayson@niterun.com</a>.</p>
  </div></section>`});

 add('integrations/index.html',{title:'Integrations',route:'/integrations/',depth:1,desc:'Integration availability for NiteRun Services.',
  content:hero('INTEGRATIONS','Connected the<br><em>right way.</em>','Integrations use official authorization flows. We never collect passwords. Status is exact.')+
  `<section class="section"><div class="wrap"><div class="price-table" role="table" aria-label="Integrations">
   <div class="pt-row pt-head" role="row"><span role="columnheader">Integration</span><span role="columnheader">Used by</span><span role="columnheader">Status</span><span role="columnheader">Notes</span></div>
   ${[['OpenStreetMap public business data','Customer Acquisition','<span class="st st-live">Live</span>','Free public data via Overpass and Nominatim; no account needed.'],
     ['Public website verification','Customer Acquisition','<span class="st st-live">Live</span>','Checks listed websites and stores the result as evidence.'],
     ['Gmail','Customer Acquisition','<span class="st st-plan">Planned</span>','Requires Google OAuth verification and a security assessment before launch.'],
     ['Stripe','Billing','<span class="st st-plan">Planned</span>','Hosted checkout only, after a service is deliverable.'],
     ['Amazon Selling Partner API','Amazon Commerce','<span class="st st-plan">Planned</span>','Official developer registration not completed.'],
     ['Google Drive','All services','<span class="st st-plan">Planned</span>','—'],
     ['Shopify, CRMs, affiliate networks','Various','<span class="st st-plan">Planned</span>','Through modular adapters.']]
    .map(r=>`<div class="pt-row" role="row">${r.map(c=>`<span role="cell">${c}</span>`).join('')}</div>`).join('')}
  </div></div></section>`});

 add('about/index.html',{title:'About',route:'/about/',depth:1,desc:'About NiteRun Services, a NITE Run Delivery LLC platform for commercial AI systems.',
  content:hero('ABOUT','Built to produce<br><em>real evidence.</em>','NiteRun Services is operated by NITE Run Delivery LLC in North Carolina. We build AI systems that do authorized commercial work and prove what they did.')+
  `<section class="section"><div class="wrap rich-text"><h2>What we believe</h2><p>A page loading is not a working product, and a forecast is not revenue. Each service has a first verified milestone that involves real outside parties. Until a service reaches it, we label it honestly.</p>
  <h2>Where we are</h2><p>The Customer Acquisition pilot is live and free. Amazon Commerce, B2B Brokerage and Service Brokerage are in development; Affiliate & Creator Commerce is planned.</p>
  <h2>Local services</h2><p>We also run a request intake for cleaning, detailing, exterior washing and holiday lighting in Wilmington, Raleigh and Charlotte, NC, fulfilled by independent providers. NiteClean, NiteDetail, NiteWash and NiteHolidays are service divisions of NiteRun Services, not separate legal subsidiaries. <a href="../local/">Request a local service</a>.</p>
  <h2>Contact</h2><p><a href="mailto:chayson@niterun.com">chayson@niterun.com</a></p></div></section>`});

 add('support/index.html',{title:'Support',route:'/support/',depth:1,desc:'Get help with NiteRun Services.',
  content:hero('SUPPORT','Real people.<br><em>Real answers.</em>','Email us and a person will reply. Include your workspace name, never your password.')+
  `<section class="section"><div class="wrap rich-text"><h2>Contact</h2><p><a href="mailto:chayson@niterun.com?subject=NiteRun%20Services%20support">chayson@niterun.com</a></p>
  <h2>Common questions</h2><div class="faq-list">
  <details><summary>Why did my research run fail?</summary><p>The public directory source can be busy. Open the run in your dashboard and press Retry; each run can be retried up to 3 times.</p></details>
  <details><summary>Does approving a draft send the email?</summary><p>No. Approval records your decision. Sending is not built yet, so you send the message yourself.</p></details>
  <details><summary>How do I stop everything?</summary><p>In your dashboard, open Settings and pause the workspace. Queued work is cancelled immediately and running work stops at its next step.</p></details>
  <details><summary>How do I delete my data?</summary><p>Email us from your account address and we will delete your workspace and its records.</p></details></div></div></section>`});

 const legal=(title,route,body)=>add(route.slice(1)+'index.html',{title,route,depth:2,desc:title+' for NiteRun Services.',content:hero('LEGAL',title,'Effective December 4, 2026.')+`<section class="section"><div class="wrap rich-text">${body}</div></section>`});
 legal('Terms of service','/legal/terms/',`<p><strong>These terms are a working draft pending attorney review.</strong></p>
  <h2>The service</h2><p>NiteRun Services ("we") is operated by NITE Run Delivery LLC. We provide software that researches and prepares commercial work you authorize. Pilot services are provided free, as-is, and may change or stop.</p>
  <h2>Your responsibilities</h2><p>You are responsible for what you choose to send, publish or agree to, and for complying with laws that apply to your outreach, including anti-spam and consumer protection rules. Do not use the service for unlawful, deceptive or harassing activity.</p>
  <h2>No guarantees</h2><p>We do not guarantee leads, conversations, sales, earnings or any other result. Scores and forecasts are estimates, not promises.</p>
  <h2>Public data</h2><p>Research uses public sources such as OpenStreetMap (© OpenStreetMap contributors, ODbL). Information may be incomplete or out of date; verify before relying on it.</p>
  <h2>Accounts</h2><p>Keep your login secure. We may suspend accounts that abuse the service or endanger other customers.</p>
  <h2>Liability</h2><p>To the extent allowed by law, our total liability for the free pilot is limited to $0 and we are not liable for indirect or consequential losses.</p>
  <h2>Contact</h2><p><a href="mailto:chayson@niterun.com">chayson@niterun.com</a></p>`);
 legal('Privacy policy','/legal/privacy/',`<h2>Who we are</h2><p>NiteRun Services is operated by NITE Run Delivery LLC. Contact: <a href="mailto:chayson@niterun.com">chayson@niterun.com</a>.</p>
  <h2>Account data</h2><p>When you create an account we store your email address and a securely hashed password with our authentication provider (Supabase). We store the workspaces, objectives, settings and decisions you create.</p>
  <h2>Research data</h2><p>The research system collects publicly listed business information (name, website, phone, address) from OpenStreetMap and stores the results of checking those public websites. It does not collect personal email addresses or scrape private data.</p>
  <h2>How we use it</h2><p>To run the services you authorize, show you evidence, secure the platform and provide support. We do not sell data. Platform administrators can view workspace records to operate and secure the service.</p>
  <h2>Retention and deletion</h2><p>Records are kept while your account is active. Email us from your account address to delete your workspace.</p>
  <h2>Local service requests</h2><p>Requests made through our North Carolina local services intake follow <a href="../../privacy/">that intake's privacy notice</a>.</p>`);

 const authPage=(route,title,mode)=>add(route.slice(1)+'index.html',{title,route,depth:1,robots:'noindex,follow',bodyClass:'auth-page',scripts:['nrs-config.js','nrs-client.js','auth.js'],desc:title+' to NiteRun Services.',
  content:`<section class="auth-wrap"><div class="auth-card" data-auth="${mode}">
   <span class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> ${mode==='signup'?'FREE PILOT':'WELCOME BACK'}</span>
   <h1>${mode==='signup'?'Create your account':'Log in'}</h1>
   <p class="muted">${mode==='signup'?'Free while in pilot. No card required.':'Access your workspace, objectives and evidence.'}</p>
   <form novalidate data-auth-form>
    <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required maxlength="180"></label>
    <label class="field"><span>Password</span><input name="password" type="password" autocomplete="${mode==='signup'?'new-password':'current-password'}" required minlength="${mode==='signup'?10:1}" maxlength="128"></label>
    ${mode==='signup'?`<label class="consent"><input type="checkbox" name="terms" required><span>I agree to the <a href="../legal/terms/">terms</a> and <a href="../legal/privacy/">privacy policy</a>.</span></label>`:''}
    <button class="btn btn-primary btn-block" type="submit">${mode==='signup'?'Create account':'Log in'}</button>
    <div class="form-status" role="status" aria-live="polite"></div>
   </form>
   <p class="auth-alt">${mode==='signup'?'Already have an account? <a href="../login/">Log in</a>':'New here? <a href="../signup/">Create an account</a> · <button type="button" class="linklike" data-forgot>Forgot password?</button>'}</p>
  </div></section>`});
 authPage('/login/','Log in','login');
 authPage('/signup/','Create account','signup');

 const appShell=(route,title,bodyClass,script,main)=>add(route.slice(1)+'index.html',{title,route,depth:1,robots:'noindex,nofollow',bodyClass:'app-page '+bodyClass,scripts:['nrs-config.js','nrs-client.js',script],desc:title,content:main});
 appShell('/app/','Dashboard','dash','app.js',`<div class="app" data-app><div class="app-loading" data-loading>Loading your workspace…</div></div><noscript><p class="wrap">The dashboard needs JavaScript.</p></noscript>`);
 appShell('/admin/','Control center','admin','admin.js',`<div class="app" data-admin><div class="app-loading" data-loading>Checking access…</div></div>`);

 add('404.html',{title:'Page not found',route:'/404.html',depth:0,robots:'noindex,follow',desc:'Page not found.',
  content:hero('ERROR 404','Wrong turn.<br><em>Right place.</em>','That address is not here.',`<a class="btn btn-primary" href="/">Back home ${icon('arrow',19)}</a> <a class="btn btn-outline-dark" href="/local/">Local services</a>`)});
 return pages;
}
