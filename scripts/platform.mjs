// NiteRun Services platform pages. All service, catalog and capability content comes from platform/*.json,
// the same files that seed the database registries, so the site and the database never disagree.
import {readFileSync} from 'node:fs';
import {SERVICE_LABELS,SOURCE_LABELS} from '../assets/growth-intelligence.mjs';
const J=f=>JSON.parse(readFileSync(new URL('../platform/'+f,import.meta.url),'utf8'));
export const DEFS=J('service-definitions.json');
export const CATALOG=J('catalog.json');
export const CAPS=J('capabilities.json');
export const SUPABASE={url:'https://vliouhmiaoxxdwlrrhnd.supabase.co',key:'sb_publishable_B3S06FwenV-lXWKhu129sw_NCKwK7la'};

export const AVAIL={
 staging_pilot:{label:'Pilot · open now',short:'Open (pilot)',cls:'st-live'},
 in_development:{label:'In development · not open yet',short:'In development',cls:'st-dev'},
 planned:{label:'Planned',short:'Planned',cls:'st-plan'}
};
export const MATURITY={
 planned:{label:'Planned',cls:'st-plan',desc:'Designed, not built.'},
 in_development:{label:'In development',cls:'st-dev',desc:'Being built.'},
 implemented:{label:'Implemented',cls:'st-dev',desc:'Code exists and runs; not yet covered by automated tests.'},
 tested:{label:'Tested',cls:'st-live',desc:'Automated tests pass. Not yet sold and billed.'},
 commercially_available:{label:'Commercially available',cls:'st-live',desc:'Sold and billed to paying customers.'},
 independently_verified:{label:'Independently verified',cls:'st-gold',desc:'A real external outcome was confirmed with evidence.'}
};
export const DEPARTMENTS=[
 ['Research','Markets, competitors and commercial opportunities'],['Sales','Acquisition, proposals and relationship management'],
 ['Marketing','Positioning, campaigns and content'],['Production','Development, digital work and fulfillment'],
 ['Procurement','Suppliers, quotations and commercial sourcing'],['Operations','Tasks, delivery and business coordination'],
 ['Financial','Margins, expenses and profitability'],['Intelligence','Prediction, optimization and new opportunities']];
export const JOURNEY=[
 ['Launch','Launch your own independent business.'],['Identity','Establish your business identity, objectives and target markets.'],
 ['Offerings','Select products and services from the wholesale and distribution catalog.'],['Workforce','Activate your AI workforce.'],
 ['Discover','Discover commercial opportunities.'],['Coordinate','Coordinate customer acquisition, sales, production and fulfillment.'],
 ['Track','Track revenue, expenses, commercial outcomes and business performance.'],['Improve','Continuously improve operations based on evidence.']];
export const MEMBERSHIPS=[
 {id:'starter',name:'Starter',price:0,status:'available',features:['Business workspace','Wholesale catalog','Distribution access','Limited workforce usage']},
 {id:'professional',name:'Professional',price:39,status:'proposed',features:['Advanced intelligence','Recurring missions','5 active objectives','$5 AI spending allowance']},
 {id:'business',name:'Business',price:99,status:'proposed',features:['Higher capacity','Team workspaces','20 active objectives','$15 AI spending allowance']}];
const usd=c=>'$'+(c/100).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:0});
export const price=i=>usd(i.wholesale_cents)+(i.billing==='monthly'?'/mo':'');
export const retail=i=>usd(i.retail_cents)+(i.billing==='monthly'?'/mo':'');
const FULFILL={autonomous:'AI, fully automated',ai_with_review:'AI with human review',scoped:'Scoped per project'};

export function platformKit({esc,href,icon}){
 const pill=(t,c)=>`<span class="st ${c}">${t}</span>`;
 const badge=a=>pill(AVAIL[a].short,AVAIL[a].cls);
 const mbadge=m=>pill(MATURITY[m].label,MATURITY[m].cls);
 const links=[['Find services','#request'],['Book a cleaning','clean/'],['Own a company','own/'],['Business operations','business-operations/'],['Enterprise platform','enterprise/'],['How it works','how-it-works/']];
 const nav=depth=>{const html=links.map(([t,r])=>`<a href="${href(depth,r)}">${t}</a>`).join('');
  return `<header class="header"><div class="header-inner wrap">
  <a class="wordmark" href="${href(depth)}" aria-label="NiteRun Services home"><span class="mark"><span>N</span></span><span class="brand-stack"><strong>NITERUN</strong><small>SERVICES</small></span></a>
  <nav class="nav-desktop" aria-label="Primary navigation">${html}</nav>
  <div class="nav-actions"><a class="nav-login" href="${href(depth,'login/')}">Log in</a><a class="nav-quote" href="${href(depth,'own/')}">Own a company <span aria-hidden="true">↗</span></a>
  <details class="mobile-menu"><summary aria-label="Open navigation menu"><span></span><span></span><span></span></summary><nav aria-label="Mobile navigation">${html}<a href="${href(depth,'capabilities/')}">Capability status</a><a href="${href(depth,'local/')}">Local home services</a><a href="${href(depth,'clean/apply/')}">Clean with us</a><a href="${href(depth,'login/')}">Log in</a><a href="${href(depth,'own/')}">Own a company</a></nav></details></div>
  </div></header>`};
 const foot=depth=>`<footer class="footer"><div class="wrap footer-grid">
  <div class="footer-brand"><a class="wordmark" href="${href(depth)}"><span class="mark"><span>N</span></span><span class="brand-stack"><strong>NITERUN</strong><small>SERVICES</small></span></a><p>The infrastructure behind independent businesses: an AI workforce, a wholesale production network and a commercial distribution network.</p></div>
  <div><h3>Platform</h3><a href="${href(depth,'businesses/')}">Business models</a><a href="${href(depth,'workforce/')}">AI workforce</a><a href="${href(depth,'wholesale/')}">Wholesale catalog</a><a href="${href(depth,'distribution/')}">Distribution network</a><a href="${href(depth,'capabilities/')}">Capability status</a></div>
  <div><h3>Company</h3><a href="${href(depth,'about/')}">About</a><a href="${href(depth,'pricing/')}">Pricing</a><a href="${href(depth,'security/')}">Security</a><a href="${href(depth,'integrations/')}">Integrations</a><a href="${href(depth,'support/')}">Support</a><a href="${href(depth,'local/')}">Local home services (NC)</a><a href="${href(depth,'legal/terms/')}">Terms</a><a href="${href(depth,'legal/privacy/')}">Privacy</a></div>
  </div><div class="wrap footer-bottom"><span>© ${new Date().getFullYear()} NiteRun Services · operated by NITE Run Delivery LLC.</span><span>Not recruitment fees. Not courses. Not income promises.</span></div></footer>`;
 const shell=({title,desc,route,depth,content,robots='index,follow',bodyClass='',scripts=[]})=>`<!doctype html><html lang="en"><head>
 <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="theme-color" content="#0b201b"><meta name="color-scheme" content="light">
 <title>${esc(title)} | NiteRun Services</title>
 <meta name="description" content="${esc(desc)}"><meta name="robots" content="${robots}">
 <link rel="canonical" href="https://niterunservices.com${route}">
 <meta property="og:type" content="website"><meta property="og:title" content="${esc(title)} | NiteRun Services"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="https://niterunservices.com${route}">
 <link rel="icon" href="${href(depth,'assets/favicon.svg')}" type="image/svg+xml">
 <link rel="stylesheet" href="${href(depth,'assets/site.css')}"><link rel="stylesheet" href="${href(depth,'assets/platform.css')}">
 ${scripts.map(s=>`<script${s.endsWith('.mjs')?' type="module"':' defer'} src="${href(depth,'assets/'+s)}"></script>`).join('')}
 </head><body class="platform ${bodyClass}">
 <a class="skip-link" href="#content">Skip to content</a>${nav(depth)}
 <main id="content" tabindex="-1">${content}</main>${foot(depth)}
 </body></html>`;
 const hero=(eyebrow,h1,lead,actions='')=>`<section class="route-hero p-hero"><div class="wrap route-hero-inner"><div class="route-copy"><span class="eyebrow"><span class="eyebrow-rule"></span> ${eyebrow}</span><h1>${h1}</h1><p>${lead}</p>${actions}</div></div></section>`;
 const list=items=>'<ul class="ticks">'+items.map(x=>`<li>${icon('check',16)}<span>${esc(x)}</span></li>`).join('')+'</ul>';
 const bizCard=(d,depth)=>`<a class="svc-card${d.flagship?' flagship':''}" href="${href(depth,'businesses/'+d.slug+'/')}"><div class="svc-top"><span class="letter">${d.letter}</span>${badge(d.availability)}</div>
  <h3>${esc(d.name)}</h3><p>${esc(d.tagline)}</p>${['digital-agency','commercial-distribution'].includes(d.id)?'<span class="prio">Initial commercial priority</span>':''}<span class="svc-link">Details ${icon('arrow',18)}</span></a>`;
 const capTable=(caps)=>`<div class="price-table cap-table" role="table" aria-label="Capabilities"><div class="pt-row pt-head" role="row"><span role="columnheader">Capability</span><span role="columnheader">Department</span><span role="columnheader">Status</span><span role="columnheader">Evidence</span></div>
  ${caps.map(c=>`<div class="pt-row" role="row"><span role="cell">${esc(c.name)}</span><span role="cell">${c.department}</span><span role="cell">${mbadge(c.maturity)}</span><span role="cell" class="muted small">${esc(c.evidence||'—')}</span></div>`).join('')}</div>`;
 const catTable=(depth,limit)=>`<div class="price-table cat-table" role="table" aria-label="Wholesale catalog"><div class="pt-row pt-head" role="row"><span role="columnheader">Product or service</span><span role="columnheader">Wholesale</span><span role="columnheader">Suggested retail</span><span role="columnheader">Production</span></div>
  ${CATALOG.slice(0,limit||CATALOG.length).map(i=>`<div class="pt-row" role="row"><span role="cell"><strong>${esc(i.name)}</strong><small class="muted block">${esc(i.description)}</small></span><span role="cell">${price(i)}</span><span role="cell">${retail(i)}</span><span role="cell">${i.open?pill('Open for orders','st-live'):pill('Not open yet','st-plan')}<small class="muted block">${FULFILL[i.fulfillment]}</small></span></div>`).join('')}</div>`;
 return {shell,hero,list,badge,mbadge,pill,bizCard,capTable,catTable};
}

export function platformPages(kit,{href,esc,icon}){
 const {shell,hero,list,badge,mbadge,pill,bizCard,capTable,catTable}=kit;
 const pages=[];const add=(path,o)=>pages.push([path,shell(o)]);
 const counts=Object.fromEntries(Object.keys(MATURITY).map(m=>[m,CAPS.filter(c=>c.maturity===m).length]));
 const journey=()=>`<ol class="journey">${JOURNEY.map(([t,d],i)=>`<li><span class="step-num">${String(i+1).padStart(2,'0')}</span><div><h3>${t}</h3><p>${d}</p></div></li>`).join('')}</ol>`;
 const cta=(depth)=>`<section class="section p-cta"><div class="wrap p-cta-inner"><div><h2>Launch your business on NITERUN.</h2><p>Starter is free during the pilot. No card. You own the business.</p></div><a class="btn btn-primary" href="${href(depth,'signup/')}">Launch your business ${icon('arrow',19)}</a></div></section>`;

 add('index.html',{title:'What do you need done?',route:'/',depth:0,bodyClass:'home demand-home',
  desc:'Request cleaning, detailing, rental turnover, lawn care, property cleanouts, commercial facilities or another service. NiteRun Services reviews local availability before confirming a booking.',
  scripts:['nrs-config.js','nrs-client.js','service-demand.js'],
  content:`<section class="hero p-home-hero"><div class="wrap hero-layout">
   <div class="hero-copy"><div class="eyebrow"><span class="eyebrow-rule"></span> NITERUN SERVICES · YOUR EVERYDAY SERVICE NETWORK</div>
   <h1 id="hero-title">What do you<br><em>need done?</em></h1>
   <p class="hero-lead">One place to request services for your home, vehicle, rental or business. Tell us what you need. We check local coverage and coordinate the next step.</p>
   <div class="hero-actions"><a class="btn btn-primary" href="#request">Request a service ${icon('arrow',19)}</a><a class="btn btn-outline" href="clean/">Explore cleaning</a></div>
   <div class="hero-details"><span>${icon('check',17)} Free to request</span><span>${icon('check',17)} Availability confirmed before booking</span><span>${icon('check',17)} No automatic charge</span></div></div>
   <div class="hero-art"><div class="console"><div class="console-head"><span></span><span></span><span></span><b>HOW NITERUN WORKS</b></div>
    ${[['01','Tell us the need','Describe the work and where it is needed.'],['02','Check local coverage','We review the request against available operating businesses.'],['03','Confirm the service','A responsible business confirms scope, price and availability before booking.']].map(([n,t,d])=>`<div class="console-row"><span class="letter">${n}</span><div><strong>${t}</strong><small>${d}</small></div></div>`).join('')}
    <p class="console-note">Not every service is available yet. Requests help us decide where to build capacity.</p></div></div>
  </div><div class="hero-border wrap"><span>REQUEST → REVIEW → CONFIRM → DELIVER</span><span>EST. 2026</span></div></section>
  <section class="section"><div class="wrap"><div class="section-heading"><div><span class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> SERVICES</span><h2>One destination.<br><i>Different needs.</i></h2></div><p>Cleaning has a dedicated booking request storefront in Wilmington. Other categories are requests for review, not guaranteed availability.</p></div>
   <div class="svc-grid">${Object.entries(SERVICE_LABELS).map(([id,name],i)=>`<a class="svc-card" href="?service=${id}#request"><div class="svc-top"><span class="letter">${String(i+1).padStart(2,'0')}</span>${pill(id==='cleaning'?'Wilmington pilot · request':'Request only','st-plan')}</div><h3>${esc(name)}</h3><p>${esc({cleaning:'Standard, deep and recurring cleaning.',turnover:'Rental turnovers, linen and property checks.',detailing:'Vehicle cleaning and detailing.',lawn:'Lawn and recurring yard maintenance.',cleanout:'Move-out and property cleanout needs.',facilities:'Commercial property and facility services.',business_ops:'Scoped back-office operations, reporting and administration pilot.',other:'Describe another service you need.'}[id])}</p><span class="svc-link">Request service ${icon('arrow',18)}</span></a>`).join('')}</div></div></section>
  <section class="section section-alt" id="request"><div class="wrap"><div class="section-heading"><div><span class="eyebrow eyebrow-dark">MAKE A REQUEST</span><h2>Tell us what you need.</h2></div><p>We review real demand and local capacity. This is not a confirmed booking, an instant quote or a guarantee.</p></div>
   <div class="auth-card pub-card wide"><form data-demand-form>
    <label class="field"><span>What needs to be done?</span><textarea name="need" required rows="4" minlength="10" maxlength="1200" placeholder="I need a recurring cleaning service for a three-bedroom apartment."></textarea></label>
    <label class="field"><span>Service category</span><select name="category">${Object.entries(SERVICE_LABELS).map(([id,name])=>`<option value="${id}">${esc(name)}</option>`).join('')}</select></label>
    <div class="grid2"><label class="field"><span>City</span><input name="city" required maxlength="80" minlength="2" autocomplete="address-level2"></label><label class="field"><span>State (two letters)</span><input name="state" required maxlength="2" minlength="2" pattern="[A-Za-z]{2}" value="NC" autocomplete="address-level1"></label></div>
    <div class="grid2"><label class="field"><span>ZIP code</span><input name="zip" required maxlength="5" pattern="[0-9]{5}" inputmode="numeric" autocomplete="postal-code"></label><label class="field"><span>When?</span><select name="timing"><option value="flexible">Flexible</option><option value="asap">As soon as possible</option><option value="week">Within a week</option><option value="month">Within a month</option></select></label></div>
    <div class="grid2"><label class="field"><span>Frequency</span><select name="cadence"><option value="once">One time</option><option value="recurring">Recurring</option><option value="unsure">Not sure</option></select></label><label class="field"><span>How did you hear about us?</span><select name="source">${Object.entries(SOURCE_LABELS).map(([id,name])=>`<option value="${id}">${esc(name)}</option>`).join('')}</select></label></div>
    <div class="grid2"><label class="field"><span>Your name</span><input name="name" required minlength="2" maxlength="100" autocomplete="name"></label><label class="field"><span>Your email</span><input name="email" type="email" required maxlength="180" autocomplete="email"></label></div>
    <div hidden aria-hidden="true"><label>Leave blank<input name="trap" tabindex="-1" autocomplete="off"></label></div>
    <label class="consent"><input type="checkbox" name="consent" required><span>I agree that NiteRun Services may use this request and contact information to assess availability and contact me about this request. No marketing subscription. <a href="legal/privacy/">Privacy policy</a>.</span></label>
    <p class="muted small">Do not include an exact address, payment information, access codes or other sensitive details. We will confirm scope privately if service is possible.</p>
    <button class="btn btn-primary btn-block" type="submit">Request service</button><div class="form-status" role="status" aria-live="polite"></div>
    <noscript><p>Submitting requires JavaScript. Please contact support.</p></noscript>
   </form></div></div></section>
  <section class="section"><div class="wrap infra"><a class="infra-card" href="own/"><span class="overline">ENTERPRISE NETWORK</span><h3>Own a service company</h3><p>Apply to operate an independent enterprise using shared operating infrastructure. No earnings promises.</p><span class="svc-link">Explore ownership ${icon('arrow',18)}</span></a><a class="infra-card" href="clean/apply/"><span class="overline">PROVIDER NETWORK</span><h3>Work with service companies</h3><p>Apply as an independent cleaner. Jobs and compensation are not guaranteed.</p><span class="svc-link">Provider application ${icon('arrow',18)}</span></a><a class="infra-card" href="enterprise/"><span class="overline">BUSINESS INFRASTRUCTURE</span><h3>Explore the enterprise platform</h3><p>Business workspace, workforce and existing tools.</p><span class="svc-link">Explore platform ${icon('arrow',18)}</span></a></div></section>`});

 add('enterprise/index.html',{title:'AI that does the work of building and operating your business',route:'/enterprise/',depth:1,bodyClass:'home',
  desc:'Launch and operate an independent business on NITERUN’s AI workforce, wholesale production network and commercial distribution network.',
  content:`<section class="hero p-home-hero"><div class="wrap hero-layout">
   <div class="hero-copy"><div class="eyebrow"><span class="eyebrow-rule"></span> NITERUN SERVICES · COMMERCIAL INFRASTRUCTURE</div>
   <h1 id="hero-title">AI that does the work of <em>building and operating</em> your business.</h1>
   <p class="hero-lead">Launch your own independent business on NITERUN’s persistent AI workforce, wholesale production network and commercial distribution network. You own the business. We provide the infrastructure.</p>
   <div class="hero-actions"><a class="btn btn-primary" href="portfolio/">Start your private enterprise ${icon('arrow',19)}</a><a class="btn btn-outline" href="../businesses/">See business models</a></div>
   <div class="hero-details"><span>${icon('check',17)} Your brand, customers and prices</span><span>${icon('check',17)} Every action authorized by you</span><span>${icon('check',17)} Evidence for every result</span></div></div>
   <div class="hero-art"><div class="console" aria-label="Infrastructure layers" role="img">
    <div class="console-head"><span></span><span></span><span></span><b>WHAT POWERS EVERY BUSINESS</b></div>
    <div class="console-row"><i class="dot g"></i><div><strong>Persistent AI workforce</strong><small>8 coordinated departments working toward your objectives</small></div></div>
    <div class="console-row"><i class="dot g"></i><div><strong>Wholesale production network</strong><small>${CATALOG.length} products and services · ${CATALOG.filter(i=>i.open).length} open for orders today</small></div></div>
    <div class="console-row"><i class="dot y"></i><div><strong>Commercial distribution network</strong><small>Partner applications open · no authorized offers yet</small></div></div>
    <div class="console-row"><i class="dot g"></i><div><strong>Your independent business</strong><small>Identity, offerings, pipeline, orders, ledger, intelligence</small></div></div>
    <p class="console-note">Status as of this release. See the <a href="../capabilities/">capability board</a>.</p></div></div>
  </div><div class="hero-border wrap"><span>LAUNCH → IDENTITY → OFFERINGS → WORKFORCE → DISCOVER → COORDINATE → TRACK → IMPROVE</span><span>EST. 2026</span></div></section>
  <section class="section"><div class="wrap"><div class="section-heading"><div><div class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> THE EXPERIENCE</div><h2>Your business, operated<br><i>on shared infrastructure.</i></h2></div><p>Every independent business runs on the same infrastructure, with its own brand, customers, objectives, pricing and strategy.</p></div>${journey()}</div></section>
  <section class="section section-how"><div class="wrap"><div class="section-heading"><div><div class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> BUSINESS MODELS</div><h2>Six ways to operate.<br><i>One platform.</i></h2></div><p>Explore the existing independent business tools and capability registry. Service-company ownership uses the separate Enterprise Network application.</p></div>
  <div class="svc-grid">${DEFS.map(d=>bizCard(d,1)).join('')}</div></div></section>
  <section class="section"><div class="wrap infra">
   <a class="infra-card" href="../workforce/"><span class="overline">AI WORKFORCE</span><h3>Eight departments, one coordinated system</h3><p>${DEPARTMENTS.map(d=>d[0]).join(' · ')}</p><span class="svc-link">See capabilities ${icon('arrow',18)}</span></a>
   <a class="infra-card" href="../wholesale/"><span class="overline">WHOLESALE PRODUCTION</span><h3>${CATALOG.length} products and services at wholesale</h3><p>Sell under your brand at your own price. Production is purchased per order, separately from membership.</p><span class="svc-link">View catalog ${icon('arrow',18)}</span></a>
   <a class="infra-card" href="../distribution/"><span class="overline">DISTRIBUTION NETWORK</span><h3>Other companies’ products, authorized</h3><p>Partners sign agreements; operators distribute approved offers and partners pay commissions directly.</p><span class="svc-link">How it works ${icon('arrow',18)}</span></a>
  </div></section>
  <section class="section section-values"><div class="wrap values"><div class="value-primary"><span class="overline">THE NITERUN STANDARD</span><h2>Implemented, tested, sold<br>and <em>verified</em> are different things.</h2></div>
  <div class="value-items"><div>${icon('shield',28)}<h3>Honest status.</h3><p>${counts.tested} capabilities are tested, ${counts.implemented} implemented, ${counts.planned} planned. None is labeled commercially available until it is sold and billed.</p></div><div>${icon('check',28)}<h3>No income promises.</h3><p>We earn from production, distribution and infrastructure, not recruitment fees or courses. Results depend on real customers.</p></div></div></div></section>
  ${cta(1)}
  <section class="section p-local"><div class="wrap p-local-inner">${icon('pin',22)}<p><strong>Looking for cleaning, detailing, washing or holiday lighting in North Carolina?</strong> Our local request service is <a href="../local/">here</a>.</p></div></section>`});

 add('business-operations/index.html',{title:'Managed business operations — AI-first back-office services',route:'/business-operations/',depth:1,desc:'Explore the proposed NiteRun managed business operations pilot for structured administrative work, reporting and task triage with human review. No live customer fulfillment promised.',
  content:`<section class="hero p-home-hero"><div class="wrap hero-layout"><div class="hero-copy"><div class="eyebrow"><span class="eyebrow-rule"></span> NITERUN ENTERPRISE NETWORK · MANAGED OPERATIONS</div><h1>Get the back office<br><em>off your plate.</em></h1><p class="hero-lead">A proposed managed operations service combining repeatable software workflows, qualified AI drafting and accountable human review. We are validating scope, service quality and delivery before accepting paid contracts.</p><div class="hero-actions"><a class="btn btn-primary" href="../?service=business_ops#request">Describe your business needs ${icon('arrow',19)}</a><a class="btn btn-outline" href="../app/#business-ops">Open operator workspace</a><a class="btn btn-outline" href="../client/operations/">Customer workspace</a></div><div class="hero-details"><span>${icon('check',17)} Scope first</span><span>${icon('check',17)} Evidence-led review</span><span>${icon('check',17)} No automatic access to client systems</span></div></div><div class="hero-art"><div class="console"><div class="console-head"><span></span><span></span><span></span><b>MANAGED OPERATIONS PILOT</b></div>
 ${[['01','Data cleanup','Normalize and deduplicate structured, non-sensitive lists.'],['02','Workload reporting','Prepare summaries from supplied category counts.'],['03','Request triage','Route structured requests for appropriate human review.'],['04','AI response drafting','Local model qualification; customer execution not enabled.']].map(([n,t,d])=>`<div class="console-row"><span class="letter">${n}</span><div><strong>${t}</strong><small>${d}</small></div></div>`).join('')}<p class="console-note">Pilot inquiry only. No confirmed customer service, billing or autonomous client actions.</p></div></div></div></section>
 <section class="section"><div class="wrap"><div class="section-heading"><div><span class="eyebrow eyebrow-dark">OPERATE A COMPANY</span><h2>Build a recurring<br><i>operations business.</i></h2></div><p>Independent owners manage client relationships, written scope, service economics and exceptions. NiteRun provides shared task infrastructure and evidence-based automation.</p></div><div class="svc-grid">${[['Client contracts','Agree scope, authorization duration and capacity.'],['Work intake','Capture non-sensitive structured tasks.'],['Work preparation','Persistent scheduler processes eligible tasks.'],['Quality control','Inspect results and resolve escalations before any delivery.'],['Economics','Track proposed monthly fees and direct costs separately from collected revenue.'],['Human accountability','No model can independently authorize payments, external messages or access.']].map(([t,d])=>`<div class="svc-card"><h3>${t}</h3><p>${d}</p></div>`).join('')}</div><div class="hero-actions"><a class="btn btn-primary" href="../?service=business_ops#request">Request a pilot discussion</a><a class="btn btn-outline" href="../own/">Explore enterprise ownership</a></div><p class="muted small">Ownership and pricing offers are subject to legal review and actual commercial validation. No income or automation guarantees.</p></div></section>`});
 add('businesses/index.html',{title:'Business models',route:'/businesses/',depth:1,desc:'Six independent business models that run on NITERUN infrastructure.',
  content:hero('BUSINESS MODELS','Choose the business<br><em>you want to operate.</em>','Each model is a different way to earn from real commercial activity, on the same workforce, production and distribution infrastructure.')+
  `<section class="section"><div class="wrap"><div class="svc-grid">${DEFS.map(d=>bizCard(d,1)).join('')}</div>
  <div class="status-key"><span>${badge('staging_pilot')} can be launched today</span><span>${badge('in_development')} being built</span><span>${badge('planned')} on the roadmap</span></div></div></section>`+cta(1)});

 for(const d of DEFS){
  const caps=CAPS.filter(c=>c.types.includes(d.id));
  const ok=d.availability==='staging_pilot';
  const action=ok?`<a class="btn btn-primary" href="../../signup/?type=${d.id}">Launch this business ${icon('arrow',19)}</a>`
   :`<a class="btn btn-primary" href="mailto:chayson@niterun.com?subject=${encodeURIComponent('Interest: '+d.name)}">Join the waitlist ${icon('arrow',19)}</a>`;
  add('businesses/'+d.slug+'/index.html',{title:d.name,route:'/businesses/'+d.slug+'/',depth:2,desc:d.tagline+' Status: '+AVAIL[d.availability].label+'.',
   content:hero('MODEL '+d.letter+(d.flagship?' · FLAGSHIP':''),esc(d.name)+'<br><em>'+esc(d.tagline)+'</em>',`<span class="st ${AVAIL[d.availability].cls} st-lg">${AVAIL[d.availability].label}</span>`,action+
    (d.live_intake_path?`<p class="note-line">Need a local service now? Our NC intake is live at <a href="../../${d.live_intake_path}">NiteRun Services local</a>.</p>`:''))+
   `<section class="section"><div class="wrap svc-detail">
    <div class="svc-block"><h2>What it does</h2>${list(d.what_it_does)}</div>
    <div class="svc-block"><h2>Who it is for</h2><p>${esc(d.for)}</p></div>
    <div class="svc-block"><h2>The AI workforce handles</h2>${list(d.ai_does)}<h2 class="mt">You handle</h2>${list(d.operator_does)}</div>
    <div class="svc-block"><h2>What you need</h2>${list(d.prerequisites)}</div>
    <div class="svc-block"><h2>First verified milestone</h2><p>${esc(d.first_milestone)}</p></div>
    <div class="svc-block"><h2>Limitations today</h2>${list(d.limitations)}</div>
   </div>${caps.length?`<div class="wrap"><h2 class="sub-h">Capabilities this model uses</h2>${capTable(caps)}</div>`:''}</section>`});
 }

 add('workforce/index.html',{title:'AI workforce',route:'/workforce/',depth:1,desc:'Eight coordinated departments with honest capability status.',
  content:hero('AI WORKFORCE','Coordinated capabilities,<br><em>not disconnected chatbots.</em>','The workforce pursues persistent objectives, performs authorized tasks, records results and learns from outcomes. Each capability shows exactly how far along it is.')+
  `<section class="section"><div class="wrap"><div class="dept-grid">${DEPARTMENTS.map(([n,d])=>{const cs=CAPS.filter(c=>c.department===n);
   const done=cs.filter(c=>['tested','commercially_available','independently_verified'].includes(c.maturity)).length;
   const cls=done?'st-live':cs.some(c=>c.maturity==='implemented')?'st-dev':'st-plan';
   return `<div class="dept"><div class="svc-top"><h3>${n}</h3>${pill(done+'/'+cs.length+' tested',cls)}</div><p>${d}</p><ul>${cs.map(c=>`<li><span>${esc(c.name)}</span> ${mbadge(c.maturity)}</li>`).join('')||'<li class="muted">No capabilities yet</li>'}</ul></div>`}).join('')}</div>
  <p class="muted">Intelligence today is rules-based and uses only your workspace’s verified records. Platform safety capabilities (isolation and emergency controls) are listed on the <a href="../capabilities/">capability board</a>.</p></div></section>`+cta(1)});

 add('capabilities/index.html',{title:'Capability status',route:'/capabilities/',depth:1,desc:'Every NiteRun Services capability with its real status: planned, implemented, tested, commercially available or independently verified.',
  content:hero('CAPABILITY STATUS','What works,<br><em>and how we know.</em>','We distinguish code that exists, code that passes tests, capabilities customers pay for, and outcomes confirmed by outside parties.')+
  `<section class="section"><div class="wrap"><div class="mat-key">${Object.entries(MATURITY).map(([k,m])=>`<div>${mbadge(k)}<span>${m.desc}</span><b>${counts[k]}</b></div>`).join('')}</div>${capTable(CAPS)}</div></section>`});

 add('wholesale/index.html',{title:'Wholesale production catalog',route:'/wholesale/',depth:1,desc:'Products and services operators can sell under their own brand at their own prices.',
  content:hero('WHOLESALE PRODUCTION','Sell it under your brand.<br><em>We produce it.</em>','Operators set their own retail prices and package services however they like. Production is purchased per order. Prices below are proposed and being validated against real fulfillment costs and demand.')+
  `<section class="section"><div class="wrap">${catTable(1)}
  <p class="muted">“Open for orders” means production is built and tested. During the pilot, wholesale production for open items is free while we validate quality and costs. External partners may apply to add products to the network.</p></div></section>`+cta(1)});

 add('distribution/index.html',{title:'Commercial distribution network',route:'/distribution/',depth:1,desc:'Authorized distribution of partner products and services by independent operators.',
  content:hero('DISTRIBUTION NETWORK','Other companies’ products.<br><em>Authorized and tracked.</em>','Partners sign agreements and set commissions. Operators distribute approved offers. The partner handles fulfillment and pays commissions directly. NITERUN does not hold third-party money.')+
  `<section class="section"><div class="wrap svc-detail">
   <div class="svc-block"><h2>For partners</h2>${list(['Apply with your product, price and proposed commission','Sign a distribution agreement','Your offer becomes available to operators','You fulfill and pay commissions under your agreement'])}<a class="btn btn-primary" href="../signup/?apply=partner">Apply as a partner ${icon('arrow',19)}</a></div>
   <div class="svc-block"><h2>For operators</h2>${list(['Browse authorized offers in your workspace','Your AI workforce matches offers to qualified prospects','Track referrals and commissions'])}</div>
   <div class="svc-block"><h2>Status today</h2><p>${pill('Partner applications open','st-dev')} ${pill('0 authorized offers','st-plan')}</p><p class="muted">No offer is shown to operators until a signed agreement exists. Commission splits are set per agreement.</p></div>
  </div></section>`});

 add('pricing/index.html',{title:'Pricing',route:'/pricing/',depth:1,desc:'Membership, production and distribution pricing for NiteRun Services.',
  content:hero('PRICING','Start free.<br><em>Pay for what you use.</em>','Memberships add operating capacity. Production and fulfillment are purchased separately. No redundant fees on the same transaction.')+
  `<section class="section"><div class="wrap"><div class="tiers">${MEMBERSHIPS.map(m=>`<div class="tier${m.status==='available'?' on':''}"><h3>${m.name}</h3><p class="tier-price">$${m.price}<small>/month</small></p>${m.status==='available'?pill('Available in pilot','st-live'):pill('Proposed · not on sale','st-plan')}${list(m.features)}</div>`).join('')}</div>
  <h2 class="sub-h">How NITERUN earns</h2><div class="price-table" role="table"><div class="pt-row pt-head" role="row"><span role="columnheader">Source</span><span role="columnheader">How we get paid</span><span role="columnheader">Status</span><span role="columnheader"></span></div>
  ${[['Wholesale production','Margin on each fulfillment order','Free during pilot'],['Recurring fulfillment','Monthly wholesale service fees','Not open'],['External distribution','A share of collected partner commissions, set per agreement','No agreements yet'],['NITERUN-owned products','Sales revenue with operator commission','Not open'],['Commercial brokerage','Share of negotiated success fees','Not open'],['Memberships','$39 or $99 per month','Proposed'],['Additional AI usage','Authorized usage-based charges','Not open'],['Enterprise infrastructure','Custom contracts','Not open']]
   .map(r=>`<div class="pt-row" role="row"><span role="cell"><strong>${r[0]}</strong></span><span role="cell">${r[1]}</span><span role="cell">${r[2]}</span><span role="cell"></span></div>`).join('')}</div>
  <h2 class="sub-h">How the money moves</h2><div class="flows"><div class="flow"><h3>NITERUN-produced services</h3><ol><li>Your client pays your business your price.</li><li>Your business pays NITERUN the wholesale price.</li><li>Each party covers its own costs.</li></ol></div>
  <div class="flow"><h3>Partner distribution</h3><ol><li>The customer buys from the partner.</li><li>The partner pays the contracted commission.</li><li>The commission is split as the agreement states.</li></ol></div></div>
  <p class="muted">Payments move directly between the relevant parties. Refunds, disputes, processing costs and commission reversals are accounted for. We make no promises about earnings: results depend on real customers, your effort and your costs.</p></div></section>`});

 add('how-it-works/index.html',{title:'How it works',route:'/how-it-works/',depth:1,desc:'How independent businesses operate on NiteRun Services.',
  content:hero('HOW IT WORKS','You own the business.<br><em>We power its operation.</em>','Eight steps, persistent objectives and authority you control.')+
  `<section class="section"><div class="wrap">${journey()}</div></section>
  <section class="section section-how"><div class="wrap"><div class="section-heading"><div><div class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> AUTHORITY</div><h2>Three modes.<br><i>Two available today.</i></h2></div><p>No agent can raise its own permissions or spending limits.</p></div>
  <div class="steps"><div><span class="step-num">A</span><h3>Research mode</h3><p>Discovers and prepares. No external action. <b>Available.</b></p></div><div><span class="step-num">B</span><h3>Supervised execution</h3><p>Every external action waits for your approval. <b>Available</b> (sending is not built yet).</p></div>
  <div><span class="step-num">C</span><h3>Bounded autonomy</h3><p>Pre-authorized low-risk actions within budgets. <b>Not available yet.</b></p></div><div><span class="step-num">!</span><h3>Emergency stop</h3><p>Pause a service, a workspace, or all execution platform-wide.</p></div></div></div></section>`+cta(1)});

 add('security/index.html',{title:'Security',route:'/security/',depth:1,desc:'How NiteRun Services isolates businesses, controls authority and records evidence.',
  content:hero('SECURITY','Isolation, authority<br><em>and a paper trail.</em>','What we built in, and what we have not built yet.')+
  `<section class="section"><div class="wrap rich-text"><h2>Business isolation</h2><p>Every record belongs to one business workspace. Row-level security means you can read only workspaces you belong to; clients cannot write tables directly, and every change goes through server functions that check your role. Cross-tenant access is tested on every release.</p>
  <h2>Authority</h2><p>Only owners and admins can activate business models, create objectives, order production, approve actions or record finances. Unavailable models and production that is not open are refused by the database.</p>
  <h2>Evidence</h2><p>Evidence, deliverables, the activity log and the financial ledger are append-only. Revenue you enter is marked “reported” until a payment processor verifies it.</p>
  <h2>Controls</h2><p>Pause or revoke a model, pause a whole workspace, or trigger the platform-wide emergency stop. Running work checks these controls between steps.</p>
  <h2>Untrusted content</h2><p>Websites the workforce visits are data, never instructions. Fetches refuse private addresses and unsafe redirects.</p>
  <h2>Not built yet</h2><p>No third-party security audit, no integration token storage, no billing. Report issues to <a href="mailto:chayson@niterun.com?subject=Security%20report">chayson@niterun.com</a>.</p></div></section>`});

 add('integrations/index.html',{title:'Integrations',route:'/integrations/',depth:1,desc:'Integration status for NiteRun Services.',
  content:hero('INTEGRATIONS','Connected the<br><em>right way.</em>','Official authorization flows only. We never collect passwords.')+
  `<section class="section"><div class="wrap"><div class="price-table" role="table"><div class="pt-row pt-head" role="row"><span role="columnheader">Integration</span><span role="columnheader">Used for</span><span role="columnheader">Status</span><span role="columnheader">Notes</span></div>
  ${[['OpenStreetMap public data','Business discovery',pill('Live','st-live'),'Free public data; no account needed.'],['Public website checks','Verification and audits',pill('Live','st-live'),'Homepage, robots.txt and sitemap only.'],['Gmail','Outreach sending and replies',pill('Planned','st-plan'),'Needs Google OAuth verification and a security assessment.'],['Stripe','Memberships and client payments',pill('Planned','st-plan'),'Hosted checkout after billing tests pass.'],['Amazon, Shopify, eBay, Walmart','E-commerce model',pill('Planned','st-plan'),'Official marketplace APIs.'],['Google Drive','Deliverable storage',pill('Planned','st-plan'),'—']]
   .map(r=>`<div class="pt-row" role="row">${r.map(c=>`<span role="cell">${c}</span>`).join('')}</div>`).join('')}</div></div></section>`});

 add('about/index.html',{title:'About',route:'/about/',depth:1,desc:'About NiteRun Services and NITERUN.',
  content:hero('ABOUT','The infrastructure<br><em>behind other businesses.</em>','NiteRun Services is the customer-facing gateway to NITERUN’s intelligence, production, distribution, infrastructure and commercial relationships. It is operated by NITE Run Delivery LLC in North Carolina.')+
  `<section class="section"><div class="wrap rich-text"><h2>What we are building</h2><p>Instead of hiring employees, developing products, finding suppliers, learning marketing, building software and managing fulfillment alone, an independent operator can access those capabilities here. The operator owns the business; NITERUN powers much of its operation.</p>
  <h2>Five assets</h2><ul><li><b>Intelligence:</b> understanding where economic opportunities exist.</li><li><b>Production:</b> creating products and performing services.</li><li><b>Distribution:</b> bringing them to market.</li><li><b>Infrastructure:</b> enabling independent businesses to operate.</li><li><b>Commercial relationships:</b> connecting producers, operators, suppliers and buyers.</li></ul>
  <h2>The economic intelligence engine</h2><p>As operators sell, the network accumulates evidence about what customers need, what they buy, what is profitable and which providers deliver. Verified demand tells us which products to distribute and, later, which to build ourselves.</p>
  <h2>Where we are</h2><p>The Digital Agency model is open as a pilot with one fully automated production capability, the website audit. Everything else is labeled with its real status on the <a href="../capabilities/">capability board</a>.</p>
  <h2>Local services</h2><p>We also run a request intake for cleaning, detailing, exterior washing and holiday lighting in Wilmington, Raleigh and Charlotte, NC, fulfilled by independent providers. NiteClean, NiteDetail, NiteWash and NiteHolidays are service divisions of NiteRun Services, not separate legal subsidiaries. <a href="../local/">Request a local service</a>.</p>
  <h2>Contact</h2><p><a href="mailto:chayson@niterun.com">chayson@niterun.com</a></p></div></section>`});

 add('support/index.html',{title:'Support',route:'/support/',depth:1,desc:'Get help with NiteRun Services.',
  content:hero('SUPPORT','Real people.<br><em>Real answers.</em>','Email us and a person replies. Include your business name, never your password.')+
  `<section class="section"><div class="wrap rich-text"><h2>Contact</h2><p><a href="mailto:chayson@niterun.com?subject=NiteRun%20Services%20support">chayson@niterun.com</a></p><div class="faq-list">
  <details><summary>Does approving an outreach draft send it?</summary><p>No. Approval records your decision. Sending is not built yet; you send the message yourself.</p></details>
  <details><summary>Why does revenue say “reported”?</summary><p>Revenue you enter is your report. It becomes “verified” only when a payment processor confirms it, which is not connected yet.</p></details>
  <details><summary>A research run or audit failed.</summary><p>Public sources and client websites can be slow or down. Press Retry; each job retries up to 3 times.</p></details>
  <details><summary>How do I stop everything?</summary><p>Settings → pause workspace. Queued work is cancelled and running work stops at its next step.</p></details>
  <details><summary>How do I delete my data?</summary><p>Email us from your account address.</p></details></div></div></section>`});

 const legal=(title,route,body)=>add(route.slice(1)+'index.html',{title,route,depth:2,desc:title+' for NiteRun Services.',content:hero('LEGAL',title,'Effective December 5, 2026.')+`<section class="section"><div class="wrap rich-text">${body}</div></section>`});
 legal('Terms of service','/legal/terms/',`<p><strong>Working draft pending attorney review.</strong></p>
  <h2>The service</h2><p>NiteRun Services (“we”) is operated by NITE Run Delivery LLC. We provide software, production and coordination that help you operate your own independent business. You own your business, brand, customers and pricing. Pilot features are provided free, as-is, and may change or stop.</p>
  <h2>No business opportunity promises</h2><p>We do not sell a business opportunity, guarantee customers, accounts or locations, or promise any income. We do not charge recruitment fees and do not pay for recruiting other operators.</p>
  <h2>Your responsibilities</h2><p>You are responsible for what you sell, send, publish and agree to, including anti-spam, advertising-disclosure and consumer-protection laws, and for your own taxes and licenses.</p>
  <h2>Production and fulfillment</h2><p>Wholesale production is provided per order as described in the catalog. Only items marked “open for orders” can be ordered. Deliverables are produced from public information and may contain errors; review them before sharing.</p>
  <h2>Distribution</h2><p>Partner offers are available only under signed partner agreements, whose terms govern commissions. Partners pay commissions directly.</p>
  <h2>Public data</h2><p>Research uses public sources such as OpenStreetMap (© OpenStreetMap contributors, ODbL).</p>
  <h2>Liability</h2><p>To the extent allowed by law, our total liability for free pilot features is $0 and we are not liable for indirect or consequential losses.</p>
  <h2>Contact</h2><p><a href="mailto:chayson@niterun.com">chayson@niterun.com</a></p>`);
 legal('Privacy policy','/legal/privacy/',`<h2>Who we are</h2><p>NiteRun Services is operated by NITE Run Delivery LLC. Contact: <a href="mailto:chayson@niterun.com">chayson@niterun.com</a>.</p>
  <h2>Account and business data</h2><p>We store your email and a hashed password with our authentication provider (Supabase), plus the business identity, objectives, offerings, orders, deliverables, decisions and financial entries you create.</p>
  <h2>Research data</h2><p>The workforce collects publicly listed business information (name, website, phone, address) from OpenStreetMap and the results of checking public websites. It does not collect personal email addresses or private data.</p>
  <h2>Partner applications</h2><p>Partner applications store company details and a contact email for review.</p>
  <h2>Use</h2><p>To run the features you authorize, show evidence, secure the platform and provide support. We do not sell data. Platform administrators can view workspace records to operate and secure the service.</p>
  <h2>Retention and deletion</h2><p>Records are kept while your account is active. Email us to delete your workspace.</p>
  <h2>Managed operations customer workspace</h2><p>We store account identifiers, scoped access grants, authorized low-risk task submissions, reviewed results, delivery and feedback records, and necessary payment and model usage evidence. Do not submit credentials, personal customer data, health records, payment details or confidential documents. Hosted model processing requires specific documented authorization and qualified runtime controls; we do not use a request as permission to access other systems. Revocation blocks future access, but records may be retained for contract, security or legal requirements. Contact us for privacy requests.</p><h2>Commercial evidence and booking attribution</h2><p>At your explicit request we can link a selected referral to an actual existing booking using your confirmed account and private booking-management code. The link records identifiers and consent for audit and service reconciliation, not the code itself. Processor reconciliation uses limited transaction references and amounts; it does not initiate a charge or publish financial records. Private workforce and review records are limited to authorized managers and independent platform review.</p><h2>Verified demand referrals</h2><p>To link a service request, use its original receipt code and a confirmed account with the same email. Choosing a business separately authorizes that business to see the service category, city, state, ZIP, timing and cadence only. We do not provide the original request text, your name, email or address to the business through the referral workspace. You can withdraw an open referral. A referral expires after 24 hours and is not a booking, payment or provider guarantee. We retain access and outcome records for audit and service administration.</p><h2>Universal service requests</h2><p>When you submit a request from our homepage, we collect your name, email, service description, city, state, ZIP code, timing, frequency, selected acquisition source and consent timestamp. NiteRun Services uses these details to review your request and contact you about it. Platform administrators can review submissions; market planning uses aggregate counts. Submitting is not a marketing subscription, a booking or a payment. Do not submit exact addresses, access codes or sensitive information. Contact us at the address above to request access, correction or deletion, subject to applicable retention requirements.</p><h2>Local service requests</h2><p>Requests through our North Carolina local intake follow <a href="../../privacy/">that intake’s privacy notice</a>.</p>`);

 add('services/index.html',{title:'Services',route:'/services/',depth:1,desc:'Wholesale production services and local home services.',
  content:hero('SERVICES','Two kinds<br><em>of services.</em>','Pick the one you are here for.')+
  `<section class="section"><div class="wrap infra"><a class="infra-card" href="../wholesale/"><span class="overline">FOR OPERATORS</span><h3>Wholesale production catalog</h3><p>Websites, audits, reports, automation and more, produced for your clients under your brand.</p><span class="svc-link">View catalog ${icon('arrow',18)}</span></a>
  <a class="infra-card" href="../local/"><span class="overline">FOR NC HOMES & BUSINESSES</span><h3>Local home services</h3><p>Cleaning, detailing, exterior washing and holiday lighting in Wilmington, Raleigh and Charlotte.</p><span class="svc-link">Request a service ${icon('arrow',18)}</span></a></div></section>`});

 const authPage=(route,title,mode)=>add(route.slice(1)+'index.html',{title,route,depth:1,robots:'noindex,follow',bodyClass:'auth-page',scripts:['nrs-config.js','nrs-client.js','auth.js'],desc:title+' to NiteRun Services.',
  content:`<section class="auth-wrap"><div class="auth-card" data-auth="${mode}">
   <span class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> ${mode==='signup'?'STARTER · FREE IN PILOT':'WELCOME BACK'}</span>
   <h1>${mode==='signup'?'Launch your business':'Log in'}</h1>
   <p class="muted">${mode==='signup'?'Create your account, then set up your business in a few minutes. No card required.':'Open your business workspace.'}</p>
   <form novalidate data-auth-form>
    <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required maxlength="180"></label>
    <label class="field"><span>Password</span><input name="password" type="password" autocomplete="${mode==='signup'?'new-password':'current-password'}" required minlength="${mode==='signup'?10:1}" maxlength="128"></label>
    ${mode==='signup'?`<label class="consent"><input type="checkbox" name="terms" required><span>I agree to the <a href="../legal/terms/">terms</a> and <a href="../legal/privacy/">privacy policy</a>, and understand there are no income guarantees.</span></label>`:''}
    <button class="btn btn-primary btn-block" type="submit">${mode==='signup'?'Create account':'Log in'}</button>
    <div class="form-status" role="status" aria-live="polite"></div>
   </form>
   <p class="auth-alt">${mode==='signup'?'Already have an account? <a href="../login/">Log in</a>':'New here? <a href="../signup/">Launch your business</a> · <button type="button" class="linklike" data-forgot>Forgot password?</button>'}</p>
  </div></section>`});
 authPage('/login/','Log in','login');authPage('/signup/','Launch your business','signup');

 const appShell=(route,title,bodyClass,script,main)=>add(route.slice(1)+'index.html',{title,route,depth:1,robots:'noindex,nofollow',bodyClass:'app-page '+bodyClass,scripts:['nrs-config.js','nrs-client.js',script],desc:title,content:main});
 add('enterprise/frontier/index.html',{title:'Universal frontier intelligence',route:'/enterprise/frontier/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','universal-frontier.mjs'],desc:'Private frontier gateway, funded compute and council evidence.',content:'<div class="app" data-universal-frontier><div class="app-loading">Loading frontier intelligence…</div></div>'});
 add('enterprise/evidence/index.html',{title:'Research to delivery',route:'/enterprise/evidence/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','evidence-delivery.mjs'],desc:'Private evidence-based acquisition, delivery quality and outcome intelligence.',content:'<div class="app" data-evidence-delivery><div class="app-loading">Loading evidence…</div></div>'});
 add('enterprise/intelligence/index.html',{title:'AI enterprise intelligence',route:'/enterprise/intelligence/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','ai-native-intelligence.mjs'],desc:'Private structured intelligence, workflow analysis and internal evidence review.',content:'<div class="app" data-ai-intelligence><div class="app-loading">Loading intelligence…</div></div>'});
 add('enterprise/portfolio/index.html',{title:'Enterprise portfolio',route:'/enterprise/portfolio/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','enterprise-portfolio.mjs'],desc:'Choose a versioned business model and provision a private enterprise workspace.',content:'<div class="app" data-enterprise-portfolio><div class="app-loading">Loading your portfolio…</div></div>'});
 add('client/commercial/index.html',{title:'Commercial operating workspace',route:'/client/commercial/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','commercial-engines.mjs'],desc:'Private commercial readiness, workforce, reconciliation and expansion intelligence.',content:'<div class="app" data-commercial-engines><div class="app-loading">Loading commercial evidence…</div></div>'});
 add('client/demand/index.html',{title:'Demand & referral workspace',route:'/client/demand/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','demand-allocation.mjs'],desc:'Private verified request ownership, customer choice and enterprise capacity.',content:'<div class="app" data-demand-allocation><div class="app-loading">Loading your referrals…</div></div>'});
 add('client/operations/index.html',{title:'Customer operations workspace',route:'/client/operations/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','bo-client.js'],desc:'Private, contract-scoped customer operations workspace.',content:'<div class="app" data-bo-client><div class="app-loading">Checking access…</div></div>'});
 appShell('/app/','Business workspace','dash','app.js',`<div class="app" data-app><div class="app-loading" data-loading>Loading your business…</div></div><noscript><p class="wrap">The workspace needs JavaScript.</p></noscript>`);
 add('admin/growth/index.html',{title:'Growth & market density',route:'/admin/growth/',depth:2,robots:'noindex,nofollow',bodyClass:'app-page admin',scripts:['nrs-config.js','nrs-client.js','growth-admin.js'],desc:'Private demand and market intelligence.',content:'<div class="app" data-growth-admin><div class="app-loading">Checking access…</div></div>'});
 appShell('/admin/','Control center','admin','admin.js',`<div class="app" data-admin><div class="app-loading" data-loading>Checking access…</div></div>`);
 const pub=(route,title,mode,robots,desc,body)=>add(route.slice(1)+'index.html',{title,route,depth:1,robots,bodyClass:'auth-page pub-page',scripts:['nrs-config.js','nrs-client.js','commerce.js'],desc,
  content:`<section class="auth-wrap"><div class="auth-card pub-card" data-commerce="${mode}">${body}</div></section>`});
 pub('/q/','Your quote','quote','noindex,nofollow','A private quote.',`<div data-out><p class="muted">Loading your quote…</p></div><noscript><p>This page needs JavaScript.</p></noscript>`);
 pub('/r/','Your deliverable','deliverable','noindex,nofollow','A private deliverable.',`<div data-out><p class="muted">Loading…</p></div><noscript><p>This page needs JavaScript.</p></noscript>`);
 pub('/buy/','Submit a purchasing request','buy','index,follow','Businesses: tell independent operators on NiteRun Services what you need to buy.',`
   <span class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> FOR BUSINESSES BUYING SERVICES</span>
   <h1>Tell us what you need.</h1>
   <p class="muted">Describe a real purchase you plan to make: a website, an audit, automation, content or research. We review every request. If an independent operator on the platform can fulfill it, we introduce you by email. No obligation, no cost to submit.</p>
   <form novalidate data-buy-form>
    <div class="grid2"><label class="field"><span>Company</span><input name="company" required minlength="2" maxlength="160" autocomplete="organization"></label>
    <label class="field"><span>Your name</span><input name="contact" required minlength="2" maxlength="120" autocomplete="name"></label></div>
    <div class="grid2"><label class="field"><span>Work email</span><input name="email" type="email" required maxlength="180" autocomplete="email"></label>
    <label class="field"><span>What kind of work</span><select name="category"><option value="website">Website</option><option value="audit">Website audit</option><option value="automation">Automation</option><option value="content">Content</option><option value="research">Research</option><option value="other">Other</option></select></label></div>
    <label class="field"><span>What do you need? (20+ characters)</span><textarea name="description" rows="4" required minlength="20" maxlength="2000"></textarea></label>
    <div class="grid2"><label class="field"><span>Budget (optional)</span><input name="budget" maxlength="120" placeholder="e.g. $500–$1,500"></label>
    <label class="field"><span>Location (optional)</span><input name="location" maxlength="120" placeholder="City, ST"></label></div>
    <label class="consent"><input type="checkbox" name="ok" required><span>I agree that NiteRun Services may share this request (without my contact details) with vetted operators and email me an introduction. <a href="../legal/privacy/">Privacy</a>.</span></label>
    <button class="btn btn-primary btn-block" type="submit">Submit request</button>
    <div class="form-status" role="status" aria-live="polite"></div>
   </form>`);
 const opsPage=(route,title,mode,robots,desc,body,extra='')=>add(route.slice(1)+'index.html',{title,route,depth:route.split('/').filter(Boolean).length,robots,bodyClass:'ops-page '+mode,
  scripts:['nrs-config.js','ops-public.js'],desc,content:body.replace('%BOX%',`data-ops="${mode}" data-slug="${route.startsWith('/clean/')?'coastal-cleaning':''}"`)+extra});
 const opsCard=(inner)=>`<section class="auth-wrap"><div class="auth-card pub-card wide" %BOX%>${inner}</div></section>`;
 opsPage('/clean/','Coastal Cleaning Co. · Home cleaning in Wilmington, NC','book','index,follow',
  'Recurring home cleaning in Wilmington, NC. Instant prices, the same vetted cleaner, a room-by-room checklist with photos, and you pay only after each visit passes review.',
  `<section class="hero ops-hero"><div class="wrap"><div class="eyebrow"><span class="eyebrow-rule"></span> COASTAL CLEANING CO. · WILMINGTON, NC</div>
   <h1>A clean home, on schedule. <em>Checked every visit.</em></h1>
   <p class="hero-lead">Book in two minutes. A vetted, insured cleaner follows a room-by-room checklist and photographs the result. You are charged only after the visit passes review.</p>
   <div class="hero-details"><span>${icon('check',17)} Instant prices</span><span>${icon('check',17)} Skip, pause or cancel anytime</span><span>${icon('check',17)} Pay after the visit</span></div></div></section>
   <section class="section"><div class="wrap ops-steps"><div><b>1</b><h3>Pick a plan</h3><p>Standard, deep or move-out cleaning; one time or every 1, 2 or 4 weeks.</p></div>
   <div><b>2</b><h3>Your cleaner arrives</h3><p>Independent, insured cleaners with ID on file. Same cleaner each visit when possible.</p></div>
   <div><b>3</b><h3>Checklist and photos</h3><p>Every room is ticked off and photographed before and after.</p></div>
   <div><b>4</b><h3>Then you pay</h3><p>Your saved card is charged after the visit passes review. Rate every visit.</p></div></div></section>
   <section class="section section-alt" id="book"><div class="wrap ops-book" %BOX%><div data-book><p class="muted">Loading prices…</p></div><noscript><p>Booking needs JavaScript. Email chayson@niterun.com.</p></noscript></div></section>
   <section class="section"><div class="wrap"><p class="muted">Cleaners: <a href="apply/">apply to work with Coastal Cleaning Co.</a> · Coastal Cleaning Co. is operated by NITE Run Delivery LLC on the NiteRun Services platform.</p></div></section>`);
 opsPage('/clean/apply/','Clean with Coastal Cleaning Co. · Independent cleaners, Wilmington NC','apply','index,follow',
  'Independent cleaners in Wilmington, NC: choose your jobs, get paid per completed visit. Apply in two minutes.',
  opsCard(`<span class="eyebrow eyebrow-dark"><span class="eyebrow-rule"></span> NOW ACCEPTING CLEANERS · WILMINGTON</span><h1>Clean with us.</h1>
   <p class="muted">Pick the jobs that fit your schedule. Each job shows its pay before you accept it. Paid per completed visit. You need your own liability insurance, a photo ID and a phone that takes photos.</p><div data-apply></div>`));
 opsPage('/book/','Book a service','book','noindex,follow','Book a service from an independent company on NiteRun.',
  `<section class="section"><div class="wrap ops-book" %BOX%><h1>Book a service</h1><div data-book><p class="muted">Loading prices…</p></div></div></section>`);
 opsPage('/book/apply/','Work with us','apply','noindex,follow','Apply as an independent provider.',opsCard(`<h1>Work with us</h1><p class="muted">Independent providers choose their jobs and are paid per completed visit.</p><div data-apply></div>`));
 opsPage('/clean/job/','Your jobs','job','noindex,nofollow','Provider job page.',opsCard(`<p class="muted">Loading your jobs…</p>`));
 opsPage('/clean/manage/','Your cleaning plan','manage','noindex,nofollow','Manage your cleaning plan.',opsCard(`<p class="muted">Loading your plan…</p>`));
 opsPage('/own/','Own a service company on NiteRun','own','index,follow',
  'Own an independent service company (cleaning, rental turnovers, detailing, lawn care) run on NiteRun’s operating platform. Disclosure document before any agreement.',
  `<section class="hero ops-hero"><div class="wrap"><div class="eyebrow"><span class="eyebrow-rule"></span> NITERUN ENTERPRISE NETWORK</div>
   <h1>Own the company. <em>The platform runs the operations.</em></h1>
   <p class="hero-lead">You own an independent service company in your area. NiteRun provides the operating system we use for our own company: booking and recurring billing, contractor hiring and credentials, scheduling, checklist and photo quality control, and profit tracking per visit.</p><div class="hero-actions"><a class="btn btn-primary" href="../enterprise/portfolio/">Start a free private enterprise workspace</a></div><p class="muted small">Private setup is not a purchase, franchise agreement or commercial launch. Ownership offers and paid operations remain subject to separate requirements.</p></div></section>
   <section class="section"><div class="wrap ops-steps"><div><b>1</b><h3>Apply</h3><p>Free. Tell us your market and the kind of company you want to run.</p></div>
   <div><b>2</b><h3>Disclosure document</h3><p>You receive the full franchise disclosure document and confirm receipt.</p></div>
   <div><b>3</b><h3>Waiting period</h3><p>At least 14 days to review it with your own attorney or accountant. No payment or signature before then.</p></div>
   <div><b>4</b><h3>Launch</h3><p>Your storefront, hiring page and operations dashboard go live under your company's name.</p></div></div></section>
   <section class="section section-alt"><div class="wrap ops-own"><div><h2>What you operate</h2><ul class="ticks plain"><li>Customers book and subscribe on your storefront</li><li>Contractors apply, upload insurance and claim jobs</li><li>Every visit: checklist, before/after photos, review before the card is charged</li><li>A 24/7 operations loop schedules visits and flags what needs you</li><li>Your numbers: revenue, provider cost, fees and profit per visit</li></ul>
   <p class="muted small">We do not publish income or earnings figures. Results depend on your market, your pricing and how you run the company.</p><div data-own-offer></div></div>
   <div class="auth-card pub-card" %BOX%><h2>Apply</h2><div data-own-form></div></div></div></section>`);
 opsPage('/own/disclosure/','Franchise disclosure','disclosure','noindex,nofollow','Franchise disclosure document receipt.',opsCard(`<p class="muted">Loading…</p>`));
 add('404.html',{title:'Page not found',route:'/404.html',depth:0,robots:'noindex,follow',desc:'Page not found.',
  content:hero('ERROR 404','Wrong turn.<br><em>Right place.</em>','That address is not here.',`<a class="btn btn-primary" href="/">Back home ${icon('arrow',19)}</a> <a class="btn btn-outline" href="/local/">Local services</a>`)});
 return pages;
}
