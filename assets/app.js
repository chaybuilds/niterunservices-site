// NiteRun Services: the independent business workspace.
// Everything shown is live data from the database. Untrusted text is always rendered with textContent.
(function(){
 const root=document.querySelector('[data-app]');if(!root)return;
 const {auth,db,runWorker,runAudit,newKey}=window.NRS;
 const BASE=location.pathname.replace(/app\/?$/,'');
 const INDUSTRIES={restaurants:'Restaurants',cafes:'Cafes',dentists:'Dental practices',gyms:'Gyms & fitness',auto_repair:'Auto repair',hair_salons:'Hair salons',
  beauty:'Beauty businesses',real_estate:'Real estate offices',law_firms:'Law firms',accountants:'Accounting firms',insurance_agents:'Insurance agencies',
  hotels:'Hotels',veterinary:'Veterinary clinics',car_dealers:'Car dealerships',contractors:'Trades & contractors'};
 const METRICS={qualified_conversations:'Qualified sales conversations',qualified_opportunities:'Qualified opportunities',meetings_booked:'Meetings booked',delivered_audits:'Delivered audits',paying_clients:'Paying clients'};
 const MAT={planned:['Planned','st-plan'],in_development:['In development','st-dev'],implemented:['Implemented','st-dev'],tested:['Tested','st-live'],commercially_available:['Commercially available','st-live'],independently_verified:['Independently verified','st-gold']};
 const DEPTS=['Research','Sales','Marketing','Production','Procurement','Operations','Financial','Intelligence'];
 const NAV=[['overview','Overview'],['ops','Operations'],['business-ops','Managed business operations'],['identity','1 · Identity & objectives'],['offerings','2 · Catalog & offerings'],['workforce','3 · AI workforce'],['executive','AI Executive'],['opportunities','4 · Opportunities'],
  ['pipeline','5 · Sales pipeline'],['quotes','Quotes & payments'],['orders','6 · Orders & fulfillment'],['performance','7 · Performance'],['intelligence','8 · Intelligence'],
  ['activity','Activity & evidence'],['network','Distribution network'],['buyers','Buyer requests'],['membership','Membership'],['settings','Settings'],['support','Support']];
 const S={user:null,admin:false,defs:[],catalog:[],caps:[],dist:[],apps:[],ws:null,workspaces:[],profile:null,inst:[],obj:[],runs:[],opps:[],aps:[],audit:[],ctl:null,
  offerings:[],orders:[],fin:[],props:[],grants:[],tasks:[],memory:[],calls:[],quotes:[],convs:[],deliveries:[],ready:[],ev:[],flash:null,busy:new Set()};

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
  const w='workspace_id=eq.'+S.ws.id;
  const r=await Promise.all([db.select('nrs_business_profiles',w+'&select=*'),db.select('nrs_service_instances',w+'&select=*'),
   db.select('nrs_objectives',w+'&order=created_at.desc&select=*'),db.select('nrs_workflow_runs',w+'&order=created_at.desc&limit=40&select=*'),
   db.select('nrs_opportunities',w+'&order=score.desc,name.asc&limit=300&select=*'),db.select('nrs_approvals',w+'&order=created_at.desc&limit=150&select=*'),
   db.select('nrs_audit_events',w+'&order=id.desc&limit=150&select=*'),db.select('nrs_controls','id=eq.1&select=global_execution_enabled,reason'),
   db.select('nrs_offerings',w+'&select=*'),db.select('nrs_orders',w+'&order=created_at.desc&limit=200&select=*'),
   db.select('nrs_financial_entries',w+'&order=occurred_on.desc,created_at.desc&limit=500&select=*'),db.select('nrs_proposals',w+'&order=created_at.desc&limit=100&select=*'),
   db.select('nrs_workspaces','id=eq.'+S.ws.id+'&select=*'),
   db.select('nrs_executive_grants',w+'&order=created_at.desc&limit=5&select=*'),db.select('nrs_tasks',w+'&order=created_at.desc&limit=200&select=*'),
   db.select('nrs_executive_memory',w+'&order=id.desc&limit=60&select=*'),db.select('nrs_model_calls',w+'&order=id.desc&limit=200&select=*'),
   db.select('nrs_quotes',w+'&order=created_at.desc&limit=100&select=id,opportunity_id,client_name,client_email,subject_url,scope,items,total_cents,collect_via,status,expires_at,accepted_at,accepted_by_name,paid_at,paid_cents,created_at'),
   db.select('nrs_conversations',w+'&order=occurred_at.desc&limit=100&select=*'),db.select('nrs_deliveries',w+'&select=order_id,first_viewed_at,view_count'),
   db.rpc('nrs_readiness',{p_workspace:S.ws.id}).catch(()=>[]),db.rpc('nrs_opportunity_ev',{p_workspace:S.ws.id}).catch(()=>[])]);
  [S.profile]=r[0];S.inst=r[1];S.obj=r[2];S.runs=r[3];S.opps=r[4];S.aps=r[5];S.audit=r[6];S.ctl=r[7][0]||null;S.offerings=r[8];S.orders=r[9];S.fin=r[10];S.props=r[11];
  if(r[12][0])S.ws={...r[12][0],role:S.ws.role};
  [S.grants,S.tasks,S.memory,S.calls,S.quotes,S.convs,S.deliveries,S.ready,S.ev]=r.slice(13).map(x=>x||[]);
 }
 async function refresh(){await load();render()}

 // ---------- boot
 async function boot(){
  try{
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
    const requested=new URLSearchParams(location.search).get('workspace');
    if(requested&&!S.workspaces.some(w=>w.id===requested)){location.replace(BASE+'enterprise/portfolio/');return}
    S.ws=S.workspaces.find(w=>w.id===requested)||S.workspaces.find(w=>w.id===save('nrs_ws'))||S.workspaces[0];
    const portfolio=await db.rpc('nrs_ep_snapshot',{}).catch(()=>null);S.ep=portfolio?.workspaces?.find(w=>w.workspace_id===S.ws.id&&w.package_id)||null;
    if(S.ep&&!['owner','admin'].includes(S.ws.role)){location.replace(BASE+'enterprise/portfolio/');return}
    store('nrs_ws',S.ws.id);
    await load();
   }
   if(!S.ep&&(!S.ws||!S.inst.length||!S.obj.length||!S.profile)){
    if(new URLSearchParams(location.search).get('apply')==='partner'&&!S.ws)return partnerOnly();
    if(!S.ws&&!new URLSearchParams(location.search).get('type')&&new URLSearchParams(location.search).get('legacy')!=='1'){location.replace(BASE+'enterprise/portfolio/');return}
    return launch();
   }
   window.addEventListener('hashchange',render);render();
   if(S.runs.some(r=>['queued','running'].includes(r.state))||S.orders.some(o=>['requested','producing'].includes(o.status)))poll();
  }catch(e){root.replaceChildren(h('div',{class:'app-loading'},h('p',{},'Could not load your workspace: '+errMsg(e)),
   h('button',{class:'btn btn-primary',onclick:()=>location.reload()},'Try again'),' ',h('button',{class:'btn btn-outline-dark',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')))}
 }

 // ---------- launch wizard: model → identity → market & objective → offerings → limits → authority → plan
 function launch(){
  const q=new URLSearchParams(location.search);
  const p=S.profile||{};const o=S.obj[0]||{};
  const f={type:(q.get('type')&&S.defs.some(d=>d.id===q.get('type')&&d.availability==='staging_pilot'))?q.get('type'):'digital-agency',
   brand:p.brand_name||(S.ws?S.ws.name:''),tagline:p.tagline||'',description:p.description||'',website:p.website||'',email:p.contact_email||S.user.email||'',
   industry:'dentists',city:'',state:'NC',radius:10,metric:'paying_clients',target:3,deadline:'',
   pitch:o.offer||'We help local businesses fix the website problems that cost them customers, starting with a free audit.',
   offer:new Set(['website-audit']),prices:{},budget:0,restrictions:'',mode:'supervised'};
  let step=0;const steps=['Business model','Identity','Market & objective','Offerings','Limits','Authority','Launch plan'];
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
     history.replaceState(null,'',BASE+'app/#overview');location.reload();
    }catch(e){next.disabled=false;err.className='form-status error';err.textContent=errMsg(e)}
   });
   wrap.replaceChildren(h('div',{class:'onb-head'},h('span',{class:'eyebrow eyebrow-dark'},'LAUNCH · STEP '+(step+1)+' OF '+steps.length),
    h('ol',{class:'onb-steps'},...steps.map((s,i)=>h('li',{class:i===step?'on':i<step?'done':''},s)))),b,h('div',{class:'onb-actions'},back,next),err);
   const first=b.querySelector('input:not([disabled]),select,textarea');if(first)first.focus();
  }
  function check(){
   if(step===1){if(f.brand.trim().length<2)return 'Enter your business name.';if(f.email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email))return 'Enter a valid contact email.'}
   if(step===2){if(f.city.trim().length<2)return 'Enter a city.';if(!/^[A-Za-z]{2}$/.test(String(f.state).trim()))return 'Use a 2-letter state code.';if(!(f.radius>=1&&f.radius<=40))return 'Radius must be 1–40 km.';
    if(!(f.target>=1))return 'Target must be at least 1.';if(f.pitch.trim().length<10)return 'Write your pitch (10+ characters).';if(f.deadline&&new Date(f.deadline)<new Date(new Date().toDateString()))return 'Deadline is in the past.'}
   return null}
  if(S.ws&&S.profile)step=2;
  view();
 }
 function partnerOnly(){root.replaceChildren(h('div',{class:'onb'},network(true)))}

 // ---------- background work
 let polling=null;
 function poll(){if(polling)return;polling=setInterval(async()=>{try{await refresh();
  if(!S.runs.some(r=>['queued','running'].includes(r.state))&&!S.orders.some(o=>['requested','producing'].includes(o.status))){clearInterval(polling);polling=null}}catch{}},4000)}
 async function research(runId,token){toast('Research department working. Usually 20–60 seconds.');poll();
  const w=await runWorker(runId,token);await refresh();
  if(w.data&&w.data.ok)toast(w.data.summary?`Found ${w.data.summary.kept} businesses, ${w.data.summary.verified} verified websites.`:'No businesses found in that market.','good');
  else toast('Research did not finish: '+((w.data&&(w.data.error||w.data.reason))||'worker unavailable')+'. You can retry.','bad')}
 const startRun=o=>guard('run'+o.id,async()=>{const r=await db.rpc('nrs_request_run',{p_objective:o.id,p_idempotency_key:newKey()});await refresh();await research(r.run_id,r.claim_token)});
 const retryRun=r=>guard('retry'+r.id,async()=>{const x=await db.rpc('nrs_retry_run',{p_run:r.id});await refresh();await research(x.run_id,x.claim_token)});
 async function produce(orderId){toast('Production department auditing the website…');poll();
  const r=await runAudit(orderId);await refresh();
  if(r.data&&r.data.ok){toast('Audit delivered. Score '+r.data.score+'/100.','good');location.hash='report/'+orderId}
  else toast('Audit did not finish: '+String((r.data&&(r.data.error||r.data.reason))||'worker unavailable').replace(/_/g,' ')+'. You can retry.','bad')}
 const orderAudit=(opp,url,client)=>guard('audit'+(opp||url),async()=>{
  const off=S.offerings.find(x=>x.item_id==='website-audit'&&x.active);
  const id=await db.rpc('nrs_create_order',{p_workspace:S.ws.id,p_item:'website-audit',p_opportunity:opp||null,p_url:url||null,p_client_name:client||null,p_retail_cents:off?off.retail_cents:null});
  await refresh();await produce(id)});
 const retryOrder=o=>guard('ro'+o.id,async()=>{if(o.status!=='requested')await db.rpc('nrs_retry_order',{p_order:o.id});await refresh();await produce(o.id)});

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
 const blocked=()=>!manager()||S.ws.paused||(S.ctl&&!S.ctl.global_execution_enabled);
 function totals(){const t={revenue:0,refund:0,expense:0,wholesale_cost:0,commission_income:0};for(const e of S.fin)t[e.kind]+=e.amount_cents;
  t.gross=t.revenue+t.commission_income-t.refund-t.wholesale_cost;t.net=t.gross-t.expense;return t}
 function objectiveCard(o){
  const runs=S.runs.filter(r=>r.objective_id===o.id),last=runs[0],active=runs.some(r=>['queued','running'].includes(r.state));
  return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},o.title),h('p',{class:'muted'},`${INDUSTRIES[o.icp.industry]||o.icp.industry} · ${o.icp.city}, ${o.icp.state} · ${o.icp.radius_km} km`)),sp(o.status)),
   h('div',{class:'obj-meta'},h('span',{},'Target: ',h('b',{},`${o.target_value} ${(METRICS[o.metric]||o.metric).toLowerCase()}`),o.deadline?' by '+o.deadline:'')),
   h('p',{class:'obj-offer'},'Pitch: ',o.offer),o.restrictions?h('p',{class:'muted small'},'Never: '+o.restrictions):null,
   h('div',{class:'obj-foot'},h('button',{class:'btn btn-primary btn-sm',disabled:active||blocked(),onclick:()=>startRun(o)},active?'Research running…':'Run research'),
    last?h('span',{class:'muted'},'Last run ',sp(last.state),' ',fmt(last.created_at)):h('span',{class:'muted'},'Not run yet')))}
 function proposalCard(p){
  const est=p.est_units&&p.est_retail_cents!=null?h('p',{class:'small'},'Illustrative estimate, not revenue: ',p.est_units+' × ('+usd(p.est_retail_cents)+' retail − '+usd(p.est_wholesale_cents||0)+' wholesale) = ',h('b',{},usd(p.est_units*((p.est_retail_cents||0)-(p.est_wholesale_cents||0))))):null;
  const ev=p.evidence||{};const n=(ev.opportunity_ids||ev.deliverable_ids||[]).length;
  return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},p.title),h('p',{class:'muted small'},p.kind.replace('_',' ')+' · confidence '+p.confidence+' · engine '+p.engine)),sp(p.status)),
   h('p',{},p.rationale),est,n?h('p',{class:'muted small'},'Based on '+n+' record(s) in your workspace.'):null,ev.note?h('p',{class:'muted small'},ev.note):null,
   p.status==='proposed'&&manager()?h('div',{class:'obj-foot'},h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('p'+p.id,async()=>{await db.rpc('nrs_decide_proposal',{p_proposal:p.id,p_decision:'accepted'});await refresh();toast('Accepted.','good')})},'Accept'),
    h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('p'+p.id,async()=>{await db.rpc('nrs_decide_proposal',{p_proposal:p.id,p_decision:'dismissed'});await refresh()})},'Dismiss')):null)}
 function overview(){
  const j=journey(),t=totals();
  const k=(n,l)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l));
  const open=S.props.filter(p=>p.status==='proposed'),act=S.obj.filter(o=>o.status==='active');
  return [head(brand(),(def()?def().name:'')+(S.profile&&S.profile.tagline?' · '+S.profile.tagline:'')),...banner(),
   readinessCard(),card('Your business journey',j.el,j.nextI>=0?h('p',{class:'muted'},'Next: ',h('b',{},NEXT[j.nextI]||'')):h('p',{class:'muted'},'Every step has been completed at least once. Keep improving from evidence.')),
   h('div',{class:'kpis'},k(S.opps.length,'Prospects discovered'),k(S.opps.filter(o=>o.website_verified).length,'Websites verified'),k(S.orders.filter(o=>o.status==='delivered').length,'Orders delivered'),
    k(S.aps.filter(a=>a.status==='pending').length,'Awaiting approval'),h('div',{class:'kpi'},h('strong',{class:'money'},usd(t.revenue)),h('span',{},'Revenue reported'))),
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
  return [head('Catalog & offerings','What your business sells. Production is purchased per order; during the pilot, open items are produced free.'),
   card('Wholesale production catalog',h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Product or service','Production','Wholesale','Your price','Spread per sale',''].map(t=>h('th',{},t)))),h('tbody',{},...rows))),
    h('p',{class:'muted small'},'Spread = your price minus wholesale, before payment processing and your own costs. It is arithmetic, not a forecast.')),
   card('Distribution offers',S.dist.length?h('div',{class:'stack'},...S.dist.map(d=>h('div',{class:'svc-row'},h('div',{},h('h3',{},d.product_name+' · '+d.partner_name),h('p',{class:'muted'},d.description),h('p',{class:'small'},d.price_description+' · '+d.commission_description)))))
    :empty('No authorized partner offers yet. Partner applications are open in Distribution network.'))]}
 function runsTable(list){
  if(!list.length)return empty('No research runs yet.');
  return h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Started','Objective','State','Attempts','Result',''].map(t=>h('th',{},t)))),
   h('tbody',{},...list.map(r=>{const o=S.obj.find(x=>x.id===r.objective_id),sm=r.summary||{};
    const res=r.state==='succeeded'?`${sm.kept??0} kept of ${sm.found??0} · ${sm.verified??0}/${sm.websites_checked??0} sites verified`:(r.error||'');
    const can=manager()&&['failed','queued'].includes(r.state)&&r.attempts<r.max_attempts;
    return h('tr',{},h('td',{},fmt(r.created_at)),h('td',{},o?o.title:'—'),h('td',{},sp(r.state)),h('td',{},`${r.attempts}/${r.max_attempts}`),h('td',{class:'wrapcell'},res),
     h('td',{},can?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>retryRun(r)},'Retry'):h('a',{href:'#activity/'+r.id},'Evidence')))}))))}
 function workforce(){
  const D=def(),inst=S.inst.find(i=>i.service_id===(D&&D.id))||S.inst[0];
  const ctrl=inst&&manager()&&inst.status!=='revoked'?h('span',{class:'row-actions'},
   inst.status==='active'?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('i',async()=>{await db.rpc('nrs_set_instance_status',{p_instance:inst.id,p_status:'paused',p_reason:'Paused from workspace'});await refresh()})},'Pause workforce')
   :h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('i',async()=>{await db.rpc('nrs_set_instance_status',{p_instance:inst.id,p_status:'active',p_reason:'Resumed from workspace'});await refresh()})},'Resume workforce')):null;
  const type=D?D.id:'';
  return [head('AI workforce','Eight departments working toward your objectives. Each capability shows its real status.'),...banner(),
   card('Activation',inst?h('p',{},'Model: ',h('b',{},D?D.name:inst.service_id),' · ',sp(inst.status),' · mode: ',h('b',{},inst.automation_mode),' · v',String(inst.service_version)):empty('Not activated.'),ctrl),
   h('div',{class:'dept-grid'},...DEPTS.map(dep=>{const cs=S.caps.filter(c=>c.department===dep&&(!c.business_types.length||c.business_types.includes(type)));
    return h('div',{class:'dept'},h('div',{class:'svc-top'},h('h3',{},dep)),h('ul',{},...(cs.length?cs.map(c=>h('li',{},h('span',{},c.name),pill(MAT[c.maturity][0],MAT[c.maturity][1]))):[h('li',{class:'muted'},'No capabilities for this model yet')])))})),
   card('Missions (objectives)',h('div',{class:'stack'},...S.obj.map(objectiveCard))),card('Research runs',runsTable(S.runs))]}
 function opportunities(){
  const cn=h('input',{placeholder:'Client business name',maxlength:200,'aria-label':'Client business name'}),cu=h('input',{placeholder:'clientsite.com',maxlength:300,'aria-label':'Client website'});
  const auditOf=id=>S.orders.find(o=>o.opportunity_id===id&&o.item_id==='website-audit');
  return [head('Opportunities','Real businesses from public records, scored on verified signals.'),...banner(),
   card('Audit any website',h('p',{class:'muted'},'For a client or prospect you found yourself. The report is produced under your brand.'),
    h('div',{class:'row'},cn,cu,h('button',{class:'btn btn-primary btn-sm',disabled:blocked(),onclick:()=>{if(cn.value.trim().length<1||cu.value.trim().length<4){toast('Enter a name and website.','bad');return}orderAudit(null,cu.value.trim(),cn.value.trim())}},'Audit website'))),
   card('Discovered businesses',S.opps.length?h('div',{class:'table-wrap'},h('table',{class:'opps'},h('thead',{},h('tr',{},...['Business','Score','Expected value','Website','Phone','Status',''].map(t=>h('th',{},t)))),
    h('tbody',{},...S.opps.map(o=>{const a=auditOf(o.id);
     const site=o.website?h('a',{href:/^https?:/i.test(o.website)?o.website:'https://'+o.website,target:'_blank',rel:'noopener noreferrer nofollow'},o.website.replace(/^https?:\/\//,'').slice(0,40)):h('span',{class:'muted'},'none listed');
     const why=h('details',{},h('summary',{},'Why'),h('ul',{},...(o.score_reasons||[]).map(r=>h('li',{},r))),h('a',{href:'https://www.openstreetmap.org/'+o.source_ref,target:'_blank',rel:'noopener noreferrer'},'Source record ↗'));
     const act=h('span',{class:'row-actions'},
      a?(a.status==='delivered'?h('a',{href:'#report/'+a.id},'Audit report'):sp(a.status)):(o.website&&manager()?h('button',{class:'btn btn-outline-dark btn-sm',disabled:blocked(),onclick:()=>orderAudit(o.id)},'Audit site'):null),
      manager()&&o.status==='new'?h('button',{class:'linklike',onclick:()=>guard('q'+o.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:o.id,p_status:'qualified'});await refresh()})},'Qualify'):null,
      manager()&&['new','qualified'].includes(o.status)?h('button',{class:'linklike',onclick:()=>guard('q'+o.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:o.id,p_status:'rejected'});await refresh()})},'Reject'):null);
     return h('tr',{},h('td',{},h('strong',{},o.name),h('div',{class:'muted small'},o.address||'')),h('td',{},h('span',{class:'score'},String(o.score))),evCell(o.id),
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
  return [head('Sales pipeline','Outreach drafts from the Sales department. Approval records your decision; email sending is not connected yet.'),
   card('Waiting for your approval',pend.length?h('div',{class:'stack'},...pend.map(one)):empty('Nothing waiting. Drafts appear after research runs and audits.')),
   card('Decided',done.length?h('div',{class:'stack'},...done.map(one)):empty('No decisions yet.')),crm()]}
 function evCell(id){const e=S.ev.find(x=>x.opportunity_id===id);if(!e)return h('td',{},'—');
  return h('td',{},h('span',{class:'money'+(e.ev_cents<0?' neg':'')},usd(e.ev_cents)),h('div',{class:'muted small',title:e.basis},'P(sale) '+(Number(e.p_sale)*100).toFixed(1)+'%'))}
 function deliverBtn(o){const d=S.deliveries.find(x=>x.order_id===o.id);
  return h('span',{},d&&d.first_viewed_at?pill('client opened','st-live'):null,' ',h('button',{class:'linklike',onclick:()=>guard('dl'+o.id,async()=>{const t=await db.rpc('nrs_create_delivery_link',{p_order:o.id});
   S.flash={label:'Client link for '+o.client_name+'. We record when they open it.',url:site()+'r/?t='+t};await refresh();window.scrollTo(0,0)})},d?'New client link':'Client link'))}
 function orders(){
  return [head('Orders & fulfillment','Production orders and deliverables. Wholesale production is free during the pilot.'),...banner(),h('div',{'data-newlink':''},flash()),
   card(null,S.orders.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Client','Product','Status','Your price','Wholesale','Paid',''].map(t=>h('th',{},t)))),
    h('tbody',{},...S.orders.map(o=>{const paid=S.fin.filter(e=>e.order_id===o.id&&e.kind==='revenue').reduce((s,e)=>s+e.amount_cents,0),hasPay=S.fin.some(e=>e.order_id===o.id&&e.kind==='revenue');
     const amt=h('input',{type:'number',min:0,step:1,class:'price-in','aria-label':'Amount paid'});amt.value=String(o.retail_cents/100);
     return h('tr',{},h('td',{},fmt(o.created_at)),h('td',{},h('strong',{},o.client_name),h('div',{class:'muted small'},o.subject_url)),h('td',{},item(o.item_id).name),
      h('td',{},sp(o.status),o.error?h('div',{class:'muted small'},o.error):null),h('td',{class:'money'},usd(o.retail_cents)),h('td',{},h('span',{class:'money'},usd(o.wholesale_cents)),h('div',{class:'muted small'},o.billing_status==='pilot_no_charge'?'pilot: no charge':o.billing_status)),
      h('td',{},hasPay?h('span',{class:'money'},usd(paid),' ',pill('reported','st-dev')):'—'),
      h('td',{},h('span',{class:'row-actions'},o.status==='delivered'?h('a',{href:'#report/'+o.id},'Open report'):null,
       o.status==='delivered'&&manager()?deliverBtn(o):null,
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
  const t=totals();
  const kind=h('select',{'aria-label':'Entry type'},...[['revenue','Revenue'],['refund','Refund'],['expense','Expense'],['wholesale_cost','Wholesale cost'],['commission_income','Commission income']].map(([a,b])=>h('option',{value:a},b)));
  const amt=h('input',{type:'number',min:0,step:'0.01',placeholder:'Amount ($)','aria-label':'Amount'}),dt=h('input',{type:'date','aria-label':'Date'}),memo=h('input',{maxlength:300,placeholder:'Memo','aria-label':'Memo'});dt.value=new Date().toISOString().slice(0,10);
  const k=(l,v,neg)=>h('div',{class:'kpi'},h('strong',{class:'money'+(neg&&v<0?' neg':'')},usd(v)),h('span',{},l));
  const paidSales=new Set(S.fin.filter(e=>e.kind==='revenue'&&e.amount_cents>0).map(e=>e.order_id||e.id)).size;
  return [head('Performance','Amounts are reported by you until a payment processor verifies them.'),
   h('div',{class:'kpis'},k('Revenue',t.revenue+t.commission_income),k('Refunds',t.refund),k('Wholesale cost',t.wholesale_cost),k('Gross profit',t.gross,true),k('Expenses',t.expense),k('Net',t.net,true)),
   card('Commercial outcomes',h('div',{class:'kpis'},...[[S.opps.length,'Prospects'],[S.aps.filter(a=>a.status==='approved').length,'Outreach approved'],[S.orders.filter(o=>o.status==='delivered').length,'Orders delivered'],[paidSales,'Paid sales']]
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
  const sel=S.workspaces.length>1?field('Switch business',h('select',{onchange:e=>{store('nrs_ws',e.target.value);location.href=BASE+'app/?workspace='+encodeURIComponent(e.target.value)}},...S.workspaces.map(w=>h('option',{value:w.id,selected:w.id===S.ws.id},w.name)))):null;
  return [head('Settings'),card('Business',h('p',{},h('b',{},brand()),' · your role: ',S.ws.role||''),sel,h('p',{class:'muted'},'Pausing cancels queued work immediately; running work stops at its next checkpoint.'),S.ws.role==='owner'?pb:null),
   card('Account',h('p',{},'Signed in as ',h('b',{},S.user.email||'')),h('div',{class:'row'},pw,h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('pw',async()=>{if(pw.value.length<10)throw new Error('Use at least 10 characters.');await auth.updatePassword(pw.value);pw.value='';toast('Password updated.','good')})},'Change password')),
    h('p',{},h('button',{class:'btn btn-outline-dark btn-sm',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')),S.admin?h('p',{},h('a',{href:BASE+'admin/'},'Open the platform control center →')):null)]}
 // ---------- AI executive: standing authorization, durable task queue, memory, model spend
 const SCOPES=[['research.discover','Research','Discover and verify prospects for active objectives on a schedule'],
  ['production.audit','Production','Audit the top verified prospects (website audits, under your brand)'],
  ['sales.personalize','Sales','Rewrite pending outreach drafts from audit findings with an AI model (needs a model key)'],
  ['sales.followups','Sales','Create follow-up reminders for you 3 days after an approved draft with no logged reply'],
  ['intelligence.proposals','Intelligence','Run a daily economic review and propose next actions']];
 const TS={queued:'st-dev',running:'st-dev',succeeded:'st-live',failed:'st-bad',cancelled:'st-plan',open:'st-dev',done:'st-live'};
 const grant=()=>S.grants.find(g=>g.status==='active'&&new Date(g.expires_at)>new Date());
 function taskResult(t){const r=t.result||{};if(t.error)return t.error;if(r.skipped)return 'Skipped: '+String(r.skipped).replace(/_/g,' ');
  if(r.summary)return `${r.summary.kept??0} businesses kept, ${r.summary.verified??0} verified sites`;if(r.score!=null)return 'Audit delivered, score '+r.score;
  if(r.proposals!=null)return r.proposals+' rule(s) produced proposals';if(r.personalized)return 'Draft personalized ('+r.model+')';if(r.already)return 'Already '+r.already;return ''}
 function executive(){
  const g=grant(),spent=S.calls.filter(c=>new Date(c.created_at)>new Date(new Date().getFullYear(),new Date().getMonth(),1)).reduce((s,c)=>s+c.cost_cents,0);
  const sys=S.tasks.filter(t=>t.assignee==='system'),mine=S.tasks.filter(t=>t.assignee==='owner'&&t.status==='open');
  const f={scopes:new Set(g?g.scopes:['research.discover','production.audit','intelligence.proposals','sales.followups']),cap:g?g.daily_task_cap:10,budget:g?g.monthly_ai_budget_cents/100:5,cadence:g?g.cadence_hours:24,days:30};
  const num=(k,a)=>{const el=h('input',{type:'number',...a});el.value=String(f[k]);el.addEventListener('input',()=>f[k]=Number(el.value));return el};
  const form=h('div',{class:'stack'},...SCOPES.map(([id,dep,d])=>h('label',{class:'onb-svc'},h('input',{type:'checkbox',checked:f.scopes.has(id),onchange:e=>e.target.checked?f.scopes.add(id):f.scopes.delete(id)}),
    h('div',{},h('strong',{},dep),h('p',{},d)))),
   h('div',{class:'grid3'},field('Max tasks per day',num('cap',{min:1,max:50})),field('Monthly AI budget ($)',num('budget',{min:0,max:1000,step:1}),'Model spend stops at this cap.'),field('Research cadence (hours)',num('cadence',{min:6,max:168}))),
   field('Authorization lasts (days)',num('days',{min:1,max:90}),'It expires on its own. Revoke any time.'),
   h('p',{class:'muted small'},'Never included: sending messages, contacting anyone, spending money, issuing refunds or signing anything. Those stay with you.'),
   h('button',{class:'btn btn-primary btn-sm',disabled:blocked(),onclick:()=>guard('grant',async()=>{if(!f.scopes.size)throw new Error('Choose at least one responsibility.');
    await db.rpc('nrs_grant_executive',{p_workspace:S.ws.id,p_scopes:[...f.scopes],p_daily_cap:f.cap,p_budget_cents:Math.round(f.budget*100),p_cadence_hours:f.cadence,p_days:f.days});
    await refresh();toast('Authorization saved. The executive checks for work every 10 minutes.','good')})},g?'Update authorization':'Authorize the AI executive'));
  const status=g?h('div',{},h('p',{},pill('Authorized','st-live'),' until ',h('b',{},new Date(g.expires_at).toLocaleDateString()),' · up to '+g.daily_task_cap+' tasks/day · research every '+g.cadence_hours+'h'),
    h('p',{class:'small'},'Responsibilities: ',g.scopes.map(s=>(SCOPES.find(x=>x[0]===s)||[s,s])[1]+' ('+s.split('.')[1].replace('_',' ')+')').join(', ')),
    h('p',{class:'small'},'AI model spend this month: ',h('b',{class:'money'},usd(spent)),' of ',usd(g.monthly_ai_budget_cents)),
    h('div',{class:'row'},h('button',{class:'btn btn-primary btn-sm',disabled:blocked(),onclick:()=>guard('runnow',async()=>{const r=await db.rpc('nrs_executive_run_now',{p_workspace:S.ws.id});await refresh();
      toast(r.planned+' task(s) planned, '+r.dispatched+' started. Refresh in a minute for results.','good');poll2()})},'Run now'),
     h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('revoke',async()=>{await db.rpc('nrs_revoke_executive',{p_workspace:S.ws.id});await refresh();toast('Authorization revoked. Queued tasks cancelled.','good')})},'Revoke')))
   :h('p',{},pill('Not authorized','st-plan'),' The executive does nothing until you authorize it.');
  const q=sys.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Department','Task','Status','Attempts','Result'].map(t=>h('th',{},t)))),
   h('tbody',{},...sys.slice(0,60).map(t=>h('tr',{},h('td',{},fmt(t.created_at)),h('td',{},t.department),h('td',{},t.title),h('td',{},pill(t.status,TS[t.status]||'st-plan'),t.status==='queued'&&new Date(t.run_after)>new Date()?h('div',{class:'muted small'},'retry '+fmt(t.run_after)):null),
    h('td',{},t.attempts+'/'+t.max_attempts),h('td',{class:'wrapcell'},taskResult(t)))))))
   :empty('No tasks yet. Authorize the executive, then press Run now or wait for the next 10-minute cycle.');
  return [head('AI Executive','Works toward your objectives on a schedule, with your browser closed, inside the limits you set. Every action is leased, retried on failure and recorded.'),...banner(),
   card('Authorization',status,manager()?h('details',{class:'mt',open:!g},h('summary',{class:'linklike'},g?'Change authorization':'Set up'),form):null),
   card('Your tasks',mine.length?h('div',{class:'stack'},...mine.map(t=>h('div',{class:'svc-row'},h('div',{},h('h3',{},t.title),h('p',{class:'muted small'},t.department+' · '+fmt(t.created_at))),
    t.kind==='production.deliver_reminder'?h('a',{class:'btn btn-outline-dark btn-sm',href:'#orders'},'Open orders'):h('a',{class:'btn btn-outline-dark btn-sm',href:'#pipeline'},'Log the conversation'),
    manager()?h('button',{class:'linklike',onclick:()=>guard('ct'+t.id,async()=>{await db.rpc('nrs_complete_owner_task',{p_task:t.id});await refresh()})},'Mark done'):null))):empty('Nothing assigned to you.')),
   card('Work queue',q),
   card('Memory',S.memory.length?h('ul',{class:'timeline'},...S.memory.slice(0,30).map(m=>h('li',{},h('div',{class:'tl-head'},h('strong',{},m.kind),h('time',{},fmt(m.created_at))),h('p',{},m.content))))
    :empty('The executive records decisions, outcomes and lessons here as work happens.')),
   card('Model usage',S.calls.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Time','Model','Purpose','Tokens in/out','Cost','Status'].map(t=>h('th',{},t)))),
    h('tbody',{},...S.calls.slice(0,40).map(c=>h('tr',{},h('td',{},fmt(c.created_at)),h('td',{},c.model),h('td',{},c.purpose),h('td',{},c.input_tokens+' / '+c.output_tokens),h('td',{class:'money'},usd(c.cost_cents)),h('td',{},pill(c.status.replace(/_/g,' '),c.status==='ok'?'st-live':'st-plan')))))))
    :empty('No model calls yet. Costs are estimates from configured per-token prices.'))]}
 let polling2=null;
 function poll2(){if(polling2)return;let n=0;polling2=setInterval(async()=>{n++;try{await refresh()}catch{}if(n>=15||!S.tasks.some(t=>['queued','running'].includes(t.status)&&t.assignee==='system')){clearInterval(polling2);polling2=null}},8000)}

 // ---------- quotes, payments and CRM
 const QS={draft:'st-plan',sent:'st-dev',accepted:'st-live',paid:'st-live',declined:'st-plan',expired:'st-plan',cancelled:'st-plan',refunded:'st-bad'};
 const site=()=>location.origin+BASE;
 const flash=()=>{const f=S.flash;S.flash=null;return f?linkBox(f.label,f.url):null};
 function linkBox(label,url){const i=h('input',{readonly:true,'aria-label':label,class:'grow'});i.value=url;
  return h('div',{class:'alert'},h('p',{},h('b',{},label),' Copy it now: for security only a fingerprint is stored, so it cannot be shown again (you can make a new one).'),
   h('div',{class:'row'},i,h('button',{class:'btn btn-primary btn-sm',onclick:async()=>{try{await navigator.clipboard.writeText(url);toast('Link copied.','good')}catch{i.select()}}},'Copy')))}
 function quotes(){
  const open=S.catalog.filter(c=>c.open);
  const v={opp:'',name:'',email:'',url:'',scope:'',days:14,via:S.admin?'stripe':'external',lines:[{item:open[0]?open[0].id:'',qty:1,price:((S.offerings.find(o=>o.item_id===(open[0]||{}).id&&o.active)||{}).retail_cents??(open[0]||{}).retail_cents??0)/100,desc:''}]};
  const out=h('div',{});
  const inp=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=v[k];el.addEventListener('input',()=>v[k]=el.type==='number'?Number(el.value):el.value);return el};
  const opp=h('select',{'aria-label':'Prospect'},h('option',{value:''},'— none —'),...S.opps.filter(o=>o.status!=='rejected').slice(0,200).map(o=>h('option',{value:o.id},o.name)));
  const nameI=inp('name',{maxlength:200}),urlI=inp('url',{maxlength:300,placeholder:'clientsite.com'});
  opp.addEventListener('change',()=>{v.opp=opp.value;const o=S.opps.find(x=>x.id===opp.value);if(o){v.name=o.name;nameI.value=o.name;if(o.website){v.url=o.website;urlI.value=o.website}}});
  const linesBox=h('div',{class:'stack'});
  const drawLines=()=>linesBox.replaceChildren(...v.lines.map((l,ix)=>{
   const it=h('select',{'aria-label':'Item'},...open.map(c=>h('option',{value:c.id,selected:l.item===c.id},c.name)),h('option',{value:'',selected:!l.item},'Custom (you fulfill it)'));
   const d=h('input',{maxlength:200,placeholder:'Describe the work','aria-label':'Custom description',hidden:!!l.item});d.value=l.desc;d.addEventListener('input',()=>l.desc=d.value);
   const q=h('input',{type:'number',min:1,max:100,class:'st-in','aria-label':'Quantity'});q.value=l.qty;q.addEventListener('input',()=>l.qty=Number(q.value));
   const p=h('input',{type:'number',min:0,step:1,class:'price-in','aria-label':'Unit price'});p.value=l.price;p.addEventListener('input',()=>l.price=Number(p.value));
   it.addEventListener('change',()=>{l.item=it.value;d.hidden=!!l.item;if(l.item){const off=S.offerings.find(o=>o.item_id===l.item&&o.active);l.price=(off?off.retail_cents:item(l.item).retail_cents)/100;p.value=l.price}});
   return h('div',{class:'row'},it,d,'× ',q,' $',p,v.lines.length>1?h('button',{class:'linklike',type:'button',onclick:()=>{v.lines.splice(ix,1);drawLines()}},'Remove'):null)}));drawLines();
  const via=h('select',{'aria-label':'Collect payment'},h('option',{value:'external',selected:v.via==='external'},'Client pays you directly (record it when paid)'),
   S.admin?h('option',{value:'stripe',selected:v.via==='stripe'},'Card via Stripe on the quote page (pilot)'):null);via.addEventListener('change',()=>v.via=via.value);
  const form=h('div',{class:'stack'},h('div',{class:'grid2'},field('Prospect (optional)',opp),field('Client name',nameI)),h('div',{class:'grid2'},field('Client email (optional)',inp('email',{type:'email',maxlength:180})),field('Client website',urlI,'Required for website audits.')),
   field('Scope of work',inp('scope',{tag:'textarea',rows:3,maxlength:3000,placeholder:'What you will deliver, by when, and what is not included.'})),
   h('h3',{},'Line items'),linesBox,h('button',{class:'linklike',type:'button',onclick:()=>{if(v.lines.length<10){v.lines.push({item:'',qty:1,price:0,desc:''});drawLines()}}},'+ Add line'),
   h('div',{class:'grid2'},field('Valid for (days)',inp('days',{type:'number',min:1,max:60})),field('Payment',via)),
   h('button',{class:'btn btn-primary btn-sm',disabled:blocked(),onclick:()=>guard('quote',async()=>{
    const items=v.lines.map(l=>l.item?{item_id:l.item,qty:l.qty,unit_cents:Math.round(l.price*100)}:{description:l.desc,qty:l.qty,unit_cents:Math.round(l.price*100)});
    const r=await db.rpc('nrs_create_quote',{p_workspace:S.ws.id,p_opportunity:v.opp||null,p_client_name:v.name,p_client_email:v.email,p_subject_url:v.url,p_scope:v.scope,p_items:items,p_valid_days:v.days,p_collect_via:v.via});
    S.flash={label:'Quote link for '+v.name+' ('+usd(r.total_cents)+').',url:site()+'q/?t='+r.public_token};await refresh();window.scrollTo(0,0)})},'Create quote'));
  const list=S.quotes.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Client','Total','Payment','Status',''].map(t=>h('th',{},t)))),
   h('tbody',{},...S.quotes.map(q=>h('tr',{},h('td',{},fmt(q.created_at)),h('td',{},h('strong',{},q.client_name),h('div',{class:'muted small'},(q.items||[]).map(i=>i.qty+'× '+i.description).join(', '))),
    h('td',{class:'money'},usd(q.total_cents)),h('td',{},q.collect_via==='stripe'?'Card (Stripe)':'Direct'),h('td',{},pill(q.status,QS[q.status]||'st-plan'),q.accepted_by_name?h('div',{class:'muted small'},'by '+q.accepted_by_name):null,
     q.paid_at?h('div',{class:'muted small'},'paid '+fmt(q.paid_at)):null),
    h('td',{},manager()?h('span',{class:'row-actions'},['draft','sent','accepted'].includes(q.status)?h('button',{class:'linklike',onclick:()=>guard('nl'+q.id,async()=>{const t=await db.rpc('nrs_quote_new_link',{p_quote:q.id});
      document.querySelector('[data-newlink]').replaceChildren(linkBox('New link for '+q.client_name+'. Older links stop working.',site()+'q/?t='+t));window.scrollTo(0,0)})},'New link'):null,
     q.status==='draft'?h('button',{class:'linklike',onclick:()=>guard('qs'+q.id,async()=>{await db.rpc('nrs_quote_set_status',{p_quote:q.id,p_status:'sent'});await refresh()})},'Mark sent'):null,
     ['draft','sent'].includes(q.status)?h('button',{class:'linklike',onclick:()=>guard('qs'+q.id,async()=>{await db.rpc('nrs_quote_set_status',{p_quote:q.id,p_status:'cancelled'});await refresh()})},'Cancel'):null):null))))))
   :empty('No quotes yet.');
  return [head('Quotes & payments','Proposals with scope and pricing. Clients accept on a private link; card payments are verified by Stripe’s signed webhook before revenue counts as verified.'),...banner(),
   h('div',{'data-newlink':''},flash()),manager()?card('New quote',form):null,card('Quotes',list),
   card(null,h('p',{class:'muted small'},'Only production items that are open can be quoted as NITERUN production. Custom lines are fulfilled by you. Card collection runs in Stripe test mode during the pilot and only for platform-operated pilot businesses, because funds settle to the platform’s account.'))]}
 function crm(){
  const v={opp:'',channel:'email',dir:'outbound',summary:'',qualified:false};
  const opp=h('select',{'aria-label':'Prospect'},h('option',{value:''},'— choose —'),...S.opps.filter(o=>o.status!=='rejected').slice(0,300).map(o=>h('option',{value:o.id},o.name)));opp.addEventListener('change',()=>v.opp=opp.value);
  const ch=h('select',{'aria-label':'Channel'},...['email','phone','in_person','text','other'].map(c=>h('option',{value:c},c.replace('_',' '))));ch.addEventListener('change',()=>v.channel=ch.value);
  const di=h('select',{'aria-label':'Direction'},h('option',{value:'outbound'},'I contacted them'),h('option',{value:'inbound'},'They replied / contacted me'));di.addEventListener('change',()=>v.dir=di.value);
  const sm=h('textarea',{rows:2,maxlength:2000,'aria-label':'Summary',placeholder:'What was said and what happens next'});sm.addEventListener('input',()=>v.summary=sm.value);
  const ql=h('input',{type:'checkbox'});ql.addEventListener('change',()=>v.qualified=ql.checked);
  const follow=S.tasks.filter(t=>t.assignee==='owner'&&t.status==='open'&&t.kind==='sales.followup_reminder');
  return card('Conversations (CRM)',follow.length?h('div',{class:'alert warn'},h('b',{},follow.length+' follow-up(s) due: '),follow.map(t=>t.title.replace('Follow up with ','')).join(', ')):null,
   manager()?h('div',{class:'stack'},h('div',{class:'grid3'},field('Prospect',opp),field('Channel',ch),field('Direction',di)),field('Summary',sm),
    h('label',{class:'row'},ql,' This is a qualified sales conversation (a real decision-maker discussed buying)'),
    h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('conv',async()=>{if(!v.opp)throw new Error('Choose the prospect.');if(v.summary.trim().length<2)throw new Error('Write a short summary.');
     await db.rpc('nrs_log_conversation',{p_workspace:S.ws.id,p_opportunity:v.opp,p_quote:null,p_channel:v.channel,p_direction:v.dir,p_summary:v.summary,p_qualified:v.qualified,p_occurred:new Date().toISOString()});
     await refresh();location.hash='pipeline';toast('Conversation logged.','good')})},'Log conversation')):null,
   S.convs.length?h('ol',{class:'timeline mt'},...S.convs.slice(0,40).map(c=>{const o=S.opps.find(x=>x.id===c.opportunity_id);return h('li',{},h('div',{class:'tl-head'},h('strong',{},(o?o.name:'Prospect')+' · '+c.channel.replace('_',' ')+' · '+c.direction),h('time',{},fmt(c.occurred_at))),
    h('p',{},c.summary),c.qualified?pill('qualified','st-live'):null)})):empty('No conversations logged yet. Messages are sent by you; log replies here so the workforce can learn.'))}
 function buyers(){
  const box=h('div',{},h('p',{class:'muted'},'Loading…'));
  db.rpc('nrs_buyer_board',{}).then(rows=>box.replaceChildren(rows&&rows.length?h('div',{class:'stack'},...rows.map(b=>{const n=h('input',{maxlength:600,placeholder:'How you would help (optional)','aria-label':'Note'});
   return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},b.category[0].toUpperCase()+b.category.slice(1)+(b.location?' · '+b.location:'')),h('p',{class:'muted small'},fmt(b.created_at)+(b.budget_text?' · budget: '+b.budget_text:''))),b.interested?pill('You responded','st-live'):null),
    h('p',{},b.description),!b.interested&&manager()?h('div',{class:'obj-foot'},n,h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('bi'+b.id,async()=>{await db.rpc('nrs_buyer_express_interest',{p_request:b.id,p_workspace:S.ws.id,p_note:n.value});toast('Interest sent to the platform. We introduce you if the buyer agrees.','good');render()})},'I can fulfill this')):null)}))
   :empty('No approved buyer requests yet. Businesses submit them at '+site()+'buy/ and the platform reviews each one.'))).catch(e=>box.replaceChildren(empty(errMsg(e))));
  return [head('Buyer requests','Real purchasing requests from businesses, reviewed by the platform before they appear. Buyer contact details are shared only by introduction.'),card(null,box)]}
 function readinessCard(){
  if(!S.ready||!S.ready.length)return null;const done=S.ready.filter(r=>r.ok).length;
  return card('Commercial readiness: '+done+' of 12',h('p',{class:'muted small'},'Computed from your records. A step only turns green when the evidence exists.'),
   h('ol',{class:'ready'},...S.ready.map(r=>h('li',{class:r.ok?'ok':''},h('i',{'aria-hidden':'true'},r.ok?'✓':String(r.n)),h('span',{},r.name,r.note&&!r.ok?h('small',{class:'muted'},' · '+r.note):null)))))}
 // ---------- Operations: the company's day-to-day (storefront, schedule, customers, team, quality, money)
 const OPS_TABS=[['today','Schedule'],['customers','Customers'],['team','Team & hiring'],['quality','Quality'],['money','Money'],['storefront','Storefront & prices']];
 const VST={scheduled:'st-plan',assigned:'st-dev',in_progress:'st-dev',completed:'st-live',charge_pending:'st-dev',paid:'st-live',collected:'st-live',charge_failed:'st-bad',missed:'st-bad',cancelled:'st-plan',skipped:'st-plan'};
 const WIN={morning:'Morning',midday:'Midday',afternoon:'Afternoon'};const CAD={once:'One time',weekly:'Weekly',biweekly:'Every 2 weeks',monthly:'Every 4 weeks'};
 const dd=d=>d?new Date(d+'T12:00:00').toLocaleDateString([], {weekday:'short',month:'short',day:'numeric'}):'—';
 async function opsCall(action,extra){const s=await auth.session();const r=await fetch(window.NRS.config.ops,{method:'POST',headers:{'content-type':'application/json',apikey:window.NRS.config.key,
  authorization:'Bearer '+(s?s.access_token:'')},body:JSON.stringify({action,...extra})});let d={};try{d=await r.json()}catch{}if(!r.ok)throw new Error(d.error||'Request failed');return d}
 async function opsData(){const w='workspace_id=eq.'+S.ws.id;const today=new Date().toISOString().slice(0,10),from=new Date(Date.now()-45*864e5).toISOString().slice(0,10);
  const [sf,sv,pl,cu,pr,vi,pv,is,ty]=await Promise.all([db.select('nrs_storefronts',w+'&select=*'),db.select('nrs_services',w+'&order=sort.asc&select=*'),db.select('nrs_plans',w+'&order=created_at.desc&limit=500&select=*'),
   db.select('nrs_customers',w+'&select=*'),db.select('nrs_properties',w+'&select=*'),db.select('nrs_visits',w+'&scheduled_date=gte.'+from+'&order=scheduled_date.asc&limit=1000&select=*'),
   db.select('nrs_providers',w+'&order=created_at.desc&select=*'),db.select('nrs_issues',w+'&order=created_at.desc&limit=200&select=*'),db.select('nrs_enterprise_types','select=*&order=sort.asc')]);
  return {sf:sf[0]||null,sv,pl,cu,pr,vi,pv,is,ty,today}}
 function opsSetup(types){const v={type:'cleaning',brand:brand(),slug:brand().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40),city:'',state:'NC'};
  const i=(k,a={})=>{const el=h('input',a);el.value=v[k];el.addEventListener('input',()=>v[k]=el.value);return el};
  const t=h('select',{'aria-label':'Company type'},...types.map(x=>h('option',{value:x.id},x.name)));t.addEventListener('change',()=>v.type=t.value);
  return card('Open your storefront',h('p',{class:'muted'},'Any service company works the same way: customers book and subscribe, providers take jobs with a checklist and photos, you see everything here.'),
   h('div',{class:'grid2'},field('Company type',t),field('Company name',i('brand',{maxlength:80}))),h('div',{class:'grid3'},field('Web address (letters, numbers, dashes)',i('slug',{maxlength:40})),field('City',i('city',{maxlength:60})),field('State',i('state',{maxlength:2}))),
   manager()?h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('sf',async()=>{await db.rpc('nrs_ops_create_storefront',{p_workspace:S.ws.id,p_slug:v.slug,p_type:v.type,p_brand:v.brand,p_city:v.city,p_state:v.state});
    toast('Storefront created. Add your services and prices next.','good');location.hash='ops/storefront';render()})},'Create storefront'):null)}
 async function opsView(tab){
  tab=OPS_TABS.some(t=>t[0]===tab)?tab:'today';
  const D=await opsData();
  if(!D.sf)return [head('Operations','Run a service company: bookings, recurring plans, providers, quality and money.'),...banner(),opsSetup(D.ty)];
  const T=D.ty.find(x=>x.id===D.sf.enterprise_type)||{size_labels:{},checklist:[]};
  const cust=id=>D.cu.find(c=>c.id===id)||{},prop=id=>D.pr.find(p=>p.id===id)||{},plan=id=>D.pl.find(p=>p.id===id)||{},prov=id=>D.pv.find(p=>p.id===id),svc=id=>D.sv.find(s=>s.id===id)||{};
  const active=D.pv.filter(p=>p.status==='active');const tasks=S.tasks.filter(t=>t.assignee==='owner'&&t.status==='open'&&t.kind.startsWith('ops.'));
  const tabs=h('div',{class:'row ops-tabs',role:'tablist'},...OPS_TABS.map(([k,t])=>h('a',{href:'#ops/'+k,class:'chip'+(k===tab?' on':''),role:'tab','aria-selected':String(k===tab)},t)));
  const linkBox2=(label,url)=>{S.flash={label,url};render()};
  const storeUrl=location.origin+BASE+(D.sf.slug==='coastal-cleaning'?'clean/':'book/?b='+D.sf.slug);
  const hireUrl=location.origin+BASE+(D.sf.slug==='coastal-cleaning'?'clean/apply/':'book/apply/?b='+D.sf.slug);
  let body;
  if(tab==='today'){
   const up=D.vi.filter(v=>v.scheduled_date>=D.today&&['scheduled','assigned','in_progress'].includes(v.status)).slice(0,60);
   const recent=D.vi.filter(v=>v.scheduled_date<D.today||['completed','charge_pending','paid','collected','charge_failed','missed'].includes(v.status)).filter(v=>!up.includes(v)).slice(-30).reverse();
   const row=v=>{const p=plan(v.plan_id),c=cust(p.customer_id),pp=prop(p.property_id),r=prov(v.provider_id);
    const sel=h('select',{'aria-label':'Assign provider'},h('option',{value:''},'— unassigned —'),...active.map(x=>h('option',{value:x.id,selected:x.id===v.provider_id},x.name)));
    sel.addEventListener('change',()=>guard('as'+v.id,async()=>{await db.rpc('nrs_ops_assign',{p_visit:v.id,p_provider:sel.value||null});toast('Assignment saved.','good');render()}));
    return h('tr',{},h('td',{},h('b',{},dd(v.scheduled_date)),h('div',{class:'muted small'},WIN[v.time_window]||v.time_window)),h('td',{},c.name||'—',h('div',{class:'muted small'},(pp.address||'')+' '+(pp.zip||''))),
     h('td',{},svc(p.service_id).name||'',h('div',{class:'muted small'},(T.size_labels[pp.size]||'')+' · '+(CAD[p.cadence]||''))),h('td',{class:'money'},usd(v.price_cents)),
     h('td',{},['scheduled','assigned'].includes(v.status)&&manager()?sel:(r?r.name:'—')),h('td',{},sp2(v.status)),
     h('td',{},h('span',{class:'row-actions'},['scheduled','assigned'].includes(v.status)&&manager()?h('button',{class:'linklike',onclick:()=>{const d=prompt('New date (YYYY-MM-DD)',v.scheduled_date);if(d)guard('rs'+v.id,async()=>{await db.rpc('nrs_ops_visit_set',{p_visit:v.id,p_status:'reschedule',p_date:d,p_note:'Rescheduled by owner'});render()})}},'Move'):null,
      ['scheduled','assigned'].includes(v.status)&&manager()?h('button',{class:'linklike',onclick:()=>{if(confirm('Cancel this visit?'))guard('cv'+v.id,async()=>{await db.rpc('nrs_ops_visit_set',{p_visit:v.id,p_status:'cancelled',p_date:null,p_note:'Cancelled by owner'});render()})}},'Cancel'):null,
      ['completed','charge_failed'].includes(v.status)&&manager()?h('button',{class:'linklike',onclick:()=>guard('ch'+v.id,async()=>{const r=await opsCall('owner_charge',{visit_id:v.id});toast(r.charge.charged?'Charge started.':'Not charged: '+String(r.charge.reason||'').replace(/_/g,' '),r.charge.charged?'good':'bad');render()})},'Charge card'):null,
      ['completed','charge_failed'].includes(v.status)&&manager()?h('button',{class:'linklike',onclick:()=>{const a=prompt('Amount collected ($)',String(v.price_cents/100));if(a)guard('co'+v.id,async()=>{await db.rpc('nrs_ops_mark_collected',{p_visit:v.id,p_amount:Math.round(Number(a)*100),p_method:'cash, check or other'});render()})}},'Mark paid'):null,
      ['completed','charge_pending','paid','collected','charge_failed'].includes(v.status)?h('button',{class:'linklike',onclick:()=>photos(v)},'Photos'):null)))};
   const tbl=list=>list.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Date','Customer','Service','Price','Provider','Status',''].map(t=>h('th',{},t)))),h('tbody',{},...list.map(row)))):empty('Nothing here.');
   body=[tasks.length?card('Needs you ('+tasks.length+')',h('div',{class:'stack'},...tasks.slice(0,20).map(t=>h('div',{class:'svc-row'},h('div',{},h('b',{},t.title),h('div',{class:'muted small'},fmt(t.created_at))),
     manager()?h('button',{class:'linklike',onclick:()=>guard('td'+t.id,async()=>{await db.rpc('nrs_complete_owner_task',{p_task:t.id});await refresh()})},'Done'):null)))):card('Needs you',empty('Nothing needs you right now. The operations loop checks every 10 minutes.')),
    card('Upcoming visits',tbl(up)),card('Recent visits',tbl(recent))]}
  else if(tab==='customers'){
   body=[card('Customers and plans',D.pl.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Customer','Plan','Price','Status','Next visit',''].map(t=>h('th',{},t)))),
    h('tbody',{},...D.pl.map(p=>{const c=cust(p.customer_id),pp=prop(p.property_id),nx=D.vi.find(v=>v.plan_id===p.id&&v.scheduled_date>=D.today&&['scheduled','assigned'].includes(v.status));
     return h('tr',{},h('td',{},h('b',{},c.name||''),h('div',{class:'muted small'},(c.email||'')+(c.phone?' · '+c.phone:'')),h('div',{class:'muted small'},(pp.address||'')+', '+(pp.city||'')+' '+(pp.zip||''))),
      h('td',{},svc(p.service_id).name||'',h('div',{class:'muted small'},CAD[p.cadence]+' · '+(T.size_labels[pp.size]||'')+' · '+(p.collect==='card'?'card on file':'collect manually'))),h('td',{class:'money'},usd(p.price_cents)),
      h('td',{},sp2(p.status)),h('td',{},nx?dd(nx.scheduled_date):'—'),
      h('td',{},manager()?h('span',{class:'row-actions'},p.status==='requested'?h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('pa'+p.id,async()=>{await db.rpc('nrs_ops_plan_status',{p_plan:p.id,p_status:'active'});toast('Confirmed. Visits scheduled.','good');render()})},'Confirm'):null,
       p.status==='active'?h('button',{class:'linklike',onclick:()=>guard('pp'+p.id,async()=>{await db.rpc('nrs_ops_plan_status',{p_plan:p.id,p_status:'paused'});render()})},'Pause'):null,
       p.status==='paused'?h('button',{class:'linklike',onclick:()=>guard('pr'+p.id,async()=>{await db.rpc('nrs_ops_plan_status',{p_plan:p.id,p_status:'active'});render()})},'Resume'):null,
       ['requested','active','paused'].includes(p.status)?h('button',{class:'linklike',onclick:()=>{if(confirm('Cancel this plan?'))guard('pc'+p.id,async()=>{await db.rpc('nrs_ops_plan_status',{p_plan:p.id,p_status:'cancelled'});render()})}},'Cancel'):null,
       h('button',{class:'linklike',onclick:()=>guard('ml'+p.id,async()=>{const t=await db.rpc('nrs_ops_manage_link',{p_plan:p.id});linkBox2('Customer plan link for '+(c.name||'')+'. Older links stop working.',location.origin+BASE+'clean/manage/?t='+t)})},'Customer link')):null))}))))
    :empty('No bookings yet. Share your storefront: '+storeUrl))]}
  else if(tab==='team'){
   const card1=p=>{const ins=p.insurance_expires?(p.insurance_expires<D.today?'expired':'expires '+p.insurance_expires):'missing';
    const bg=h('select',{'aria-label':'Background check'},...['not_started','pending','clear','consider'].map(x=>h('option',{value:x,selected:p.background_status===x},'Background: '+x.replace('_',' '))));
    return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},p.name),h('p',{class:'muted small'},p.email+' · '+p.phone+' · ZIP '+p.zip+' · applied '+fmt(p.created_at))),sp2(p.status)),
     h('p',{},'Screening score ',h('b',{},String(p.screen_score??'—')+'/100'),' · insurance ',h('b',{},ins),' · ID ',h('b',{},p.id_path?'on file':'missing')),
     h('ul',{class:'small'},...(p.screen_notes||[]).map(n=>h('li',{},n))),p.experience?h('p',{class:'small'},p.experience):null,p.availability?h('p',{class:'muted small'},'Availability: '+p.availability):null,
     manager()?h('div',{class:'obj-foot'},bg,p.status!=='active'?h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('pd'+p.id,async()=>{const t=await db.rpc('nrs_ops_provider_decide',{p_provider:p.id,p_status:'active',p_background:bg.value});
       if(t)linkBox2('Job page link for '+p.name+'. Send it to them; it is their login.',location.origin+BASE+'clean/job/?t='+t);else{toast('Approved.','good');render()}})},'Approve'):null,
      p.status==='active'?h('button',{class:'linklike',onclick:()=>guard('pz'+p.id,async()=>{await db.rpc('nrs_ops_provider_decide',{p_provider:p.id,p_status:'paused',p_background:bg.value});render()})},'Pause'):null,
      p.status==='applied'?h('button',{class:'linklike',onclick:()=>guard('pj'+p.id,async()=>{await db.rpc('nrs_ops_provider_decide',{p_provider:p.id,p_status:'rejected',p_background:null});render()})},'Decline'):null,
      ['active','paused'].includes(p.status)?h('button',{class:'linklike',onclick:()=>guard('pl'+p.id,async()=>{const t=await db.rpc('nrs_ops_provider_link',{p_provider:p.id});linkBox2('New job page link for '+p.name+'. The old one stops working.',location.origin+BASE+'clean/job/?t='+t)})},'New job link'):null,
      p.insurance_path?h('button',{class:'linklike',onclick:()=>guard('di'+p.id,async()=>{const r=await opsCall('owner_doc',{provider_id:p.id,kind:'insurance'});window.open(r.url,'_blank','noopener')})},'View insurance'):null,
      p.id_path?h('button',{class:'linklike',onclick:()=>guard('dd'+p.id,async()=>{const r=await opsCall('owner_doc',{provider_id:p.id,kind:'id'});window.open(r.url,'_blank','noopener')})},'View ID'):null):null)};
   const appl=D.pv.filter(p=>p.status==='applied').sort((a,b)=>(b.screen_score||0)-(a.screen_score||0)),team=D.pv.filter(p=>['active','paused'].includes(p.status));
   body=[card('Hiring',h('p',{class:'muted'},'Share your hiring page: ',h('a',{href:hireUrl,target:'_blank',rel:'noopener'},hireUrl),'. Applicants are ranked by a transparent score; you decide. Background checks are run outside the app with written consent.'),
     appl.length?h('div',{class:'stack'},...appl.map(card1)):empty('No applications waiting.')),card('Your providers',team.length?h('div',{class:'stack'},...team.map(card1)):empty('No approved providers yet.'))]}
  else if(tab==='quality'){
   const done=D.vi.filter(v=>v.qa&&v.qa.checked_at),rated=D.vi.filter(v=>v.rating);
   const avg=rated.length?(rated.reduce((s,v)=>s+v.rating,0)/rated.length).toFixed(1):'—';
   body=[h('div',{class:'kpis'},...[[done.filter(v=>v.qa.passed).length+' / '+done.length,'Visits passing QA'],[avg,'Average rating'],[D.is.filter(i=>i.status==='open').length,'Open issues'],[D.vi.filter(v=>v.status==='missed').length,'Missed visits (45 days)']]
     .map(([n,l])=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l)))),
    card('Issues',D.is.length?h('div',{class:'stack'},...D.is.map(i=>{const v=D.vi.find(x=>x.id===i.visit_id);const res=h('input',{maxlength:1000,placeholder:'What you did (refund, re-clean, call)','aria-label':'Resolution'});
     return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},i.kind.replace('_',' ')+(v?' · visit '+dd(v.scheduled_date):'')),h('p',{class:'muted small'},fmt(i.created_at))),sp2(i.status==='open'?'pending':'approved')),
      h('p',{},i.description),i.resolution?h('p',{class:'muted small'},'Resolution: '+i.resolution):null,
      i.status==='open'&&manager()?h('div',{class:'obj-foot'},res,h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('ri'+i.id,async()=>{await db.rpc('nrs_ops_resolve_issue',{p_issue:i.id,p_resolution:res.value});render()})},'Resolve')):null)})):empty('No issues.')),
    card('Checklist used for every visit',h('div',{class:'grid3'},...T.checklist.map(a=>h('div',{},h('b',{},a.area),h('ul',{class:'small'},...a.items.map(x=>h('li',{},x)))))),h('p',{class:'muted small'},'A visit is charged only when every item is ticked and at least one before and one after photo exist.'))]}
  else if(tab==='money'){
   const fin=D.vi.filter(v=>['paid','collected','charge_pending','completed','charge_failed'].includes(v.status));
   const rev=fin.reduce((s,v)=>s+(v.charged_cents||0),0),pay=fin.reduce((s,v)=>s+(v.provider_pay_cents||0),0),fees=fin.reduce((s,v)=>s+(v.fee_cents||0),0),owed=D.vi.filter(v=>v.payout_status==='owed');
   const k=(l,c,neg)=>h('div',{class:'kpi'},h('strong',{class:'money'+(neg&&c<0?' neg':'')},usd(c)),h('span',{},l));
   body=[h('div',{class:'kpis'},k('Collected (45 days)',rev),k('Provider pay',pay),k('Card fees',fees),k('Contribution',rev-pay-fees,true),k('Owed to providers',owed.reduce((s,v)=>s+v.provider_pay_cents,0))),
    h('p',{class:'muted small'},'Contribution = collected − provider pay − card fees, before supplies, insurance, marketing and your time. Collected includes payments you marked as paid yourself (reported) and card payments confirmed by Stripe (verified); the ledger in Performance shows which is which.'),
    card('Per visit',fin.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Date','Customer','Collected','Provider','Fee','Contribution','Payout',''].map(t=>h('th',{},t)))),
     h('tbody',{},...fin.slice().reverse().map(v=>{const p=plan(v.plan_id),c=cust(p.customer_id),r=prov(v.provider_id),cn=(v.charged_cents||0)-(v.provider_pay_cents||0)-(v.fee_cents||0);
      return h('tr',{},h('td',{},dd(v.scheduled_date)),h('td',{},c.name||''),h('td',{class:'money'},v.charged_cents?usd(v.charged_cents):'—'),h('td',{class:'money'},usd(v.provider_pay_cents||0),h('div',{class:'muted small'},r?r.name:'')),
       h('td',{class:'money'},usd(v.fee_cents||0)),h('td',{class:'money'+(cn<0?' neg':'')},v.charged_cents?usd(cn):'—'),h('td',{},v.payout_status),
       h('td',{},v.payout_status==='owed'&&manager()?h('button',{class:'linklike',onclick:()=>{if(confirm('Record that you paid '+(r?r.name:'the provider')+' '+usd(v.provider_pay_cents)+'?'))guard('po'+v.id,async()=>{await db.rpc('nrs_ops_payout',{p_visit:v.id});render()})}},'Record payout'):null))})))):empty('No completed visits yet.'))]}
  else{
   const s=D.sf;const v={brand:s.brand,tagline:s.tagline,phone:s.phone,email:s.email,zips:s.service_zips.join(', '),dw:s.disc_weekly,db:s.disc_biweekly,dm:s.disc_monthly,pay:s.provider_pay_pct,active:s.active};
   const i=(k,a={})=>{const el=h('input',a);el.value=v[k];el.addEventListener('input',()=>v[k]=el.type==='number'?Number(el.value):el.value);return el};
   const act=h('input',{type:'checkbox',checked:v.active});act.addEventListener('change',()=>v.active=act.checked);
   const svcRow=x=>{const f={name:x.name||'',desc:x.description||'',s:(x.price_s||0)/100,m:(x.price_m||0)/100,l:(x.price_l||0)/100,xl:(x.price_xl||0)/100,rec:x.recurring_ok!==false,act:x.active!==false};
    const n=(k,lab)=>{const el=h('input',{type:'number',min:5,step:1,class:'price-in','aria-label':lab});el.value=f[k];el.addEventListener('input',()=>f[k]=Number(el.value));return el};
    const nm=h('input',{maxlength:80,'aria-label':'Service name'});nm.value=f.name;nm.addEventListener('input',()=>f.name=nm.value);
    const ds=h('input',{maxlength:400,'aria-label':'Description'});ds.value=f.desc;ds.addEventListener('input',()=>f.desc=ds.value);
    const rc=h('input',{type:'checkbox',checked:f.rec});rc.addEventListener('change',()=>f.rec=rc.checked);const ac=h('input',{type:'checkbox',checked:f.act});ac.addEventListener('change',()=>f.act=ac.checked);
    return h('article',{class:'obj'},h('div',{class:'grid2'},field('Service',nm),field('Description',ds)),
     h('div',{class:'row'},...['s','m','l','xl'].map(z=>h('label',{class:'small'},(T.size_labels[z]||z)+' $',n(z,'Price for '+(T.size_labels[z]||z))))),
     h('div',{class:'row'},h('label',{class:'consent'},rc,h('span',{},'Can be recurring')),h('label',{class:'consent'},ac,h('span',{},'Offered')),
      manager()?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('sv'+(x.id||'new'),async()=>{await db.rpc('nrs_ops_save_service',{p_workspace:S.ws.id,p_id:x.id||null,p_name:f.name,p_description:f.desc,
       p_s:Math.round(f.s*100),p_m:Math.round(f.m*100),p_l:Math.round(f.l*100),p_xl:Math.round(f.xl*100),p_recurring:f.rec,p_active:f.act,p_sort:x.sort||D.sv.length+1});toast('Saved.','good');render()})},x.id?'Save':'Add service'):null))};
   body=[card('Storefront',S.ep?h('p',{class:'muted'},'Private storefront configuration. Publishing and card payments are disabled until separate commercial qualification.'):h('p',{},'Live at ',h('a',{href:storeUrl,target:'_blank',rel:'noopener'},storeUrl),' · card payments: ',h('b',{},s.card_payments?'on':'off (customers are confirmed and paid manually until the platform turns cards on)')),
     h('div',{class:'grid2'},field('Company name',i('brand',{maxlength:80})),field('Tagline',i('tagline',{maxlength:160}))),h('div',{class:'grid2'},field('Phone',i('phone',{maxlength:30})),field('Email',i('email',{type:'email',maxlength:180}))),
     field('ZIP codes you serve (comma separated, blank = any)',i('zips',{maxlength:400})),
     h('div',{class:'grid3'},field('Weekly discount %',i('dw',{type:'number',min:0,max:50})),field('Every-2-weeks discount %',i('db',{type:'number',min:0,max:50})),field('Every-4-weeks discount %',i('dm',{type:'number',min:0,max:50}))),
     field('Provider pay (% of visit price)',i('pay',{type:'number',min:10,max:90}),'What a provider earns per completed visit. Shown to them before they accept.'),
     h('label',{class:'consent'},act,h('span',{},'Taking bookings')),
     manager()?h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('ss',async()=>{await db.rpc('nrs_ops_save_storefront',{p_workspace:S.ws.id,p_brand:v.brand,p_tagline:v.tagline,p_phone:v.phone,p_email:v.email,
      p_zips:String(v.zips).split(/[\s,]+/).filter(Boolean),p_dw:v.dw,p_db:v.db,p_dm:v.dm,p_pay_pct:v.pay,p_active:S.ep?false:v.active});toast('Storefront saved.','good');render()})},'Save storefront'):null),
    card('Services and prices',h('div',{class:'stack'},...D.sv.map(svcRow),svcRow({})))]}
  const weekRev=D.vi.filter(v=>v.scheduled_date>=D.today&&v.scheduled_date<=new Date(Date.now()+7*864e5).toISOString().slice(0,10)&&['scheduled','assigned'].includes(v.status));
  return [head(D.sf.brand,(T.name||'')+' · '+D.sf.city+', '+D.sf.state),...banner(),h('div',{'data-newlink':''},flash()),
   h('div',{class:'kpis'},...[[D.pl.filter(p=>p.status==='active').length,'Active plans'],[weekRev.length,'Visits next 7 days'],[weekRev.filter(v=>!v.provider_id).length,'Unassigned'],[active.length,'Active providers'],[tasks.length,'Need you']]
    .map(([n,l])=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l)))),tabs,...[].concat(body)]}
 const sp2=s=>pill(String(s).replace(/_/g,' '),VST[s]||SC[s]||'st-plan');
 async function photos(v){try{const r=await opsCall('owner_photos',{visit_id:v.id});
  const dlg=h('div',{class:'ops-photos',role:'dialog','aria-label':'Visit photos'},h('div',{class:'row'},h('b',{},'Photos · '+dd(v.scheduled_date)),h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>dlg.remove()},'Close')),
   r.photos.length?h('div',{class:'ops-grid'},...r.photos.map(p=>h('figure',{},h('img',{src:p.url,alt:p.phase+' photo',loading:'lazy'}),h('figcaption',{},p.phase+(p.area?' · '+p.area:''))))):empty('No photos.'),
   v.qa&&v.qa.checked_at?h('p',{class:'small'},'QA: ',v.qa.passed?'passed':'failed',' · ',String(v.qa.before_photos),' before / ',String(v.qa.after_photos),' after'):null);
  document.body.append(dlg);dlg.querySelector('button').focus()}catch(e){toast(errMsg(e),'bad')}}
 const VIEWS={overview,executive,quotes,buyers,ops:()=>[],'business-ops':()=>[],identity,offerings,workforce,opportunities,pipeline,orders,performance,intelligence,network:()=>network(false),membership,settings,
  support:()=>[head('Support'),card(null,h('p',{},'Email ',h('a',{href:'mailto:chayson@niterun.com?subject=NiteRun%20Services%20support'},'chayson@niterun.com'),'. Include your business name, never your password.'))]};
 async function render(){
  const [view,arg]=(location.hash.slice(1)||'overview').split('/');
  const unitView=S.ep?((S.ep.package_id==='business_ops'||S.ep.package_id.startsWith('ai_'))?'business-ops':'ops'):null;
  const allowed=S.ep?[unitView,'settings','support']:null;
  const key=allowed&&!allowed.includes(view)?unitView:(view==='report'||view==='activity'||VIEWS[view]?view:'overview');
  document.querySelectorAll('.ops-photos').forEach(x=>x.remove());
  const pend=S.aps.filter(a=>a.status==='pending').length,openP=S.props.filter(p=>p.status==='proposed').length;
  const nav=h('nav',{class:'side','aria-label':'Workspace'},h('div',{class:'side-ws'},h('small',{},'YOUR BUSINESS'),h('strong',{},brand())),
   h('a',{href:BASE+'enterprise/portfolio/'},'Enterprise portfolio'),
   ...(S.ep?.package_id?.startsWith('ai_')?[h('a',{href:BASE+'enterprise/intelligence/?workspace='+encodeURIComponent(S.ws.id)},'AI intelligence')]:[]),
   ...NAV.filter(([k])=>!allowed||allowed.includes(k)).map(([k,t])=>h('a',{href:'#'+k,class:(k===key||(key==='report'&&k==='orders'))?'on':'','aria-current':k===key?'page':null},t,
    k==='pipeline'&&pend?h('span',{class:'count'},String(pend)):null,k==='intelligence'&&openP?h('span',{class:'count'},String(openP)):null)));
  const main=h('div',{class:'app-main'},h('p',{class:'muted'},'Loading…'));
  root.replaceChildren(h('div',{class:'app-grid'},nav,main));
  try{const c=key==='report'?await report(arg):key==='activity'?await activity(arg):key==='ops'?await opsView(arg):key==='business-ops'?await (await import('./business-operations.mjs')).businessOperationsView({workspace:S.ws,role:S.ws?.role,db,h,rerender:()=>main.isConnected?render():Promise.resolve(),guard}):VIEWS[key]();if(!main.isConnected)return;main.replaceChildren(...(S.ep?[h('div',{class:'alert warn'},'Private enterprise setup · Commercial launch hold. ',h('a',{href:BASE+'enterprise/portfolio/'},'View readiness and portfolio'))]:[]),...[].concat(c))}
  catch(e){main.replaceChildren(empty('Could not load this section: '+errMsg(e)))}
 }
 boot();
})();
