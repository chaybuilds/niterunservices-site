// NiteRun Services: the independent business workspace.
// Everything shown is live data from the database. Untrusted text is always rendered with textContent.
(function(){
 const root=document.querySelector('[data-app]');if(!root)return;
 const {auth,db,runWorker,runAudit,newKey}=window.NRS;
 const BASE=location.pathname.replace(/app\/?$/,'');
 let insights,requests,venture,market;
 const INDUSTRIES={restaurants:'Restaurants',cafes:'Cafes',dentists:'Dental practices',gyms:'Gyms & fitness',auto_repair:'Auto repair',hair_salons:'Hair salons',
  beauty:'Beauty businesses',real_estate:'Real estate offices',law_firms:'Law firms',accountants:'Accounting firms',insurance_agents:'Insurance agencies',
  hotels:'Hotels',veterinary:'Veterinary clinics',car_dealers:'Car dealerships',contractors:'Trades & contractors'};
 const METRICS={qualified_conversations:'Qualified sales conversations',qualified_opportunities:'Qualified opportunities',meetings_booked:'Meetings booked',delivered_audits:'Delivered audits',paying_clients:'Paying clients'};
 const MAT={planned:['Planned','st-plan'],in_development:['In development','st-dev'],implemented:['Implemented','st-dev'],tested:['Tested','st-live'],commercially_available:['Commercially available','st-live'],independently_verified:['Independently verified','st-gold']};
 const DEPTS=['Research','Sales','Marketing','Production','Procurement','Operations','Financial','Intelligence'];
 const NAV=[['overview','Overview'],['marketplace','Opportunity marketplace'],['identity','1 · Identity & objectives'],['offerings','2 · Catalog & offerings'],['offer-studio','Offer studio'],['workforce','3 · AI workforce'],['review-workforce','Recurring missions'],['opportunities','4 · Opportunities'],['acquisition','Customer acquisition'],
  ['pipeline','5 · Sales pipeline'],['orders','6 · Orders & fulfillment'],['performance','7 · Performance'],['intelligence','8 · Intelligence'],
  ['activity','Activity & evidence'],['network','Distribution network'],['membership','Membership'],['settings','Settings'],['support','Support']];
 const S={user:null,admin:false,defs:[],catalog:[],caps:[],dist:[],apps:[],ws:null,workspaces:[],profile:null,inst:[],obj:[],runs:[],opps:[],aps:[],audit:[],ctl:null,
  offerings:[],orders:[],fin:[],props:[],busy:new Set()};

 // ---------- helpers (never innerHTML with data)
 function h(tag,attrs,...kids){const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;
   if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v)}
  for(const k of kids.flat()){if(k==null||k===false)continue;el.append(k instanceof Node?k:document.createTextNode(String(k)))}
  return el}
 const fmt=t=>t?new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';
 const usd=c=>(c<0?'-':'')+'$'+(Math.abs(c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const pill=(t,c)=>h('span',{class:'st '+c},t);
 const SC={queued:'st-dev',running:'st-dev',producing:'st-dev',requested:'st-dev',succeeded:'st-live',delivered:'st-live',failed:'st-bad',cancelled:'st-plan',pending:'st-dev',
  approved:'st-live',rejected:'st-plan',active:'st-live',paused:'st-dev',revoked:'st-bad',new:'st-plan',qualified:'st-live',approved_for_outreach:'st-live',proposed:'st-dev',accepted:'st-live',dismissed:'st-plan',
  submitted:'st-dev',under_review:'st-dev',declined:'st-plan'};
 const sp=s=>pill(String(s).replace(/_/g,' '),SC[s]||'st-plan');
 const toast=(msg,kind='')=>{let t=document.querySelector('.app-toast');if(!t){t=h('div',{class:'app-toast',role:'status','aria-live':'polite'});document.body.append(t)}
  t.className='app-toast show '+kind;t.textContent=msg;clearTimeout(t._t);t._t=setTimeout(()=>t.className='app-toast',4500)};
 const errMsg=e=>(e&&e.message)||'Something went wrong.';
 async function guard(key,fn){if(S.busy.has(key))return;S.busy.add(key);try{return await fn()}catch(e){toast(errMsg(e),'bad')}finally{S.busy.delete(key)}}
 const field=(label,input,hint)=>h('label',{class:'field'},h('span',{},label),input,hint?h('small',{class:'muted'},hint):null);
 const card=(title,...kids)=>h('section',{class:'panel'},title?h('h2',{},title):null,...kids);
 const empty=t=>h('p',{class:'empty'},t);
 const head=(t,sub,...extra)=>h('div',{class:'page-head'},h('div',{},h('h1',{},t),sub?h('p',{class:'muted'},sub):null),...extra);
 const manager=()=>['owner','admin'].includes(S.ws&&S.ws.role);
 const item=id=>S.catalog.find(c=>c.id===id)||{name:id,retail_cents:0,wholesale_cents:0};
 const def=()=>S.defs.find(d=>d.id===(S.profile?S.profile.business_type:'digital-agency'))||S.defs[0];
 const save=k=>{try{return localStorage.getItem(k)}catch{return null}};
 const store=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
 const brand=()=>(S.profile&&S.profile.brand_name)||(S.ws&&S.ws.name)||'Your business';

 // ---------- data
 async function load(){
  const ticket=requests.begin(),workspaceId=S.ws.id;
  const w='workspace_id=eq.'+workspaceId;
  const r=await Promise.all([db.select('nrs_business_profiles',w+'&select=*'),db.select('nrs_service_instances',w+'&select=*'),
   db.select('nrs_objectives',w+'&order=created_at.desc&select=*'),db.select('nrs_workflow_runs',w+'&order=created_at.desc&limit=40&select=*'),
   db.select('nrs_opportunities',w+'&order=score.desc,name.asc&limit=300&select=*'),db.select('nrs_approvals',w+'&order=created_at.desc&limit=150&select=*'),
   db.select('nrs_audit_events',w+'&order=id.desc&limit=150&select=*'),db.select('nrs_controls','id=eq.1&select=global_execution_enabled,reason'),
   db.select('nrs_offerings',w+'&select=*'),db.select('nrs_orders',w+'&order=created_at.desc&limit=200&select=*'),
   db.select('nrs_financial_entries',w+'&order=occurred_on.desc,created_at.desc&limit=500&select=*'),db.select('nrs_proposals',w+'&order=created_at.desc&limit=100&select=*'),
   db.select('nrs_workspaces','id=eq.'+workspaceId+'&select=*')]);
  if(!requests.isCurrent(ticket)||S.ws.id!==workspaceId)return false;
  if(!r[12][0]||r[12][0].id!==workspaceId)throw new Error('Workspace access is no longer available.');
  [S.profile]=r[0];S.inst=r[1];S.obj=r[2];S.runs=r[3];S.opps=r[4];S.aps=r[5];S.audit=r[6];S.ctl=r[7][0]||null;S.offerings=r[8];S.orders=r[9];S.fin=r[10];S.props=r[11];
  S.ws={...r[12][0],role:S.ws.role};
  return true;
 }
 async function refresh(){if(await load())await render()}

 // ---------- boot
 async function boot(){
  try{
   [insights,venture,market]=await Promise.all([import('./workspace-insights.js'),import('./entrepreneurship.js'),import('./opportunity-marketplace.js')]);requests=insights.latestRequest();
   S.user=await auth.user();
   if(!S.user){location.replace(BASE+'login/'+location.search);return}
   const [defs,cat,caps,dist,mem,adm,apps]=await Promise.all([db.select('nrs_service_definitions','select=*'),db.select('nrs_catalog_items','select=*&order=sort.asc'),
    db.select('nrs_capabilities','select=*&order=department.asc,id.asc'),db.select('nrs_distribution_offers','select=*'),
    db.select('nrs_memberships','user_id=eq.'+S.user.id+'&select=workspace_id,role'),db.select('nrs_admins','user_id=eq.'+S.user.id+'&select=user_id'),
    db.select('nrs_partner_applications','submitted_by=eq.'+S.user.id+'&order=created_at.desc&select=*')]);
   S.defs=defs.sort((a,b)=>(a.definition.letter||'').localeCompare(b.definition.letter||''));
   S.catalog=cat;S.caps=caps;S.dist=dist;S.admin=adm.length>0;S.apps=apps;
   if(mem.length){
    const wss=await db.select('nrs_workspaces','id=in.('+mem.map(m=>m.workspace_id).join(',')+')&select=*&order=created_at.asc');
    S.workspaces=wss.map(w=>({...w,role:(mem.find(m=>m.workspace_id===w.id)||{}).role}));
    S.ws=S.workspaces.find(w=>w.id===save('nrs_ws'))||S.workspaces[0];
    if(S.ws)await load();
   }
   if(!S.ws||!S.inst.length||!S.obj.length||!S.profile){
    if(new URLSearchParams(location.search).get('apply')==='partner'&&!S.ws)return partnerOnly();
    if(S.ws||new URLSearchParams(location.search).has('type'))return launch();
    return welcomeMarket();
   }
   window.addEventListener('hashchange',render);render();
   if(S.runs.some(r=>['queued','running'].includes(r.state))||S.orders.some(o=>['requested','producing'].includes(o.status)))poll();
  }catch(e){root.replaceChildren(h('div',{class:'app-loading'},h('p',{},'Could not load your workspace: '+errMsg(e)),
   h('button',{class:'btn btn-primary',onclick:()=>location.reload()},'Try again'),' ',h('button',{class:'btn btn-outline-dark',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')))}
 }

 // ---------- launch wizard: model → identity → market & objective → offerings → limits → authority → plan
 function launch(entry={}){
  const q=new URLSearchParams(location.search);
  const p=S.profile||{};const o=S.obj[0]||{};
  const requested=entry.model||q.get('type');
  const f={type:(requested&&S.defs.some(d=>d.id===requested&&d.availability==='staging_pilot'))?requested:'digital-agency',
   brand:p.brand_name||(S.ws?S.ws.name:''),tagline:p.tagline||'',description:p.description||'',website:p.website||'',email:p.contact_email||S.user.email||'',
   industry:'dentists',city:'',state:'NC',radius:10,metric:'paying_clients',target:3,deadline:'',
   pitch:o.offer||'We help local businesses fix the website problems that cost them customers, starting with a free audit.',
   offer:new Set([entry.itemId||'website-audit'].filter(id=>S.catalog.some(c=>c.id===id&&c.open===true))),prices:{},budget:0,restrictions:'',mode:'supervised'};
  let step=entry.model==='digital-agency'&&!S.ws?1:0;const steps=['Business model','Identity','Market & objective','Offerings','Limits','Authority','Launch plan'];
  const wrap=h('div',{class:'onb'});root.replaceChildren(wrap);
  const inp=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=f[k]??'';el.addEventListener('input',()=>{f[k]=el.type==='number'?Number(el.value):el.value});return el};
  const sel=(k,opts)=>{const el=h('select',{},...Object.entries(opts).map(([v,t])=>h('option',{value:v,selected:String(f[k])===v},t)));el.addEventListener('change',()=>f[k]=el.value);return el};
  function view(){
   const b=h('div',{class:'onb-body'});
   if(step===0)b.append(h('h2',{},'Which business will you operate?'),h('p',{class:'muted'},'Every model runs on the same infrastructure. Only models that can deliver today can be launched.'),
    h('div',{class:'onb-svcs'},...S.defs.map(d=>{const ok=d.availability==='staging_pilot';const D=d.definition;
     return h('label',{class:'onb-svc'+(ok?'':' disabled')},h('input',{type:'radio',name:'m',value:d.id,checked:f.type===d.id&&ok,disabled:!ok,onchange:()=>f.type=d.id}),
      h('div',{},h('strong',{},(D.letter?D.letter+' · ':'')+d.name),' ',pill(ok?'Open (pilot)':d.availability==='planned'?'Planned':'In development',ok?'st-live':d.availability==='planned'?'st-plan':'st-dev'),h('p',{},D.tagline)))})));
   if(step===1)b.append(h('h2',{},'Establish your business identity'),h('p',{class:'muted'},'This is your brand. Reports and outreach go out under this name, not NITERUN’s.'),
    field('Business name',inp('brand',{maxlength:80,placeholder:'e.g. Coastal Digital Solutions'})),field('Tagline (optional)',inp('tagline',{maxlength:160,placeholder:'Websites that bring in customers'})),
    field('What does your business do? (optional)',inp('description',{tag:'textarea',rows:3,maxlength:1200})),
    h('div',{class:'grid2'},field('Website (optional)',inp('website',{maxlength:300,placeholder:'yourbusiness.com'})),field('Contact email shown on reports',inp('email',{type:'email',maxlength:180}))));
   if(step===2)b.append(h('h2',{},'Target market and first objective'),
    h('div',{class:'grid3'},field('City',inp('city',{maxlength:60,placeholder:'Wilmington'})),field('State',inp('state',{maxlength:2})),field('Radius (km)',inp('radius',{type:'number',min:1,max:40}))),
    h('div',{class:'grid2'},field('Customers you want to serve',sel('industry',INDUSTRIES)),field('Deadline (optional)',inp('deadline',{type:'date'}))),
    h('div',{class:'grid2'},field('Outcome to measure',sel('metric',METRICS)),field('Target',inp('target',{type:'number',min:1,max:10000}))),
    field('Your pitch in one or two sentences',inp('pitch',{tag:'textarea',rows:3,maxlength:600}),'Used in outreach drafts until an audit gives the workforce specifics.'));
   if(step===3){b.append(h('h2',{},'Select what your business will sell'),h('p',{class:'muted'},'Wholesale production from the NITERUN network. Set your own retail price. Items not open yet can be listed but not ordered.'));
    const t=h('div',{class:'stack'});for(const c of S.catalog){const pr=h('input',{type:'number',min:0,step:1,class:'price-in','aria-label':'Your price for '+c.name});pr.value=String((f.prices[c.id]??c.retail_cents)/100);
     pr.addEventListener('input',()=>f.prices[c.id]=Math.round(Number(pr.value||0)*100));
     t.append(h('label',{class:'onb-svc'},h('input',{type:'checkbox',checked:f.offer.has(c.id),onchange:e=>e.target.checked?f.offer.add(c.id):f.offer.delete(c.id)}),
      h('div',{class:'grow'},h('strong',{},c.name),' ',c.open?pill('Open for orders','st-live'):pill('Not open yet','st-plan'),h('p',{},c.description),
       h('p',{class:'small'},'Wholesale '+usd(c.wholesale_cents)+(c.billing==='monthly'?'/mo':'')+' · your price $',pr))))}
    b.append(t,h('p',{class:'muted small'},S.dist.length?'Distribution offers can be added from the Distribution network section.':'No authorized distribution offers exist yet. Partners are applying.'))}
   if(step===4)b.append(h('h2',{},'Budget, resources and restrictions'),field('Monthly budget for paid tools (USD)',inp('budget',{type:'number',min:0,max:100000}),'The pilot spends nothing. This cap applies when paid tools exist.'),
    field('What must your workforce never do?',inp('restrictions',{tag:'textarea',rows:3,maxlength:1000,placeholder:'No cold calls. Only contact businesses with a website.'})));
   if(step===5)b.append(h('h2',{},'Activate your AI workforce'),...[['research','Research mode','Discover, verify, audit and draft. No external action.'],['supervised','Supervised execution','Same, and every external action waits for your approval. You send messages until email is connected.']]
    .map(([v,t,d])=>h('label',{class:'onb-svc'},h('input',{type:'radio',name:'mode',value:v,checked:f.mode===v,onchange:()=>f.mode=v}),h('div',{},h('strong',{},t),h('p',{},d)))),
    h('label',{class:'onb-svc disabled'},h('input',{type:'radio',disabled:true}),h('div',{},h('strong',{},'Bounded autonomy '),pill('Not available','st-plan'),h('p',{},'Unlocks after supervised execution is proven.'))));
   if(step===6){const D=(S.defs.find(d=>d.id===f.type)||{}).definition||{};b.append(h('h2',{},'Your launch plan'),h('ol',{class:'plan'},
    h('li',{},'Launch ',h('b',{},f.brand),' as an ',h('b',{},D.name||f.type),'.'),
    h('li',{},'Offer ',h('b',{},[...f.offer].map(id=>item(id).name).join(', ')||'nothing yet'),' at your prices.'),
    h('li',{},'Research: find ',h('b',{},INDUSTRIES[f.industry]),' within ',String(f.radius),' km of ',h('b',{},f.city+', '+String(f.state).toUpperCase()),' and verify their websites.'),
    h('li',{},'Production: audit prospects’ websites on request and produce reports under your brand.'),
    h('li',{},'Sales: draft outreach from real findings; ',f.mode==='supervised'?'every draft waits for your approval.':'drafts only, no action.'),
    h('li',{},'Track: record what clients pay; measure ',h('b',{},f.target+' '+METRICS[f.metric].toLowerCase()),f.deadline?' by '+f.deadline:'','.'),
    h('li',{},'Improve: intelligence proposes new offerings and actions from your verified results.')),
    h('p',{class:'muted'},'Limits: 10 research runs and 30 production orders per day. Restrictions: '+(f.restrictions||'none set')+'.'))}
   const err=h('div',{class:'form-status',role:'status','aria-live':'polite'});
   const back=h('button',{class:'btn btn-outline-dark',type:'button',disabled:step===0,onclick:()=>{step--;view()}},'Back');
   const next=h('button',{class:'btn btn-primary',type:'button'},step===steps.length-1?'Launch my business':'Continue');
   next.addEventListener('click',async()=>{
    const bad=check();if(bad){err.className='form-status error';err.textContent=bad;return}
    if(step<steps.length-1){step++;return view()}
    next.disabled=true;err.className='form-status pending';err.textContent='Launching…';
    try{
     if(!S.ws){const id=await db.rpc('nrs_create_workspace',{p_name:f.brand.trim()});S.ws={id,name:f.brand,role:'owner'};store('nrs_ws',id)}
     await db.rpc('nrs_upsert_business_profile',{p_workspace:S.ws.id,p_type:f.type,p_brand:f.brand.trim(),p_tagline:f.tagline,p_description:f.description,p_website:f.website,p_email:f.email,
      p_markets:[{city:f.city.trim(),state:String(f.state).trim().toUpperCase(),industry:f.industry,radius_km:Number(f.radius)}]});
     const inst=await db.rpc('nrs_activate_service',{p_workspace:S.ws.id,p_service:f.type,p_mode:f.mode});
     await db.rpc('nrs_create_objective',{p_instance:inst,p_title:`${METRICS[f.metric]}: ${INDUSTRIES[f.industry]} in ${f.city.trim()}`.slice(0,140),p_metric:f.metric,p_target:Number(f.target),
      p_deadline:f.deadline||null,p_offer:f.pitch.trim(),p_icp:{industry:f.industry,city:f.city.trim(),state:String(f.state).trim().toUpperCase(),radius_km:Number(f.radius)},
      p_budget_cents:Math.round(Number(f.budget||0)*100),p_restrictions:f.restrictions.trim()});
     for(const id of f.offer)await db.rpc('nrs_set_offering',{p_workspace:S.ws.id,p_source:'wholesale',p_item:id,p_retail_cents:f.prices[id]??item(id).retail_cents,p_active:true});
     try{await db.rpc('nrs_generate_proposals',{p_workspace:S.ws.id})}catch{}
     history.replaceState(null,'',BASE+'app/#'+(entry.after==='marketplace'?'marketplace':'overview'));location.reload();
    }catch(e){next.disabled=false;err.className='form-status error';err.textContent=errMsg(e)}
   });
   wrap.replaceChildren(h('div',{class:'onb-head'},!S.ws&&step===0?h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:welcomeMarket},'Explore opportunities first'):null,h('span',{class:'eyebrow eyebrow-dark'},'LAUNCH · STEP '+(step+1)+' OF '+steps.length),
    h('ol',{class:'onb-steps'},...steps.map((s,i)=>h('li',{class:i===step?'on':i<step?'done':''},s)))),b,h('div',{class:'onb-actions'},back,next),err);
   const first=b.querySelector('input:not([disabled]),select,textarea');if(first)first.focus();
  }
  function check(){
   if(!S.defs.some(d=>d.id===f.type&&d.availability==='staging_pilot'))return 'No supported pilot business model is available.';
   if(step===1){if(f.brand.trim().length<2)return 'Enter your business name.';if(f.email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email))return 'Enter a valid contact email.'}
   if(step===2){if(f.city.trim().length<2)return 'Enter a city.';if(!/^[A-Za-z]{2}$/.test(String(f.state).trim()))return 'Use a 2-letter state code.';if(!(f.radius>=1&&f.radius<=40))return 'Radius must be 1–40 km.';
    if(!(f.target>=1))return 'Target must be at least 1.';if(f.pitch.trim().length<10)return 'Write your pitch (10+ characters).';if(f.deadline&&new Date(f.deadline)<new Date(new Date().toDateString()))return 'Deadline is in the past.'}
   return null}
  if(S.ws&&S.profile)step=2;
  view();
 }
 function partnerOnly(){root.replaceChildren(h('div',{class:'onb'},network(true)))}

 // ---------- background work
 let polling=null,pollBusy=false;
 function poll(){if(polling)return;polling=setInterval(async()=>{
  if(pollBusy||S.busy.size)return;
  pollBusy=true;
  try{if(!await load())return;
   const page=(location.hash.slice(1)||'overview').split('/')[0];
   // Only update read-only views automatically. Never discard unsaved edits.
   if(['overview','workforce'].includes(page))await render();
   if(!S.runs.some(r=>['queued','running'].includes(r.state))&&!S.orders.some(o=>['requested','producing'].includes(o.status))){clearInterval(polling);polling=null;if(!['overview','workforce'].includes(page))toast('Background work updated. Refresh this section to see the latest status.','good')}
  }catch(e){/* The next bounded poll or manual refresh may recover. */}finally{pollBusy=false}
 },4000)}
 async function research(runId,token){toast('Research department working. Usually 20–60 seconds.');poll();
  const w=await runWorker(runId,token);await refresh();
  if(w.data&&w.data.ok)toast(w.data.summary?`Found ${w.data.summary.kept} businesses, ${w.data.summary.verified} verified websites.`:'No businesses found in that market.','good');
  else toast('Research did not finish: '+((w.data&&(w.data.error||w.data.reason))||'worker unavailable')+'. You can retry.','bad')}
 const startRun=o=>guard('run'+o.id,async()=>{if(blocked()||!S.obj.some(x=>x.id===o.id&&x.status==='active'&&S.inst.some(i=>i.id===x.instance_id&&i.status==='active')))throw new Error('Research is not authorized for this objective.');const r=await db.rpc('nrs_request_run',{p_objective:o.id,p_idempotency_key:newKey()});await refresh();await research(r.run_id,r.claim_token)});
 const retryRun=r=>guard('retry'+r.id,async()=>{if(blocked())throw new Error('Execution is paused or unavailable.');const x=await db.rpc('nrs_retry_run',{p_run:r.id});await refresh();await research(x.run_id,x.claim_token)});
 async function produce(orderId){toast('Production department auditing the website…');poll();
  const r=await runAudit(orderId);await refresh();
  if(r.data&&r.data.ok){toast('Audit delivered. Score '+r.data.score+'/100.','good');location.hash='report/'+orderId}
  else toast('Audit did not finish: '+String((r.data&&(r.data.error||r.data.reason))||'worker unavailable').replace(/_/g,' ')+'. You can retry.','bad')}
 const orderAudit=(opp,url,client)=>guard('audit'+(opp||url),async()=>{
  if(blocked()||!S.catalog.some(c=>c.id==='website-audit'&&c.open===true))throw new Error('Audit production is not available.');
  if(opp&&!S.opps.some(o=>o.id===opp&&o.status!=='rejected'&&o.website))throw new Error('This prospect is not eligible for an audit.');
  const off=S.offerings.find(x=>x.item_id==='website-audit'&&x.active);
  const id=await db.rpc('nrs_create_order',{p_workspace:S.ws.id,p_item:'website-audit',p_opportunity:opp||null,p_url:url||null,p_client_name:client||null,p_retail_cents:off?off.retail_cents:null});
  await refresh();await produce(id)});
 const retryOrder=o=>guard('ro'+o.id,async()=>{if(blocked())throw new Error('Execution is paused or unavailable.');if(o.status!=='requested')await db.rpc('nrs_retry_order',{p_order:o.id});await refresh();await produce(o.id)});

 // ---------- journey
 function journey(){
  const dec=S.aps.some(a=>a.status!=='pending'),steps=[
   ['Launch',true,'settings'],['Identity',!!S.profile&&S.obj.length>0,'identity'],['Offerings',S.offerings.some(o=>o.active),'offerings'],
   ['Workforce',S.inst.some(i=>i.status==='active'),'workforce'],['Discover',S.runs.some(r=>r.state==='succeeded'),'workforce'],
   ['Coordinate',dec||S.orders.length>0,'opportunities'],['Track',S.fin.length>0,'performance'],['Improve',S.props.some(p=>p.status!=='proposed'),'intelligence']];
  const nextI=steps.findIndex(s=>!s[1]);
  return {nextI,el:h('div',{class:'journey-mini'},...steps.map(([t,done,href],i)=>h('a',{class:'jm'+(done?' done':'')+(i===nextI?' next':''),href:'#'+href},h('i',{},done?'✓':String(i+1)),t)))}}
 const NEXT={1:'Finish your identity and first objective.',2:'Choose what your business sells in Catalog & offerings.',3:'Activate the business model in AI workforce.',
  4:'Run research on your objective to discover real businesses.',5:'Audit a prospect’s website or approve an outreach draft.',6:'Record what a client paid in Performance.',7:'Review the intelligence proposals.'};

 // ---------- views
 function banner(){const out=[];
  if(S.ctl&&!S.ctl.global_execution_enabled)out.push(h('div',{class:'alert bad'},'Platform-wide emergency stop is on. No work can run. ',S.ctl.reason||''));
  if(S.ws.paused)out.push(h('div',{class:'alert warn'},'This business is paused. Resume it in Settings.'));return out}
 const blocked=()=>!manager()||S.ws.paused||S.ctl?.global_execution_enabled!==true;
 function totals(){return insights.summarizeLedger(S.fin,S.ws.id).combined}
 function objectiveCard(o){
  const runs=S.runs.filter(r=>r.objective_id===o.id),last=runs[0],active=runs.some(r=>['queued','running'].includes(r.state));
  return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},o.title),h('p',{class:'muted'},`${INDUSTRIES[o.icp.industry]||o.icp.industry} · ${o.icp.city}, ${o.icp.state} · ${o.icp.radius_km} km`)),sp(o.status)),
   h('div',{class:'obj-meta'},h('span',{},'Target: ',h('b',{},`${o.target_value} ${(METRICS[o.metric]||o.metric).toLowerCase()}`),o.deadline?' by '+o.deadline:'')),
   h('p',{class:'obj-offer'},'Pitch: ',o.offer),o.restrictions?h('p',{class:'muted small'},'Never: '+o.restrictions):null,
   h('div',{class:'obj-foot'},h('button',{class:'btn btn-primary btn-sm',disabled:active||blocked()||o.status!=='active'||!S.inst.some(i=>i.id===o.instance_id&&i.status==='active'),onclick:()=>startRun(o)},active?'Research running…':'Run research'),
    last?h('span',{class:'muted'},'Last run ',sp(last.state),' ',fmt(last.created_at)):h('span',{class:'muted'},'Not run yet')))}
 function proposalCard(p){
  const est=p.est_units&&p.est_retail_cents!=null?h('p',{class:'small'},'Illustrative estimate, not revenue: ',p.est_units+' × ('+usd(p.est_retail_cents)+' retail − '+usd(p.est_wholesale_cents||0)+' wholesale) = ',h('b',{},usd(p.est_units*((p.est_retail_cents||0)-(p.est_wholesale_cents||0))))):null;
  const ev=p.evidence||{};const n=(ev.opportunity_ids||ev.deliverable_ids||[]).length;
  return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},p.title),h('p',{class:'muted small'},p.kind.replace('_',' ')+' · confidence '+p.confidence+' · engine '+p.engine)),sp(p.status)),
   h('p',{},p.rationale),est,n?h('p',{class:'muted small'},'Based on '+n+' record(s) in your workspace.'):null,ev.note?h('p',{class:'muted small'},ev.note):null,
   p.status==='proposed'&&manager()?h('div',{class:'obj-foot'},h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('p'+p.id,async()=>{await db.rpc('nrs_decide_proposal',{p_proposal:p.id,p_decision:'accepted'});await refresh();toast('Accepted.','good')})},'Accept'),
    h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('p'+p.id,async()=>{await db.rpc('nrs_decide_proposal',{p_proposal:p.id,p_decision:'dismissed'});await refresh()})},'Dismiss')):null)}
 function overview(){
  const j=journey(),q=insights.workspaceInsights(S),t=q.finance.combined;
  const k=(n,l)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l));
  const open=S.props.filter(p=>p.status==='proposed'),act=S.obj.filter(o=>o.status==='active');
  return [head(brand(),(def()?def().name:'')+(S.profile&&S.profile.tagline?' · '+S.profile.tagline:'')),...banner(),
   card('Your business journey',j.el,j.nextI>=0?h('p',{class:'muted'},'Next: ',h('b',{},NEXT[j.nextI]||'')):h('p',{class:'muted'},'Every step has been completed at least once. Keep improving from evidence.')),
   card('Discover and pursue',h('p',{class:'muted'},'Find a starting opportunity, choose an offering and pursue your next measurable commercial step.'),h('div',{class:'row-actions venture-actions'},h('a',{class:'btn btn-primary btn-sm',href:'#marketplace'},'Explore opportunities'),h('a',{class:'btn btn-outline-dark btn-sm',href:'#offer-studio'},'Build an offer'),h('a',{class:'btn btn-outline-dark btn-sm',href:'#acquisition'},'Customer acquisition'))),
   card('Action center',h('p',{class:'muted'},'Prioritized next steps based on your current workspace records. Nothing is executed automatically.'),h('div',{class:'stack'},...q.actions.slice(0,6).map(a=>h('div',{class:'svc-row'},h('div',{},h('h3',{},a.title),h('p',{class:'muted'},a.detail)),h('a',{class:'btn btn-outline-dark btn-sm',href:a.href},a.label))))),
   h('div',{class:'kpis'},k(S.opps.length,'Prospects discovered'),k(S.opps.filter(o=>o.website_verified).length,'Websites verified'),k(S.orders.filter(o=>o.status==='delivered').length,'Orders delivered'),
    k(S.aps.filter(a=>a.status==='pending').length,'Awaiting approval'),h('div',{class:'kpi'},h('strong',{class:'money'},usd(t.revenue)),h('span',{},'Revenue recorded'))),
   q.samples.length?h('p',{class:'muted small'},'Dashboard counts use loaded records; the '+q.samples.join(', ')+' view may be limited.'):null,
   card('Financial evidence',h('div',{class:'kpis'},k(usd(q.finance.reported.revenue+q.finance.reported.commission_income),'Self-reported income'),k(usd(q.finance.verified.revenue+q.finance.verified.commission_income),'Verified income'),k(q.counts.readyOffers,'Available selected offerings')),h('p',{class:'muted small'},'Income here is recorded gross revenue and commission income, not profit or a payout.')),
   card('Active objectives',act.length?h('div',{class:'stack'},...act.map(objectiveCard)):empty('No active objectives.')),
   card('Open proposals',open.length?h('div',{class:'stack'},...open.slice(0,3).map(proposalCard)):empty('No open proposals. Generate them in Intelligence.'))]}
 function objectiveForm(){
  const inst=S.inst.find(x=>x.status==='active');if(!inst)return h('p',{class:'muted'},'Activate your business model in AI workforce to add objectives.');
  const m=(S.profile&&S.profile.target_markets&&S.profile.target_markets[0])||{};
  const f={metric:'paying_clients',target:3,industry:m.industry||'dentists',city:m.city||'',state:m.state||'NC',radius:10,pitch:(S.obj[0]||{}).offer||''};
  const i=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=f[k];el.addEventListener('input',()=>f[k]=el.type==='number'?Number(el.value):el.value);return el};
  const s=(k,o)=>{const el=h('select',{},...Object.entries(o).map(([a,b])=>h('option',{value:a,selected:f[k]===a},b)));el.addEventListener('change',()=>f[k]=el.value);return el};
  return h('details',{class:'mt'},h('summary',{class:'linklike'},'+ Add an objective'),h('div',{class:'stack mt'},
   h('div',{class:'grid3'},field('City',i('city',{maxlength:60})),field('State',i('state',{maxlength:2})),field('Radius (km)',i('radius',{type:'number',min:1,max:40}))),
   h('div',{class:'grid3'},field('Customers',s('industry',INDUSTRIES)),field('Outcome',s('metric',METRICS)),field('Target',i('target',{type:'number',min:1}))),
   field('Pitch',i('pitch',{tag:'textarea',rows:2,maxlength:600})),
   h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('obj',async()=>{
    await db.rpc('nrs_create_objective',{p_instance:inst.id,p_title:`${METRICS[f.metric]}: ${INDUSTRIES[f.industry]} in ${f.city}`.slice(0,140),p_metric:f.metric,p_target:Number(f.target),p_deadline:null,
     p_offer:f.pitch,p_icp:{industry:f.industry,city:f.city,state:String(f.state).toUpperCase(),radius_km:Number(f.radius)},p_budget_cents:0,p_restrictions:(S.obj[0]||{}).restrictions||''});
    await refresh();toast('Objective created.','good')})},'Create objective')))}
 function identity(){
  const p=S.profile||{};const v={brand:p.brand_name||S.ws.name,tagline:p.tagline||'',description:p.description||'',website:p.website||'',email:p.contact_email||'',type:p.business_type||'digital-agency'};
  const markets=JSON.parse(JSON.stringify(p.target_markets||[]));
  const i=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=v[k];el.addEventListener('input',()=>v[k]=el.value);return el};
  const mk=h('div',{class:'stack'});
  const drawM=()=>mk.replaceChildren(...markets.map((m,ix)=>h('div',{class:'row'},h('span',{},`${INDUSTRIES[m.industry]||m.industry||'Any'} · ${m.city}, ${m.state}${m.radius_km?' · '+m.radius_km+' km':''}`),
   manager()?h('button',{class:'linklike',type:'button',onclick:()=>{markets.splice(ix,1);drawM()}},'Remove'):null)),markets.length?null:empty('No target markets yet.'));drawM();
  const mc=h('input',{placeholder:'City',maxlength:60,'aria-label':'City'}),ms=h('input',{placeholder:'ST',maxlength:2,class:'st-in','aria-label':'State'}),mi=h('select',{'aria-label':'Industry'},...Object.entries(INDUSTRIES).map(([a,b])=>h('option',{value:a},b)));
  return [head('Identity & objectives','Your brand, target markets and measurable objectives.'),
   card('Business identity',h('p',{},'Model: ',h('b',{},def()?def().name:v.type)),h('div',{class:'grid2'},field('Business name',i('brand',{maxlength:80})),field('Tagline',i('tagline',{maxlength:160}))),
    field('Description',i('description',{tag:'textarea',rows:3,maxlength:1200})),h('div',{class:'grid2'},field('Website',i('website',{maxlength:300})),field('Contact email on reports',i('email',{type:'email',maxlength:180}))),
    h('h3',{class:'mt'},'Target markets'),mk,manager()?h('div',{class:'row'},mi,mc,ms,h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>{
     if(mc.value.trim().length<2||!/^[A-Za-z]{2}$/.test(ms.value.trim())){toast('Enter a city and 2-letter state.','bad');return}
     if(markets.length>=10){toast('Up to 10 markets.','bad');return}markets.push({industry:mi.value,city:mc.value.trim(),state:ms.value.trim().toUpperCase()});mc.value='';ms.value='';drawM()}},'Add market')):null,
    manager()?h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('id',async()=>{
     await db.rpc('nrs_upsert_business_profile',{p_workspace:S.ws.id,p_type:v.type,p_brand:v.brand,p_tagline:v.tagline,p_description:v.description,p_website:v.website,p_email:v.email,p_markets:markets});
     await refresh();toast('Business identity saved.','good')})},'Save identity'):null),
   card('Objectives',h('div',{class:'stack'},...S.obj.map(objectiveCard)),manager()?objectiveForm():null)]}
 function offerings(){
  const rows=S.catalog.map(c=>{const off=S.offerings.find(o=>o.source==='wholesale'&&o.item_id===c.id);
   const pr=h('input',{type:'number',min:0,step:1,class:'price-in','aria-label':'Your price for '+c.name});pr.value=String(((off?off.retail_cents:c.retail_cents)||0)/100);
   const spread=h('td',{class:'money'});const upd=()=>{const m=Math.round(Number(pr.value||0)*100)-c.wholesale_cents;spread.textContent=usd(m);spread.className='money'+(m<0?' neg':'')};upd();pr.addEventListener('input',upd);
   const set=(active)=>guard('off'+c.id,async()=>{await db.rpc('nrs_set_offering',{p_workspace:S.ws.id,p_source:'wholesale',p_item:c.id,p_retail_cents:Math.round(Number(pr.value||0)*100),p_active:active});await refresh();toast(active?c.name+' saved in your offerings.':c.name+' removed.','good')});
   return h('tr',{},h('td',{},h('strong',{},c.name),h('div',{class:'muted small'},c.department+' · '+(c.fulfillment==='autonomous'?'AI, fully automated':c.fulfillment==='scoped'?'Scoped':'AI with human review'))),
    h('td',{},c.open?pill('Open','st-live'):pill('Not open yet','st-plan')),h('td',{class:'money'},usd(c.wholesale_cents)+(c.billing==='monthly'?'/mo':'')),
    h('td',{},'$',pr),spread,
    h('td',{},manager()?(off&&off.active?h('span',{class:'row-actions'},h('button',{class:'linklike',onclick:()=>set(true)},'Save price'),h('button',{class:'linklike',onclick:()=>set(false)},'Remove'))
     :h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>set(true)},'Add')):(off&&off.active?pill('Offered','st-live'):null)))});
  return [head('Catalog & offerings','What your business sells. Production is purchased per order; during the pilot, open items are produced free.',h('a',{class:'btn btn-outline-dark btn-sm',href:'#offer-studio'},'Build an offer')),
   card('Wholesale production catalog',h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Product or service','Production','Wholesale','Your price','Spread per sale',''].map(t=>h('th',{},t)))),h('tbody',{},...rows))),
    h('p',{class:'muted small'},'Spread = your price minus wholesale, before payment processing and your own costs. It is arithmetic, not a forecast.')),
   card('Distribution offers',S.dist.length?h('div',{class:'stack'},...S.dist.map(d=>h('div',{class:'svc-row'},h('div',{},h('h3',{},d.product_name+' · '+d.partner_name),h('p',{class:'muted'},d.description),h('p',{class:'small'},d.price_description+' · '+d.commission_description)))))
    :empty('No authorized partner offers yet. Partner applications are open in Distribution network.'))]}
 function runsTable(list){
  if(!list.length)return empty('No research runs yet.');
  return h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Started','Objective','State','Attempts','Result',''].map(t=>h('th',{},t)))),
   h('tbody',{},...list.map(r=>{const o=S.obj.find(x=>x.id===r.objective_id),sm=r.summary||{};
    const res=r.state==='succeeded'?`${sm.kept??0} kept of ${sm.found??0} · ${sm.verified??0}/${sm.websites_checked??0} sites verified`:(r.error||'');
    const can=!blocked()&&['failed','queued'].includes(r.state)&&r.attempts<r.max_attempts;
    return h('tr',{},h('td',{},fmt(r.created_at)),h('td',{},o?o.title:'—'),h('td',{},sp(r.state)),h('td',{},`${r.attempts}/${r.max_attempts}`),h('td',{class:'wrapcell'},res),
     h('td',{},can?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>retryRun(r)},'Retry'):h('a',{href:'#activity/'+r.id},'Evidence')))}))))}
 function workforce(){
  const D=def(),inst=S.inst.find(i=>i.service_id===(D&&D.id))||S.inst[0];
  const ctrl=inst&&manager()&&inst.status!=='revoked'?h('span',{class:'row-actions'},
   inst.status==='active'?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('i',async()=>{await db.rpc('nrs_set_instance_status',{p_instance:inst.id,p_status:'paused',p_reason:'Paused from workspace'});await refresh()})},'Pause workforce')
   :h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('i',async()=>{await db.rpc('nrs_set_instance_status',{p_instance:inst.id,p_status:'active',p_reason:'Resumed from workspace'});await refresh()})},'Resume workforce')):null;
  const type=D?D.id:'';
  return [head('AI workforce','Eight departments working toward your objectives. Each capability shows its real status.'),...banner(),
   card('Persistent review missions',h('p',{class:'muted'},'Schedule bounded, server-side sales, fulfillment, finance and intelligence reviews. Runs can continue when your browser is closed.'),h('a',{class:'btn btn-outline-dark btn-sm',href:'#review-workforce'},'Manage recurring missions')),
   card('Activation',inst?h('p',{},'Model: ',h('b',{},D?D.name:inst.service_id),' · ',sp(inst.status),' · mode: ',h('b',{},inst.automation_mode),' · v',String(inst.service_version)):empty('Not activated.'),ctrl),
   h('div',{class:'dept-grid'},...DEPTS.map(dep=>{const cs=S.caps.filter(c=>c.department===dep&&(!c.business_types.length||c.business_types.includes(type)));
    return h('div',{class:'dept'},h('div',{class:'svc-top'},h('h3',{},dep)),h('ul',{},...(cs.length?cs.map(c=>h('li',{},h('span',{},c.name),pill(MAT[c.maturity][0],MAT[c.maturity][1]))):[h('li',{class:'muted'},'No capabilities for this model yet')])))})),
   card('Missions (objectives)',h('div',{class:'stack'},...S.obj.map(objectiveCard))),card('Research runs',runsTable(S.runs))]}
 function opportunities(){
  const cn=h('input',{placeholder:'Client business name',maxlength:200,'aria-label':'Client business name'}),cu=h('input',{placeholder:'clientsite.com',maxlength:300,'aria-label':'Client website'});
  const auditOf=id=>S.orders.find(o=>o.opportunity_id===id&&o.item_id==='website-audit');
  return [head('Opportunities','Real businesses from public records, scored on verified signals.',h('a',{class:'btn btn-outline-dark btn-sm',href:'#acquisition'},'Acquisition workbench')),...banner(),
   card('Audit any website',h('p',{class:'muted'},'For a client or prospect you found yourself. The report is produced under your brand.'),
    h('div',{class:'row'},cn,cu,h('button',{class:'btn btn-primary btn-sm',disabled:blocked(),onclick:()=>{if(cn.value.trim().length<1||cu.value.trim().length<4){toast('Enter a name and website.','bad');return}orderAudit(null,cu.value.trim(),cn.value.trim())}},'Audit website'))),
   card('Discovered businesses',S.opps.length?h('div',{class:'table-wrap'},h('table',{class:'opps'},h('thead',{},h('tr',{},...['Business','Score','Website','Phone','Status',''].map(t=>h('th',{},t)))),
    h('tbody',{},...S.opps.map(o=>{const a=auditOf(o.id);
     const site=o.website?h('a',{href:/^https?:/i.test(o.website)?o.website:'https://'+o.website,target:'_blank',rel:'noopener noreferrer nofollow'},o.website.replace(/^https?:\/\//,'').slice(0,40)):h('span',{class:'muted'},'none listed');
     const why=h('details',{},h('summary',{},'Why'),h('ul',{},...(o.score_reasons||[]).map(r=>h('li',{},r))),h('a',{href:'https://www.openstreetmap.org/'+o.source_ref,target:'_blank',rel:'noopener noreferrer'},'Source record ↗'));
     const act=h('span',{class:'row-actions'},
      a?(a.status==='delivered'?h('a',{href:'#report/'+a.id},'Audit report'):sp(a.status)):(o.website&&manager()&&o.status!=='rejected'?h('button',{class:'btn btn-outline-dark btn-sm',disabled:blocked(),onclick:()=>orderAudit(o.id)},'Audit site'):null),
      manager()&&o.status==='new'?h('button',{class:'linklike',onclick:()=>guard('q'+o.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:o.id,p_status:'qualified'});await refresh()})},'Qualify'):null,
      manager()&&['new','qualified'].includes(o.status)?h('button',{class:'linklike',onclick:()=>guard('q'+o.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:o.id,p_status:'rejected'});await refresh()})},'Reject'):null);
     return h('tr',{},h('td',{},h('strong',{},o.name),h('div',{class:'muted small'},o.address||'')),h('td',{},h('span',{class:'score'},String(o.score))),
      h('td',{},site,' ',o.website?pill(o.website_verified?'verified':'unverified',o.website_verified?'st-live':'st-plan'):null),h('td',{},o.phone||'—'),h('td',{},sp(o.status)),h('td',{},why,act))}))))
    :empty('Run research on an objective to discover businesses.'))]}
 function pipeline(){
  const pend=S.aps.filter(a=>a.status==='pending'),done=S.aps.filter(a=>a.status!=='pending');
  const one=a=>{const o=S.opps.find(x=>x.id===a.opportunity_id)||{},p=a.payload||{};
   const note=h('input',{type:'text',maxlength:500,placeholder:'Optional note','aria-label':'Decision note'});
   const copy=h('button',{class:'linklike',onclick:async()=>{try{await navigator.clipboard.writeText('Subject: '+p.subject+'\n\n'+p.body);toast('Draft copied.','good')}catch{toast('Copy not available here.','bad')}}},'Copy draft');
   return h('article',{class:'approval'},h('div',{class:'obj-head'},h('div',{},h('h3',{},o.name||'Prospect'),h('p',{class:'muted'},(p.audit_score!=null?'Based on audit (score '+p.audit_score+') · ':'')+'drafted '+fmt(a.created_at))),sp(a.status)),
    h('p',{class:'draft-subj'},'Subject: ',p.subject||''),h('pre',{class:'draft'},p.body||''),
    a.status==='pending'&&manager()?h('div',{class:'obj-foot'},note,
     h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('ap'+a.id,async()=>{await db.rpc('nrs_decide_approval',{p_approval:a.id,p_decision:'approved',p_note:note.value});await refresh();toast('Approved and recorded. Nothing was sent; send it yourself.','good')})},'Approve'),
     h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('ap'+a.id,async()=>{await db.rpc('nrs_decide_approval',{p_approval:a.id,p_decision:'rejected',p_note:note.value});await refresh()})},'Reject'),copy)
    :h('div',{class:'obj-foot'},h('span',{class:'muted'},a.decided_at?'Decided '+fmt(a.decided_at)+(a.note?' · '+a.note:''):''),copy))};
  return [head('Sales pipeline','Outreach drafts from the Sales department. Approval records your decision; email sending is not connected yet.',h('a',{class:'btn btn-outline-dark btn-sm',href:'#acquisition'},'Acquisition workbench')),
   card('Waiting for your approval',pend.length?h('div',{class:'stack'},...pend.map(one)):empty('Nothing waiting. Drafts appear after research runs and audits.')),
   card('Decided',done.length?h('div',{class:'stack'},...done.map(one)):empty('No decisions yet.'))]}
 function orders(){
  return [head('Orders & fulfillment','Production orders and deliverables. Wholesale production is free during the pilot.'),...banner(),
   card(null,S.orders.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Client','Product','Status','Your price','Wholesale','Paid',''].map(t=>h('th',{},t)))),
    h('tbody',{},...S.orders.map(o=>{const paid=S.fin.filter(e=>e.order_id===o.id&&e.kind==='revenue').reduce((s,e)=>s+e.amount_cents,0),hasPay=S.fin.some(e=>e.order_id===o.id&&e.kind==='revenue');
     const amt=h('input',{type:'number',min:0,step:1,class:'price-in','aria-label':'Amount paid'});amt.value=String(o.retail_cents/100);
     return h('tr',{},h('td',{},fmt(o.created_at)),h('td',{},h('strong',{},o.client_name),h('div',{class:'muted small'},o.subject_url)),h('td',{},item(o.item_id).name),
      h('td',{},sp(o.status),o.error?h('div',{class:'muted small'},o.error):null),h('td',{class:'money'},usd(o.retail_cents)),h('td',{},h('span',{class:'money'},usd(o.wholesale_cents)),h('div',{class:'muted small'},o.billing_status==='pilot_no_charge'?'pilot: no charge':o.billing_status)),
      h('td',{},hasPay?h('span',{class:'money'},usd(paid),' ',pill('reported','st-dev')):'—'),
      h('td',{},h('span',{class:'row-actions'},o.status==='delivered'?h('a',{href:'#report/'+o.id},'Open report'):null,
       manager()&&['failed','requested'].includes(o.status)&&o.attempts<o.max_attempts?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>retryOrder(o)},o.status==='requested'?'Start':'Retry'):null,
       manager()&&o.status==='delivered'&&!hasPay?h('details',{},h('summary',{class:'linklike'},'Record payment'),h('div',{class:'row'},'$',amt,h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('pay'+o.id,async()=>{
        await db.rpc('nrs_record_entry',{p_workspace:S.ws.id,p_kind:'revenue',p_amount_cents:Math.round(Number(amt.value||0)*100),p_occurred_on:new Date().toISOString().slice(0,10),p_order:o.id,p_item:o.item_id,p_memo:'Client payment for '+item(o.item_id).name});
        await refresh();toast('Payment recorded as reported.','good')})},'Save'))):null)))}))))
    :empty('No orders yet. Audit a prospect’s website from Opportunities.'))]}
 async function report(orderId){
  const o=S.orders.find(x=>x.id===orderId);
  if(!o||!o.deliverable_id)return [head('Report'),empty('This report is not ready.')];
  const [d]=await db.select('nrs_deliverables','id=eq.'+o.deliverable_id+'&select=*');
  if(!d)return [head('Report'),empty('Report not found.')];
  const R=d.report||{},sc=d.score,col=sc>=80?'#d8f6df':sc>=60?'#fff1cc':'#fde1de',F=R.findings||[];
  const offer=id=>{const off=S.offerings.find(x=>x.item_id===id&&x.active);return off?usd(off.retail_cents):usd(item(id).retail_cents)};
  const P=R.pitch||{subject:'',body:''};
  return [h('div',{class:'no-print row'},h('a',{href:'#orders'},'← Orders'),h('button',{class:'btn btn-primary btn-sm',onclick:()=>window.print()},'Print / save as PDF'),
    h('button',{class:'btn btn-outline-dark btn-sm',onclick:async()=>{try{await navigator.clipboard.writeText('Subject: '+P.subject+'\n\n'+P.body);toast('Pitch copied.','good')}catch{toast('Copy not available here.','bad')}}},'Copy pitch')),
   h('article',{class:'report'},h('div',{class:'report-head'},h('div',{},h('span',{class:'eyebrow eyebrow-dark'},'WEBSITE AUDIT'),h('h1',{},R.client_name||o.client_name),h('p',{class:'muted'},R.url||d.subject_url),
     h('p',{class:'small'},'Prepared by ',h('b',{},brand()),S.profile&&S.profile.contact_email?' · '+S.profile.contact_email:'',' · ',new Date(R.audited_at||d.created_at).toLocaleDateString())),
    h('div',{class:'gauge',style:'background:'+col},h('div',{},String(sc),h('small',{},'out of 100')))),
    h('h2',{},'What we found'),...['critical','high','medium','low'].flatMap(g=>F.filter(f=>f.severity===g).map(f=>h('div',{class:'finding '+g},h('h4',{},f.title,' ',pill(g,g==='critical'?'st-bad':g==='high'?'st-dev':'st-plan')),
     f.detail?h('p',{},f.detail):null,h('p',{},h('b',{},'Why it matters: '),f.impact),h('p',{},h('b',{},'How to fix it: '),f.fix)))),
    F.some(f=>f.severity==='pass')?h('div',{},h('h2',{class:'mt'},'What is working'),h('ul',{},...F.filter(f=>f.severity==='pass').map(f=>h('li',{},f.title)))):null,
    (R.recommendations||[]).length?h('div',{},h('h2',{class:'mt'},'Recommended next steps'),h('ul',{},...R.recommendations.map(r=>h('li',{},h('b',{},item(r.item).name+' ('+offer(r.item)+')'),' — ',r.reason)))):null,
    h('div',{class:'report-foot'},R.method||'',' Facts: HTTP '+((R.facts&&R.facts.status)??'—')+', response '+((R.facts&&R.facts.response_ms)??'—')+' ms',d.content_sha256?', page fingerprint '+d.content_sha256.slice(0,16)+'…':'','.'))]}
 function performance(){
  const ledger=insights.summarizeLedger(S.fin,S.ws.id),t=ledger.combined;
  const kind=h('select',{'aria-label':'Entry type'},...[['revenue','Revenue'],['refund','Refund'],['expense','Expense'],['wholesale_cost','Wholesale cost'],['commission_income','Commission income']].map(([a,b])=>h('option',{value:a},b)));
  const amt=h('input',{type:'number',min:0,step:'0.01',placeholder:'Amount ($)','aria-label':'Amount'}),dt=h('input',{type:'date','aria-label':'Date'}),memo=h('input',{maxlength:300,placeholder:'Memo','aria-label':'Memo'});dt.value=new Date().toISOString().slice(0,10);
  const k=(l,v,neg)=>h('div',{class:'kpi'},h('strong',{class:'money'+(neg&&v<0?' neg':'')},usd(v)),h('span',{},l));
  const paidSales=new Set(S.fin.filter(e=>e.kind==='revenue'&&e.amount_cents>0).map(e=>e.order_id||e.id)).size;
  return [head('Performance','Amounts are reported by you until a payment processor verifies them.'),
   card('Financial evidence',h('div',{class:'kpis'},k('Self-reported gross income',ledger.reported.revenue+ledger.reported.commission_income),k('Verified gross income',ledger.verified.revenue+ledger.verified.commission_income)),h('p',{class:'muted small'},'The combined ledger includes both categories; self-reported amounts are not independently verified.'),ledger.mayBeTruncated?h('p',{class:'muted'},'Only the latest 500 ledger entries are loaded. Totals below are for the displayed sample, not lifetime totals.'):null),
   h('div',{class:'kpis'},k('Revenue',t.revenue+t.commission_income),k('Refunds',t.refund),k('Wholesale cost',t.wholesale_cost),k('Gross profit',t.gross,true),k('Expenses',t.expense),k('Net',t.net,true)),
   card('Commercial outcomes',h('div',{class:'kpis'},...[[S.opps.length,'Prospects'],[S.aps.filter(a=>a.status==='approved').length,'Outreach approved'],[S.orders.filter(o=>o.status==='delivered').length,'Orders delivered'],[paidSales,'Recorded sales']]
    .map(([n,l])=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l))))),
   manager()?card('Record an entry',h('div',{class:'row'},kind,amt,dt,memo,h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('fin',async()=>{
    const c=Math.round(Number(amt.value||0)*100);if(!amt.value||!(c>=0))throw new Error('Enter an amount.');
    await db.rpc('nrs_record_entry',{p_workspace:S.ws.id,p_kind:kind.value,p_amount_cents:c,p_occurred_on:dt.value,p_order:null,p_item:null,p_memo:memo.value});await refresh();toast('Recorded as reported.','good')})},'Record'))):null,
   card('Ledger',S.fin.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Date','Type','Amount','Order','Memo','Status'].map(x=>h('th',{},x)))),
    h('tbody',{},...S.fin.map(e=>{const o=S.orders.find(x=>x.id===e.order_id);return h('tr',{},h('td',{},e.occurred_on),h('td',{},e.kind.replace('_',' ')),h('td',{class:'money'+(['refund','expense','wholesale_cost'].includes(e.kind)?' neg':'')},usd(e.amount_cents)),
     h('td',{},o?o.client_name:'—'),h('td',{class:'wrapcell'},e.memo),h('td',{},pill(e.verification,e.verification==='verified'?'st-live':'st-dev')))}))))
    :empty('No entries yet. When a client pays you, record it here or from the order.'))]}
 function intelligence(){
  const open=S.props.filter(p=>p.status==='proposed'),closed=S.props.filter(p=>p.status!=='proposed');
  return [head('Intelligence','Proposals for new offerings and actions, derived only from your verified records. Rules-based (v1); no language model involved.',
    manager()?h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('gen',async()=>{const n=await db.rpc('nrs_generate_proposals',{p_workspace:S.ws.id});await refresh();toast(n?n+' rule(s) produced proposals.':'No new proposals from current data.','good')})},'Analyze my business'):null),
   card('Open proposals',open.length?h('div',{class:'stack'},...open.map(proposalCard)):empty('Nothing to propose from current data. Run research, audits and record outcomes; the engine works from what is verified.')),
   card('Decided',closed.length?h('div',{class:'stack'},...closed.map(proposalCard)):empty('No decisions yet.'))]}
 async function activity(runId){
  const who=a=>a===('user:'+S.user.id)?'you':a.startsWith('run_request:')?'your research request':a.startsWith('order:')?'your production order':a.split(':')[0];
  const tl=h('ol',{class:'timeline'},...S.audit.map(e=>h('li',{},h('div',{class:'tl-head'},h('strong',{},e.event.replace('.',' · ').replace(/_/g,' ')),h('time',{},fmt(e.created_at))),
   e.reason?h('p',{},e.reason):null,h('p',{class:'muted small'},e.actor_type+' · authorized by '+who(e.authorized_by)))));
  const pick=h('select',{'aria-label':'Choose run'},...S.runs.map(r=>h('option',{value:r.id,selected:r.id===runId},fmt(r.created_at)+' · '+r.state)));
  const box=h('div',{});
  async function ev(id){if(!id){box.replaceChildren(empty('No research runs yet.'));return}box.replaceChildren(h('p',{class:'muted'},'Loading…'));
   try{const rows=await db.select('nrs_evidence_records','run_id=eq.'+id+'&order=fetched_at.asc&limit=300&select=kind,source_url,http_status,content_sha256,excerpt,fetched_at');
    box.replaceChildren(rows.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Kind','Source','HTTP','Fingerprint','Excerpt','Time'].map(t=>h('th',{},t)))),
     h('tbody',{},...rows.map(x=>h('tr',{},h('td',{},x.kind.replace('_',' ')),h('td',{class:'wrapcell'},h('a',{href:x.source_url,target:'_blank',rel:'noopener noreferrer nofollow'},x.source_url.replace(/^https?:\/\//,'').slice(0,60))),
      h('td',{},x.http_status??'—'),h('td',{},h('code',{},x.content_sha256?x.content_sha256.slice(0,12)+'…':'—')),h('td',{class:'wrapcell'},x.excerpt),h('td',{},fmt(x.fetched_at))))))):empty('No evidence for this run.'))}catch(e){box.replaceChildren(empty(errMsg(e)))}}
  pick.addEventListener('change',()=>ev(pick.value));ev(runId||(S.runs[0]&&S.runs[0].id));
  return [head('Activity & evidence','What happened, when, why, who authorized it and what supports it.'),card('Research evidence',h('div',{class:'row'},h('label',{class:'muted'},'Run: ',pick)),box),card('Timeline',S.audit.length?tl:empty('No activity yet.'))]}
 function network(standalone){
  const v={company:'',website:'',offer:'',commission:'',email:S.user.email||''};
  const i=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=v[k];el.addEventListener('input',()=>v[k]=el.value);return el};
  const form=card('Apply as a distribution partner',h('p',{class:'muted'},'For companies whose products operators could distribute. Nothing is listed until a signed agreement exists.'),
   h('div',{class:'grid2'},field('Company',i('company',{maxlength:160})),field('Website',i('website',{maxlength:300}))),field('Product, price and who it is for',i('offer',{tag:'textarea',rows:3,maxlength:1200})),
   h('div',{class:'grid2'},field('Proposed commission',i('commission',{maxlength:200,placeholder:'e.g. 20% of first-year revenue'})),field('Contact email',i('email',{type:'email',maxlength:180}))),
   h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('apply',async()=>{await db.rpc('nrs_apply_partner',{p_company:v.company,p_website:v.website,p_offer:v.offer,p_commission:v.commission,p_email:v.email});
    S.apps=await db.select('nrs_partner_applications','submitted_by=eq.'+S.user.id+'&order=created_at.desc&select=*');toast('Application submitted. We will reply by email.','good');standalone?partnerOnly():render()})},'Submit application'));
  const mine=card('Your applications',S.apps.length?h('div',{class:'stack'},...S.apps.map(a=>h('div',{class:'svc-row'},h('div',{},h('h3',{},a.company),h('p',{class:'muted'},fmt(a.created_at))),sp(a.status)))):empty('None yet.'));
  if(standalone)return h('div',{class:'stack'},head('Distribution partner application',''),form,mine,h('p',{},h('a',{href:BASE+'app/'},'Want to operate a business instead? Launch one →')));
  return [head('Distribution network','Authorized partner offers your business can distribute.'),
   card('Authorized offers',S.dist.length?h('div',{class:'stack'},...S.dist.map(d=>h('div',{class:'svc-row'},h('div',{},h('h3',{},d.product_name+' · '+d.partner_name),h('p',{class:'muted'},d.commission_description))))):empty('No authorized offers yet.')),form,mine]}
 function membership(){
  const T=[['Starter','$0','available',['Business workspace','Wholesale catalog','Distribution access','Limited workforce usage']],['Professional','$39','proposed',['Advanced intelligence','Recurring missions','5 active objectives','$5 AI allowance']],['Business','$99','proposed',['Higher capacity','Team workspaces','20 active objectives','$15 AI allowance']]];
  return [head('Membership','Memberships add operating capacity. Production is purchased per order.'),h('div',{class:'tiers'},...T.map(([n,p,s,f])=>h('div',{class:'tier'+(s==='available'?' on':'')},h('h3',{},n),h('p',{class:'tier-price'},p,h('small',{},'/month')),
   s==='available'?pill('Your plan','st-live'):pill('Proposed · not on sale','st-plan'),h('ul',{class:'ticks plain'},...f.map(x=>h('li',{},x)))))),h('p',{class:'muted'},'Nothing is charged today. No card is on file.')]}
 function settings(){
  const pw=h('input',{type:'password',minlength:10,maxlength:128,autocomplete:'new-password','aria-label':'New password'});
  const pb=h('button',{class:S.ws.paused?'btn btn-primary':'btn btn-danger'},S.ws.paused?'Resume business':'Emergency stop: pause business');
  pb.onclick=()=>{if(!pb.dataset.armed){pb.dataset.armed='1';const t=pb.textContent;pb.textContent='Click again to confirm';setTimeout(()=>{delete pb.dataset.armed;pb.textContent=t},5000);return}
   guard('pause',async()=>{const was=S.ws.paused;await db.rpc('nrs_set_workspace_paused',{p_workspace:S.ws.id,p_paused:!was,p_reason:was?'Resumed by owner':'Emergency stop by owner'});await refresh();toast(was?'Resumed.':'Paused. Queued work cancelled.','good')})};
  const sel=S.workspaces.length>1?field('Switch business',h('select',{onchange:e=>{store('nrs_ws',e.target.value);location.reload()}},...S.workspaces.map(w=>h('option',{value:w.id,selected:w.id===S.ws.id},w.name)))):null;
  return [head('Settings'),card('Business',h('p',{},h('b',{},brand()),' · your role: ',S.ws.role||''),sel,h('p',{class:'muted'},'Pausing cancels queued work immediately; running work stops at its next checkpoint.'),S.ws.role==='owner'?pb:null),
   card('Account',h('p',{},'Signed in as ',h('b',{},S.user.email||'')),h('div',{class:'row'},pw,h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('pw',async()=>{if(pw.value.length<10)throw new Error('Use at least 10 characters.');await auth.updatePassword(pw.value);pw.value='';toast('Password updated.','good')})},'Change password')),
    h('p',{},h('button',{class:'btn btn-outline-dark btn-sm',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')),S.admin?h('p',{},h('a',{href:BASE+'admin/'},'Open the platform control center →')):null)]}
 // ---------- entrepreneurship: the same workspace, catalog and permissions
 function offerStudio(){
  const key=venture.draftKey(S.user.id,S.ws.id);
  const active=S.offerings.filter(o=>o.source==='wholesale'&&o.active&&S.catalog.some(c=>c.id===o.item_id));
  const suggested=(ids,billing)=>S.catalog.filter(c=>ids.includes(c.id)&&c.billing===billing).reduce((n,c)=>n+(active.find(o=>o.item_id===c.id)?.retail_cents??c.retail_cents),0);
  let raw=null;try{raw=JSON.parse(localStorage.getItem(key)||'null')}catch{}
  let f=venture.normalizeDraft(raw||{title:'',selection:active.map(o=>o.item_id),oneTime:(suggested(active.map(o=>o.item_id),'one_time')/100).toFixed(2),monthly:(suggested(active.map(o=>o.item_id),'monthly')/100).toFixed(2)},S.catalog);
  const output=h('div',{class:'stack','aria-live':'polite'}),notice=h('p',{class:'muted small',role:'status'},raw?'Saved browser draft loaded.':'Drafts are not orders or invoices.');
  const inp=(k,label)=>{const el=h('input',{'aria-label':label,type:'text',inputmode:'decimal',maxlength:12});el.value=f[k];el.addEventListener('input',()=>{f[k]=el.value;update()});return el};
  const name=h('input',{'aria-label':'Package name',maxlength:100,placeholder:'e.g. Local business growth package'});name.value=f.title;name.addEventListener('input',()=>{f.title=name.value;notice.textContent='Unsaved draft.'});
  const one=inp('oneTime','One-time customer price'),monthly=inp('monthly','Monthly customer price'),otherOne=inp('otherOneTime','Other one-time costs'),otherMonth=inp('otherMonthly','Other monthly costs');
  const toCents=(v)=>venture.parseMoney(v);
  const current=()=>venture.planOffer(S.catalog,f.selection,{one_time:toCents(f.oneTime),monthly:toCents(f.monthly)},{otherOneTime:toCents(f.otherOneTime),otherMonthly:toCents(f.otherMonthly)});
  const copy=h('button',{class:'btn btn-outline-dark btn-sm',type:'button',disabled:true,onclick:async()=>{try{const text=venture.offerDraftText({brand:brand(),title:name.value,plan:current()});await navigator.clipboard.writeText(text);toast('Internal offer draft copied.','good')}catch(e){toast(errMsg(e),'bad')}}},'Copy internal draft');
  const breakdown=(label,p)=>p.items?h('section',{class:'obj'},h('h3',{},label),h('div',{class:'kpis'},...[['Customer price',p.retail],['Proposed wholesale',p.wholesale],['Processing estimate',p.processing],['Other direct costs',p.other],['Modeled contribution',p.contribution]].map(([t,v])=>h('div',{class:'kpi'},h('strong',{class:'money'+(v<0?' neg':'')},usd(v)),h('span',{},t)))),h('p',{class:'muted small'},'Modeled contribution margin: '+(p.marginBps===null?'not applicable':(p.marginBps/100).toFixed(1)+'%'))):null;
  function update(){
   notice.textContent='Unsaved draft.';
   try{
    const p=current();copy.disabled=false;
    output.replaceChildren(...[p.allItemsOpen?h('p',{class:'alert warn'},'All selected items are open in the pilot. Bundle checkout is not available.'):h('p',{class:'alert warn'},p.unavailable.length+' selected item(s) are not open for fulfillment. This package is for planning only.'),!p.positiveContribution?h('p',{class:'alert bad'},'At least one billing period has nonpositive modeled contribution. Review pricing and costs.'):null,breakdown('One-time economics',p.oneTime),breakdown('Monthly economics',p.monthly)].filter(Boolean));
   }catch(e){copy.disabled=true;output.replaceChildren(empty(errMsg(e)))}
  }
  function syncPeriod(billing){
   if(!f.selection.some(id=>S.catalog.some(c=>c.id===id&&c.billing===billing))){
    const a=billing==='monthly'?'monthly':'oneTime',b=billing==='monthly'?'otherMonthly':'otherOneTime';
    f[a]='0';f[b]='0';(billing==='monthly'?monthly:one).value='0';(billing==='monthly'?otherMonth:otherOne).value='0';
   }
  }
  const choices=h('div',{class:'stack'},...S.catalog.map(c=>h('label',{class:'onb-svc'},h('input',{type:'checkbox',checked:f.selection.includes(c.id),'aria-label':'Select '+c.name,onchange:e=>{if(e.target.checked)f.selection=[...new Set([...f.selection,c.id])];else f.selection=f.selection.filter(id=>id!==c.id);syncPeriod(c.billing);update()}}),h('div',{class:'grow'},h('strong',{},c.name),' ',c.open?pill('Open (pilot)','st-live'):pill('Not open','st-plan'),h('p',{class:'small'},usd(c.wholesale_cents)+(c.billing==='monthly'?'/mo':'')+' proposed wholesale · '+usd(c.retail_cents)+' suggested retail')))));
  const useSuggested=h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>{f.oneTime=(suggested(f.selection,'one_time')/100).toFixed(2);f.monthly=(suggested(f.selection,'monthly')/100).toFixed(2);one.value=f.oneTime;monthly.value=f.monthly;update()}},'Use suggested prices');
  const saveDraft=h('button',{class:'btn btn-primary btn-sm',onclick:()=>{try{current();if(!name.value.trim())throw new Error('Enter a package name.');f.title=name.value.trim();localStorage.setItem(key,JSON.stringify(f));notice.textContent='Draft saved on this browser for this account and business.';toast('Draft saved locally.','good')}catch(e){toast(errMsg(e),'bad')}}},'Save draft on this device');
  const clear=h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>{try{localStorage.removeItem(key);render();toast('Saved draft cleared.','good')}catch(e){toast(errMsg(e),'bad')}}},'Clear saved draft');
  update();if(raw)notice.textContent='Saved browser draft loaded.';
  return [head('Offer studio','Create your own service packages from the wholesale catalog. Model economics before offering anything to a customer.',h('a',{class:'btn btn-outline-dark btn-sm',href:'#offerings'},'Manage individual offerings')),
   card('Package draft',field('Package name',name),h('p',{class:'muted small'},'Select planned or pilot items. Planned services are not sellable today.'),choices),
   card('Pricing and cost assumptions',h('div',{class:'grid2'},field('One-time customer price ($)',one),field('Monthly customer price ($)',monthly),field('Other one-time direct costs ($)',otherOne),field('Other monthly direct costs ($)',otherMonth)),useSuggested,h('p',{class:'muted small'},'Planning assumption: 2.9% plus $0.30 per nonzero billing period, one charge each. Not an activated payment fee. Enter your own acquisition, support and refund reserves as other direct costs.'),output),
   card('Save your work',h('p',{class:'muted'},'One private draft is saved on this browser, not shared or synced. No customer data is required. Individual offerings can be saved in Catalog & offerings; bundles cannot be ordered.'),h('div',{class:'row-actions'},saveDraft,copy,clear),notice)];
 }
 function acquisition(focusId){
  const board=venture.acquisitionBoard(S),labels={discovered:'Discovered',qualified:'Qualified',review_draft:'Draft to review',outreach_approved:'Outreach approved',production:'Order in progress',delivered:'Delivered',payment_reported:'Payment needs reconciliation',payment_verified:'Verified net payment',rejected:'Rejected'};
  const filter=h('select',{'aria-label':'Acquisition stage'},h('option',{value:'all'},'All stages'),...venture.ACQUISITION_STAGES.map(x=>h('option',{value:x},labels[x])));
  const search=h('input',{type:'search',placeholder:'Find a business',maxlength:200,'aria-label':'Search prospects'}),table=h('div',{class:'table-wrap'}),count=h('p',{class:'muted small',role:'status'});
  if(focusId){const match=board.rows.find(r=>r.id===focusId);if(match)search.value=match.name;else focusId=null;}
  let max=60;
  const draw=()=>{
   const rows=venture.searchAcquisition(board,search.value,filter.value).filter(r=>!focusId||r.id===focusId);
   const shown=rows.slice(0,max);
   count.textContent=shown.length+' of '+rows.length+' matching prospects';
   if(!rows.length){table.replaceChildren(empty('No matching prospects. Run research or review another stage.'));return}
   table.replaceChildren(h('table',{class:'opps'},h('thead',{},h('tr',{},...['Business','Evidence score','Stage','Next action',''].map(t=>h('th',{},t)))),h('tbody',{},...shown.map(r=>{
    const decision=r.status==='new'&&manager()?h('button',{class:'linklike',onclick:()=>guard('q'+r.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:r.id,p_status:'qualified'});await refresh();toast('Prospect qualified.','good')})},'Qualify'):null;
    const action=r.stage==='rejected'?h('a',{href:'#opportunities'},'Review records'):r.pending||r.approved&&['outreach_approved','qualified'].includes(r.stage)?h('a',{href:'#pipeline'},'Review outreach'):r.stage==='payment_reported'||r.stage==='payment_verified'?h('a',{href:'#performance'},'Review ledger'):r.orderId?h('a',{href:r.delivered?'#report/'+r.orderId:'#orders'},r.delivered?'Open report':'View orders'):r.website&&!blocked()&&S.catalog.some(c=>c.id==='website-audit'&&c.open===true)?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>orderAudit(r.id)},'Audit site'):h('a',{href:'#opportunities'},'View prospect evidence');
    return h('tr',{},h('td',{},h('strong',{},r.name),h('div',{class:'muted small'},r.websiteVerified?'Website evidence linked':'Website not verified')),h('td',{},h('span',{class:'score'},String(r.score))),h('td',{},pill(labels[r.stage],r.stage==='payment_verified'?'st-live':r.stage==='rejected'?'st-plan':'st-dev')),h('td',{class:'wrapcell'},r.next),h('td',{},h('div',{class:'row-actions'},decision,action)));
   }))),rows.length>shown.length?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>{max+=60;draw()}},'Show more'):null);
  };
  search.addEventListener('input',()=>{focusId=null;max=60;draw()});filter.addEventListener('change',()=>{focusId=null;max=60;draw()});draw();
  const k=(n,label)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},label));
  return [head('Customer acquisition','Work from evidence, not estimated sales. Approval does not send outreach; delivery does not establish payment.',h('a',{class:'btn btn-outline-dark btn-sm',href:'#workforce'},'Research objectives')),...banner(),
   h('div',{class:'kpis'},k(board.prospects,'Discovered records'),k(board.counts.review_draft,'Drafts to review'),k(board.counts.delivered,'Delivered stage'),k(board.distinctVerifiedPaymentProspects,'Prospects with verified net payment')),
   card('Acquisition workbench',h('div',{class:'row'},search,filter),count,table),
   card('Commercial evidence',h('div',{class:'kpis'},k(usd(board.reportedNetCents),'Reported net receipts'),k(usd(board.verifiedNetCents),'Verified net receipts'),k(board.unlinkedOrders,'Orders without a loaded prospect')),h('p',{class:'muted small'},'Totals are based on linked revenue less refunds in the loaded ledger, not profit, bookings or payout amounts. A reported refund requires reconciliation. Records are per prospect, not a deduplicated count of customers. No sending, invoicing or payment occurs here.'),board.mayBePartial?h('p',{class:'alert warn'},'One or more record lists may be incomplete. Review full order and payment records before drawing conclusions.'):null)];
 }
 // ---------- commercial opportunity marketplace
 // This reuses the existing business, catalog and capability records; no marketplace assignments or fabricated buyers.
 async function refreshMarketRegistry(){
  const [defs,catalog,caps,dist]=await Promise.all([db.select('nrs_service_definitions','select=*'),db.select('nrs_catalog_items','select=*&order=sort.asc'),db.select('nrs_capabilities','select=*'),db.select('nrs_distribution_offers','select=*')]);
  S.defs=defs.sort((a,b)=>(a.definition?.letter||'').localeCompare(b.definition?.letter||''));S.catalog=catalog;S.caps=caps;S.dist=dist;
 }
 function marketAction(c){
  const a=c.action;
  if(!a)return h('p',{class:'muted small'},'Not available to start here.');
  if(a.kind==='route'){
   const href=a.href==='#acquisition'&&c.prospectId?a.href+'/'+encodeURIComponent(c.prospectId):a.href;
   return h('a',{class:'btn btn-outline-dark btn-sm',href},a.label);
  }
  if(a.kind==='setup'||a.kind==='resume')return h('button',{class:'btn btn-primary btn-sm',type:'button',onclick:()=>guard('market-setup',async()=>{
   await refreshMarketRegistry();
   const fresh=market.marketplace(S).cards.find(x=>x.id===c.id);
   if(!fresh||fresh.action?.kind!==a.kind)throw new Error('Opportunity availability changed. Refresh and review it again.');
   launch(a.kind==='setup'?{model:fresh.action.model,itemId:fresh.action.itemId,after:'marketplace'}:{after:'marketplace'});
  })},a.label);
  if(a.kind==='activate'){
   const price=h('input',{type:'text',inputmode:'decimal',maxlength:12,'aria-label':'Proposed retail price for '+c.title});price.value=(c.retail/100).toFixed(2);
   return h('details',{},h('summary',{class:'linklike'},a.label),h('div',{class:'stack mt'},field('Your proposed retail price ($)',price,'Saves an individual offering. No order, charge, outreach or commitment is created.'),
    h('button',{class:'btn btn-primary btn-sm',type:'button',onclick:()=>guard('market-activate:'+c.id,async()=>{
     const workspaceId=S.ws?.id,retail=venture.parseMoney(price.value);
     await refreshMarketRegistry();
     if(!workspaceId||!await load()||S.ws?.id!==workspaceId)throw Error('Workspace changed. Refresh and review the offer.');
     const command=market.selectionCommand(S,c.id,retail);
     await db.rpc('nrs_set_offering',command);
     await refresh();toast('Offering selected. Choose an objective and run research when ready.','good');
    })},'Save offering')));
  }
  return null;
 }
 function marketCard(c){
  const status=market.MARKET_STATUSES[c.status];
  const color=c.status==='pilot'||c.status==='authorized'?'st-live':c.status==='planned'?'st-plan':'st-dev';
  return h('article',{class:'obj market-card','data-market-card':c.id},
   h('div',{class:'obj-head'},h('div',{},h('h3',{},c.title),h('p',{class:'muted small'},market.MARKET_CATEGORIES[c.category])),pill(status,color)),
   h('p',{},c.description),c.active?pill('Selected for your business','st-live'):null,
   c.retail!=null&&c.wholesale!=null?h('div',{class:'obj-meta'},h('span',{},'Proposed retail: ',h('b',{class:'money'},usd(c.retail)),c.billing==='monthly'?'/mo':''),h('span',{},'Proposed wholesale: ',h('b',{class:'money'},usd(c.wholesale)),c.billing==='monthly'?'/mo':'')):null,
   c.partner?h('p',{class:'small'},'Partner: ',h('b',{},c.partner),' · ',c.price||'Price to confirm',' · ',c.commission||'Commission to confirm'):null,
   h('p',{class:'muted small'},c.detail),
   h('details',{},h('summary',{class:'linklike'},'How to pursue this'),h('ol',{class:'plan'},...c.steps.map(t=>h('li',{},t))),h('p',{class:'muted small'},c.evidence)),
   h('div',{class:'obj-foot'},marketAction(c)));
 }
 function marketView(prelaunch=false){
  const m=market.marketplace(S);
  const query=h('input',{type:'search',placeholder:'Search opportunities',maxlength:200,'aria-label':'Search opportunities'});
  const category=h('select',{'aria-label':'Opportunity category'},h('option',{value:'all'},'All categories'),...Object.entries(market.MARKET_CATEGORIES).map(([id,label])=>h('option',{value:id},label)));
  const status=h('select',{'aria-label':'Opportunity availability'},h('option',{value:'all'},'All availability'),...Object.entries(market.MARKET_STATUSES).map(([id,label])=>h('option',{value:id},label)));
  const results=h('div',{class:'stack'}),count=h('p',{class:'muted small',role:'status'});
  let max=12;
  const draw=()=>{const cards=market.filterMarket(m,query.value,category.value,status.value);
   count.textContent=Math.min(cards.length,max)+' of '+cards.length+' opportunities';
   results.replaceChildren(...cards.slice(0,max).map(marketCard),...(!cards.length?[empty('No matching opportunities. Change your filters.')]:[]),...(cards.length>max?[h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>{max+=12;draw()}},'Show more opportunities')]:[]));
  };
  for(const x of [query,category,status])x.addEventListener(x===query?'input':'change',()=>{max=12;draw()});draw();
  const k=(n,label)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},label));
  const start=m.next?h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},m.next.title),h('p',{class:'muted'},m.next.detail)),pill(market.MARKET_STATUSES[m.next.status],m.next.status==='pilot'?'st-live':'st-dev')),h('div',{class:'obj-foot'},marketAction(m.next))):empty('No eligible starting action in the current records. Explore the catalog or review your business setup.');
  return [head('Opportunity marketplace','Discover a business direction, choose an offering and take the next commercial step.',h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>guard('market-refresh',async()=>{await refreshMarketRegistry();if(prelaunch)welcomeMarket();else await refresh();toast('Opportunity records refreshed.','good')})},'Refresh opportunities')),
   ...(!prelaunch?banner():[]),
   card('Start here',start,h('p',{class:'muted small'},'No recruitment requirement, assigned earnings or confirmed buyer. Pilot work requires business setup and explicit authorization.')),
   h('div',{class:'kpis'},k(m.counts.pilot,'Pilot listings'),k(m.counts.authorized,'Authorized partner listings'),k(m.counts.prospect,'Your prospect records'),k(m.counts.planned,'Planning listings')),
   card('Explore opportunities',h('div',{class:'row market-filters'},query,category,status),count,results),
   card('Buyer-funded requests',empty('No buyer request exchange is enabled yet. Public prospect records are not posted buyer demand.'),h('p',{class:'muted small'},'Commission and wholesale prices are proposed or partner-specific; review terms, costs and actual customer intent before proceeding.'),m.mayBePartial?h('p',{class:'alert warn'},'Workspace evidence is a bounded sample; counts may be incomplete.'):null)];
 }
 function welcomeMarket(){
  const shell=h('div',{class:'onb venture-view'},h('div',{class:'onb-head'},h('span',{class:'eyebrow eyebrow-dark'},'YOUR NEXT BUSINESS')),
   h('div',{class:'onb-body stack'},head('Choose your starting point','Explore first, then set up your business when you find a direction.'),
    h('div',{class:'stack'},
     h('article',{class:'obj'},h('h3',{},'Start a business'),h('p',{class:'muted'},'Create an identity, choose an available business model and set a first objective.'),h('button',{class:'btn btn-primary btn-sm',type:'button',onclick:()=>launch({after:'marketplace'})},'Set up my business')),
     h('article',{class:'obj'},h('h3',{},'Find commercial opportunities'),h('p',{class:'muted'},'Browse the marketplace below before choosing a business model.'),h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>shell.querySelector('[data-market-start]').scrollIntoView({block:'start'})},'Browse opportunities')),
     h('article',{class:'obj'},h('h3',{},'Grow an existing business'),h('p',{class:'muted'},'Use your existing name and target market in the same business setup. Your account stays independent.'),h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>launch({after:'marketplace'})},'Set up an existing business'))),
    h('div',{'data-market-start':'',class:'stack'},...marketView(true)),
    h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')));
  root.replaceChildren(shell);
 }
 // ---------- persistent review workforce (live DB-backed, zero external actions)
 async function reviewWorkforce(){
  const workspaceId=S.ws.id;
  const [missions,receipts]=await Promise.all([db.select('nrs_review_missions','workspace_id=eq.'+workspaceId+'&select=*&order=created_at.desc&limit=12'),db.select('nrs_review_receipts','workspace_id=eq.'+workspaceId+'&select=*&order=observed_at.desc&limit=96')]);
  if(S.ws.id!==workspaceId)throw Error('Workspace changed');
  const scopedM=missions.filter(x=>x.workspace_id===workspaceId),scopedR=receipts.filter(x=>x.workspace_id===workspaceId);
  const kinds={'sales.review':'Sales review','fulfillment.review':'Fulfillment review','finance.review':'Financial review','intelligence.review':'Intelligence review'};
  const objectives=S.obj.filter(o=>o.workspace_id===workspaceId&&o.status==='active'&&S.inst.some(i=>i.id===o.instance_id&&i.workspace_id===workspaceId&&i.status==='active'));
  const available=Object.entries(kinds).filter(([id])=>!scopedM.some(m=>m.kind===id));
  const kind=h('select',{'aria-label':'Review department'},...available.map(([id,name])=>h('option',{value:id},name)));
  const objective=h('select',{'aria-label':'Review objective'},...objectives.map(o=>h('option',{value:o.id},o.title)));
  const interval=h('select',{'aria-label':'Review interval'},...[15,30,60,180,360,720,1440].map(n=>h('option',{value:String(n)},n<60?n+' minutes':n/60+' hour'+(n===60?'':'s'))));
  const max=h('input',{type:'number',min:1,max:24,step:1,'aria-label':'Maximum review runs'});max.value='4';
  const confirm=h('input',{type:'checkbox','aria-label':'Authorize recurring review'});
  const create=h('button',{class:'btn btn-primary btn-sm',type:'button',disabled:true,onclick:()=>guard('schedule-review',async()=>{
    const n=Number(max.value),i=Number(interval.value);
    if(!confirm.checked||blocked()||!Number.isInteger(n)||n<1||n>24||!Number.isInteger(i)||i<15||i>1440||!available.some(([k])=>k===kind.value)||!objectives.some(o=>o.id===objective.value))throw Error('Review the objective, authority and execution limits.');
    await db.rpc('nrs_schedule_review',{p_workspace:workspaceId,p_objective:objective.value,p_kind:kind.value,p_interval:i,p_max_runs:n});
    await render();toast('Recurring review authorized. The server processes due work every 15 minutes.','good');
  })},'Authorize recurring review');
  confirm.addEventListener('change',()=>create.disabled=!confirm.checked||blocked());
  const active=scopedM.filter(m=>m.state==='active').length;
  const k=(n,l)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l));
  const schedule=manager()&&objectives.length&&available.length&&!blocked()?card('Authorize a recurring review',
   h('p',{class:'muted'},'Reviews observe existing workspace records and produce recommendations. They do not send outreach, create orders, call models, or charge customers.'),
   h('div',{class:'grid2'},field('Department',kind),field('Authorization objective',objective),field('Minimum interval',interval),field('Maximum completed reviews',max)),
   h('label',{class:'onb-svc'},confirm,h('div',{},h('strong',{},'Authorize these recurring internal reviews'),h('p',{},'Expires after seven days or the selected run limit. One initial mission per review kind per business. No paid or external actions.'))),
   h('div',{class:'obj-foot'},create)):card('Authorize a recurring review',empty(!manager()?'Only workspace managers may authorize work.':blocked()?'Execution is paused or unavailable.':!objectives.length?'Activate an objective and workforce before scheduling.':'All four initial review slots have been used. Renewal is not yet enabled.'));
  const controls=m=>['active','paused'].includes(m.state)&&manager()?h('div',{class:'row-actions venture-actions'},
   h('button',{class:'btn btn-outline-dark btn-sm',type:'button',disabled:m.state==='paused'&&blocked(),onclick:()=>guard('review:'+m.id,async()=>{await db.rpc('nrs_control_review',{p_mission:m.id,p_state:m.state==='active'?'paused':'active'});await render()})},m.state==='active'?'Pause':'Resume'),
   h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>{if(!window.confirm('Cancel this mission permanently?'))return;guard('review:'+m.id,async()=>{await db.rpc('nrs_control_review',{p_mission:m.id,p_state:'cancelled'});await render()})}},'Cancel mission')):null;
  const renderMission=m=>h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},kinds[m.kind]||m.kind),h('p',{class:'muted'},'Objective: '+(S.obj.find(o=>o.id===m.objective_id)?.title||'Unavailable objective'))),sp(m.state)),
   h('div',{class:'obj-meta'},h('span',{},m.completed_runs+' / '+m.max_runs+' completed'),h('span',{},'Every '+m.interval_minutes+' minutes'),h('span',{},'Expires '+fmt(m.expires_at))),
   m.state==='active'?h('p',{class:'muted small'},'Next eligible: '+fmt(m.next_due_at)+' · subject to scheduler and current permissions.'):null,controls(m));
  const renderReceipt=r=>h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},kinds[r.kind]||r.kind),h('p',{class:'muted small'},fmt(r.observed_at)+' · review '+r.sequence)),pill('Database observation','st-live')),
   h('p',{},r.recommendation),h('div',{class:'obj-meta'},...Object.entries(r.observations||{}).map(([key,v])=>h('span',{},key.replace(/_cents$/,'').replaceAll('_',' ')+': ',h('b',{},key.endsWith('_cents')?usd(v):String(v))))),
   h('p',{class:'muted small'},'External actions: '+r.external_actions+' · Model and provider spend: '+usd(r.spend_cents)));
  return [head('Recurring missions','Server-side operational reviews for your business.',h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>guard('review-refresh',async()=>{await refresh();toast('Mission records refreshed.','good')})},'Refresh missions')),...banner(),
   h('div',{class:'kpis'},k(active,'Active review missions'),k(scopedR.length,'Recorded reviews'),k(0,'Permitted external actions')),schedule,
   card('Mission controls',scopedM.length?h('div',{class:'stack'},...scopedM.map(renderMission)):empty('No recurring reviews authorized yet.')),
   card('Execution receipts',scopedR.length?h('div',{class:'stack'},...scopedR.map(renderReceipt)):empty('No completed review receipts yet. The scheduler checks for due work every 15 minutes.')),
   card('Commercial execution',h('p',{class:'muted'},'Autonomous sending, paid fulfillment and customer-facing model execution are not activated here. These require separate verified integrations and explicit authority.'))];
 }
 const VIEWS={overview,marketplace:()=>marketView(false),identity,offerings,'offer-studio':offerStudio,workforce,'review-workforce':reviewWorkforce,opportunities,acquisition,pipeline,orders,performance,intelligence,network:()=>network(false),membership,settings,
  support:()=>[head('Support'),card(null,h('p',{},'Email ',h('a',{href:'mailto:chayson@niterun.com?subject=NiteRun%20Services%20support'},'chayson@niterun.com'),'. Include your business name, never your password.'))]};
 async function render(){
  const [view,arg]=(location.hash.slice(1)||'overview').split('/');
  const key=view==='report'||view==='activity'||VIEWS[view]?view:'overview';
  const pend=S.aps.filter(a=>a.status==='pending').length,openP=S.props.filter(p=>p.status==='proposed').length;
  const nav=h('nav',{class:'side','aria-label':'Workspace'},h('div',{class:'side-ws'},h('small',{},'YOUR BUSINESS'),h('strong',{},brand())),
   ...NAV.map(([k,t])=>h('a',{href:'#'+k,class:(k===key||(key==='report'&&k==='orders'))?'on':'','aria-current':k===key?'page':null},t,
    k==='pipeline'&&pend?h('span',{class:'count'},String(pend)):null,k==='intelligence'&&openP?h('span',{class:'count'},String(openP)):null)));
  const main=h('div',{class:'app-main'+(['offer-studio','acquisition','marketplace','review-workforce'].includes(key)?' venture-view':'')},h('p',{class:'muted'},'Loading…'));
  nav.append(h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>guard('manual-refresh',async()=>{await refresh();toast('Workspace refreshed.','good')})},'Refresh workspace'));
  root.replaceChildren(h('div',{class:'app-grid'},nav,main));
  try{const c=key==='report'?await report(arg):key==='activity'?await activity(arg):await VIEWS[key](arg);if(main.isConnected)main.replaceChildren(...[].concat(c))}
  catch(e){main.replaceChildren(empty('Could not load this section: '+errMsg(e)))}
 }
 boot();
})();
