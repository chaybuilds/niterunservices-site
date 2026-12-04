// NiteRun Services customer dashboard. All data is live from the database; nothing is hardcoded.
// Untrusted text (business names, website titles, drafts) is always rendered with textContent.
(function(){
 const root=document.querySelector('[data-app]');if(!root)return;
 const {auth,db,runWorker,newKey}=window.NRS;
 const BASE=location.pathname.replace(/app\/?$/,'');
 const INDUSTRIES={restaurants:'Restaurants',cafes:'Cafes',dentists:'Dental practices',gyms:'Gyms & fitness',auto_repair:'Auto repair',hair_salons:'Hair salons',
  beauty:'Beauty businesses',real_estate:'Real estate offices',law_firms:'Law firms',accountants:'Accounting firms',insurance_agents:'Insurance agencies',
  hotels:'Hotels',veterinary:'Veterinary clinics',car_dealers:'Car dealerships',contractors:'Trades & contractors'};
 const METRICS={qualified_conversations:'Qualified sales conversations',qualified_opportunities:'Qualified opportunities',meetings_booked:'Meetings booked'};
 const NAV=[['overview','Overview'],['services','My services'],['objectives','Objectives'],['workforce','AI workforce'],['opportunities','Companies & opportunities'],
  ['approvals','Tasks & approvals'],['activity','Activity & evidence'],['integrations','Integrations'],['settings','Settings'],['support','Support']];
 const PLANNED=['Products & suppliers','Campaigns','Conversations','Agreements','Transactions','Financial performance','Intelligence','Billing'];
 const S={user:null,admin:false,defs:[],ws:null,workspaces:[],inst:[],obj:[],runs:[],opps:[],aps:[],audit:[],ctl:null,busy:new Set()};

 // ---------- tiny DOM helpers (never innerHTML with data)
 function h(tag,attrs,...kids){const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;
   if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else if(k==='text')el.textContent=v;else el.setAttribute(k,v===true?'':v)}
  for(const k of kids.flat()){if(k==null||k===false)continue;el.append(k instanceof Node?k:document.createTextNode(String(k)))}
  return el}
 const fmt=t=>t?new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';
 const pill=(txt,cls)=>h('span',{class:'st '+cls},txt);
 const stateCls={queued:'st-dev',running:'st-dev',succeeded:'st-live',failed:'st-bad',cancelled:'st-plan',pending:'st-dev',approved:'st-live',rejected:'st-plan',
  active:'st-live',paused:'st-dev',revoked:'st-bad',new:'st-plan',qualified:'st-live',approved_for_outreach:'st-live'};
 const toast=(msg,kind='')=>{let t=document.querySelector('.app-toast');if(!t){t=h('div',{class:'app-toast',role:'status','aria-live':'polite'});document.body.append(t)}
  t.className='app-toast show '+kind;t.textContent=msg;clearTimeout(t._t);t._t=setTimeout(()=>t.className='app-toast',4200)};
 const errMsg=e=>(e&&e.message)||'Something went wrong.';
 async function guard(key,fn){if(S.busy.has(key))return;S.busy.add(key);try{return await fn()}catch(e){toast(errMsg(e),'bad')}finally{S.busy.delete(key)}}

 // ---------- data
 async function load(){
  const ws=S.ws.id;
  const [inst,obj,runs,opps,aps,audit,ctl]=await Promise.all([
   db.select('nrs_service_instances','workspace_id=eq.'+ws+'&select=*'),
   db.select('nrs_objectives','workspace_id=eq.'+ws+'&order=created_at.desc&select=*'),
   db.select('nrs_workflow_runs','workspace_id=eq.'+ws+'&order=created_at.desc&limit=40&select=*'),
   db.select('nrs_opportunities','workspace_id=eq.'+ws+'&order=score.desc,name.asc&limit=300&select=*'),
   db.select('nrs_approvals','workspace_id=eq.'+ws+'&order=created_at.desc&limit=150&select=*'),
   db.select('nrs_audit_events','workspace_id=eq.'+ws+'&order=id.desc&limit=150&select=*'),
   db.select('nrs_controls','id=eq.1&select=global_execution_enabled,reason,updated_at')]);
  Object.assign(S,{inst,obj,runs,opps,aps,audit,ctl:ctl[0]||null});
  const w=await db.select('nrs_workspaces','id=eq.'+ws+'&select=*');if(w[0])S.ws={...w[0],role:S.ws.role};
 }

 // ---------- boot
 async function boot(){
  try{
   S.user=await auth.user();
   if(!S.user){location.replace(BASE+'login/');return}
   const [defs,mem,adm]=await Promise.all([db.select('nrs_service_definitions','select=*&order=availability.desc,id.asc'),
    db.select('nrs_memberships','user_id=eq.'+S.user.id+'&select=workspace_id,role'),db.select('nrs_admins','user_id=eq.'+S.user.id+'&select=user_id')]);
   S.defs=defs;S.admin=adm.length>0;
   const order=['staging_pilot','in_development','planned'];S.defs.sort((a,b)=>order.indexOf(a.availability)-order.indexOf(b.availability));
   if(!mem.length)return onboarding();
   const wss=await db.select('nrs_workspaces','id=in.('+mem.map(m=>m.workspace_id).join(',')+')&select=*&order=created_at.asc');
   S.workspaces=wss.map(w=>({...w,role:(mem.find(m=>m.workspace_id===w.id)||{}).role}));
   const saved=(()=>{try{return localStorage.getItem('nrs_ws')}catch{return null}})();
   S.ws=S.workspaces.find(w=>w.id===saved)||S.workspaces[0];
   await load();
   if(!S.inst.length||!S.obj.length)return onboarding();
   window.addEventListener('hashchange',render);render();
   if(S.runs.some(r=>r.state==='running'||r.state==='queued'))poll();
  }catch(e){root.replaceChildren(h('div',{class:'app-loading'},h('p',{},'Could not load your workspace: '+errMsg(e)),
   h('button',{class:'btn btn-primary',onclick:()=>location.reload()},'Try again'),' ',h('button',{class:'btn btn-outline-dark',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')))}
 }

 // ---------- onboarding (account → service → business → objective → limits → accounts → authority → plan → activate)
 function onboarding(){
  const pre=new URLSearchParams(location.search).get('service');
  const f={service:'customer-acquisition',wsName:S.ws?S.ws.name:'',offer:'',title:'',metric:'qualified_conversations',target:3,deadline:'',industry:'dentists',city:'',state:'NC',radius:10,budget:0,restrictions:'',mode:'supervised'};
  let step=0;
  const steps=['Service','Business','Objective','Limits','Accounts','Authority','Plan'];
  const wrap=h('div',{class:'onb'});root.replaceChildren(wrap);
  const field=(label,input,hint)=>h('label',{class:'field'},h('span',{},label),input,hint?h('small',{class:'muted'},hint):null);
  const inp=(k,attrs={})=>{const el=h(attrs.tag||'input',{...attrs,tag:null,value:attrs.tag?null:String(f[k]??'')});if(attrs.tag)el.value=f[k]??'';
   el.addEventListener('input',()=>{f[k]=el.type==='number'?Number(el.value):el.value});return el};
  const sel=(k,opts)=>{const el=h('select',{},...Object.entries(opts).map(([v,t])=>h('option',{value:v,selected:String(f[k])===v},t)));el.addEventListener('change',()=>f[k]=el.value);return el};
  function view(){
   const body=h('div',{class:'onb-body'});
   if(step===0){body.append(h('h2',{},'Choose a commercial service'),h('p',{class:'muted'},'Only services that can deliver today can be activated.'),
    h('div',{class:'onb-svcs'},...S.defs.map(d=>{const ok=d.availability==='staging_pilot';
     return h('label',{class:'onb-svc'+(ok?'':' disabled')},h('input',{type:'radio',name:'svc',value:d.id,checked:f.service===d.id&&ok,disabled:!ok,onchange:()=>f.service=d.id}),
      h('div',{},h('strong',{},d.name),' ',pill(ok?'Free pilot':d.availability==='planned'?'Planned':'In development',ok?'st-live':d.availability==='planned'?'st-plan':'st-dev'),h('p',{},d.definition.tagline)))})))}
   if(step===1){body.append(h('h2',{},'Your business'),field('Workspace or business name',inp('wsName',{maxlength:80,required:true,placeholder:'e.g. Coastal Waitlist Co.'})),
    field('What do you offer? (one or two sentences, used in outreach drafts)',inp('offer',{tag:'textarea',rows:3,maxlength:600,placeholder:'We help dental practices fill last-minute cancellations with a simple text waitlist.'}),'Write it the way you would say it to a prospect.'))}
   if(step===2){body.append(h('h2',{},'Set a measurable objective'),field('Objective name',inp('title',{maxlength:140,placeholder:'Book 3 sales conversations with Wilmington dentists'})),
    h('div',{class:'grid2'},field('Outcome to measure',sel('metric',METRICS)),field('Target',inp('target',{type:'number',min:1,max:10000}))),
    h('div',{class:'grid2'},field('Target industry',sel('industry',INDUSTRIES)),field('Deadline (optional)',inp('deadline',{type:'date'}))),
    h('div',{class:'grid3'},field('City',inp('city',{maxlength:60,placeholder:'Wilmington'})),field('State',inp('state',{maxlength:2,placeholder:'NC'})),field('Radius (km)',inp('radius',{type:'number',min:1,max:40}))))}
   if(step===3){body.append(h('h2',{},'Budget, resources and restrictions'),field('Monthly budget for paid tools (USD)',inp('budget',{type:'number',min:0,max:100000}),'Research mode uses free public data and spends nothing. This cap applies when paid tools exist.'),
    field('Restrictions: what must the system never do?',inp('restrictions',{tag:'textarea',rows:3,maxlength:1000,placeholder:'No cold calls. Never mention competitors. Only contact businesses with a website.'})))}
   if(step===4){body.append(h('h2',{},'Connect accounts'),h('p',{},'No accounts are needed for research mode. We will never ask for passwords to your other accounts.'),
    h('ul',{class:'ticks plain'},h('li',{},pill('Live','st-live'),' Public business directory (OpenStreetMap)'),h('li',{},pill('Live','st-live'),' Public website verification'),h('li',{},pill('Planned','st-plan'),' Gmail sending and reply tracking')))}
   if(step===5){body.append(h('h2',{},'Choose its authority'),...[['research','Research mode','Discover, verify and draft. Takes no external action.'],['supervised','Supervised execution','Same as research, and every outreach draft waits for your approval. Sending is done by you until Gmail is connected.']]
    .map(([v,t,d])=>h('label',{class:'onb-svc'},h('input',{type:'radio',name:'mode',value:v,checked:f.mode===v,onchange:()=>f.mode=v}),h('div',{},h('strong',{},t),h('p',{},d)))),
    h('label',{class:'onb-svc disabled'},h('input',{type:'radio',disabled:true}),h('div',{},h('strong',{},'Bounded autonomy '),pill('Not available','st-plan'),h('p',{},'Unlocks only after supervised execution is proven.'))))}
   if(step===6){const ind=INDUSTRIES[f.industry];body.append(h('h2',{},'Review the operating plan'),h('ol',{class:'plan'},
    h('li',{},'Locate ',h('b',{},`${f.city}, ${String(f.state).toUpperCase()}`),' and search public business records for ',h('b',{},ind),' within ',String(f.radius),' km.'),
    h('li',{},'Keep up to 25 named businesses and store each source record as evidence.'),
    h('li',{},'Visit up to 12 listed websites; record HTTP status, page title and a fingerprint.'),
    h('li',{},'Score each prospect on verified signals only and show the reasons.'),
    h('li',{},f.mode==='supervised'?'Draft outreach for the top 3 verified prospects and wait for your approval. Nothing is sent.':'Prepare recommendations only. No drafts, nothing sent.'),
    h('li',{},'Measure progress toward ',h('b',{},`${f.target} ${METRICS[f.metric].toLowerCase()}`),f.deadline?' by '+f.deadline:'','.')),
    h('p',{class:'muted'},'Limits: 10 runs per day per workspace, 3 retries per run. Restrictions: '+(f.restrictions||'none set')+'.'))}
   const err=h('div',{class:'form-status',role:'status','aria-live':'polite'});
   const back=h('button',{class:'btn btn-outline-dark',type:'button',disabled:step===0,onclick:()=>{step--;view()}},'Back');
   const nextBtn=h('button',{class:'btn btn-primary',type:'button'},step===steps.length-1?'Activate':'Continue');
   nextBtn.addEventListener('click',async()=>{
    const bad=validate();if(bad){err.className='form-status error';err.textContent=bad;return}
    if(step<steps.length-1){step++;return view()}
    nextBtn.disabled=true;err.className='form-status pending';err.textContent='Activating…';
    try{
     if(!S.ws){const id=await db.rpc('nrs_create_workspace',{p_name:f.wsName.trim()});S.ws={id,name:f.wsName};try{localStorage.setItem('nrs_ws',id)}catch{}}
     const inst=await db.rpc('nrs_activate_service',{p_workspace:S.ws.id,p_service:f.service,p_mode:f.mode});
     await db.rpc('nrs_create_objective',{p_instance:inst,p_title:f.title.trim(),p_metric:f.metric,p_target:Number(f.target),p_deadline:f.deadline||null,
      p_offer:f.offer.trim(),p_icp:{industry:f.industry,city:f.city.trim(),state:String(f.state).trim().toUpperCase(),radius_km:Number(f.radius)},p_budget_cents:Math.round(Number(f.budget||0)*100),p_restrictions:f.restrictions.trim()});
     history.replaceState(null,'',BASE+'app/#objectives');location.reload();
    }catch(e){nextBtn.disabled=false;err.className='form-status error';err.textContent=errMsg(e)}
   });
   wrap.replaceChildren(h('div',{class:'onb-head'},h('span',{class:'eyebrow eyebrow-dark'},'SET UP · STEP '+(step+1)+' OF '+steps.length),
    h('ol',{class:'onb-steps'},...steps.map((s,i)=>h('li',{class:i===step?'on':i<step?'done':''},s)))),body,h('div',{class:'onb-actions'},back,nextBtn),err);
   const first=body.querySelector('input,select,textarea');if(first)first.focus();
  }
  function validate(){
   if(step===1){if(f.wsName.trim().length<2)return 'Enter a business name.';if(f.offer.trim().length<10)return 'Describe your offer in at least 10 characters.'}
   if(step===2){if(f.title.trim().length<4)return 'Name the objective.';if(f.city.trim().length<2)return 'Enter a city.';if(!/^[A-Za-z]{2}$/.test(String(f.state).trim()))return 'Use a 2-letter state code.';
    if(!(f.radius>=1&&f.radius<=40))return 'Radius must be 1 to 40 km.';if(!(f.target>=1))return 'Target must be at least 1.';
    if(f.deadline&&new Date(f.deadline)<new Date(new Date().toDateString()))return 'Deadline is in the past.'}
   return null}
  if(pre&&S.defs.some(d=>d.id===pre&&d.availability==='staging_pilot'))f.service=pre;
  if(S.ws&&S.inst.length){step=2;f.wsName=S.ws.name;if(S.obj[0]){f.offer=S.obj[0].offer;f.mode=(S.inst[0]||{}).automation_mode||f.mode}}
  view();
 }

 // ---------- runs
 let polling=null;
 function poll(){if(polling)return;polling=setInterval(async()=>{try{await load();render();if(!S.runs.some(r=>r.state==='running'||r.state==='queued')){clearInterval(polling);polling=null}}catch{}},4000)}
 async function execute(runId,token){
  toast('Research running. This usually takes 20–60 seconds.');poll();
  const w=await runWorker(runId,token);
  await load();render();
  if(w.data&&w.data.ok)toast(`Done: ${w.data.summary?w.data.summary.kept+' businesses, '+w.data.summary.verified+' verified websites, '+w.data.summary.approvals_created+' drafts':'no businesses found'}.`,'good');
  else if(w.status===409)toast('Run not started: '+((w.data&&w.data.reason)||'not claimable').replace(/_/g,' ')+'.','bad');
  else toast('Run failed: '+((w.data&&w.data.error)||'worker unavailable')+'. You can retry it.','bad');
 }
 const startRun=o=>guard('run:'+o.id,async()=>{const r=await db.rpc('nrs_request_run',{p_objective:o.id,p_idempotency_key:newKey()});await load();render();await execute(r.run_id,r.claim_token)});
 const retryRun=r=>guard('retry:'+r.id,async()=>{const x=await db.rpc('nrs_retry_run',{p_run:r.id});await load();render();await execute(x.run_id,x.claim_token)});

 // ---------- views
 const card=(title,...kids)=>h('section',{class:'panel'},title?h('h2',{},title):null,...kids);
 const empty=t=>h('p',{class:'empty'},t);
 const manager=()=>['owner','admin'].includes(S.ws.role||(S.workspaces.find(w=>w.id===S.ws.id)||{}).role);
 function banner(){
  const out=[];
  if(S.ctl&&!S.ctl.global_execution_enabled)out.push(h('div',{class:'alert bad'},'Platform-wide emergency stop is on. No research can run. ',S.ctl.reason||''));
  if(S.ws.paused)out.push(h('div',{class:'alert warn'},'This workspace is paused. Resume it in Settings to run research.'));
  return out}
 function kpis(){
  const v=S.opps.filter(o=>o.website_verified).length,p=S.aps.filter(a=>a.status==='pending').length,ok=S.runs.filter(r=>r.state==='succeeded').length;
  const k=(n,l)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},l));
  return h('div',{class:'kpis'},k(S.obj.filter(o=>o.status==='active').length,'Active objectives'),k(S.opps.length,'Companies found'),k(v,'Websites verified'),k(p,'Awaiting approval'),k(ok,'Completed runs'))}
 function objectiveCard(o){
  const runs=S.runs.filter(r=>r.objective_id===o.id);const last=runs[0];const active=runs.some(r=>r.state==='queued'||r.state==='running');
  const qualified=S.opps.filter(x=>x.objective_id===o.id&&(x.status==='qualified'||x.status==='approved_for_outreach')).length;
  const btn=h('button',{class:'btn btn-primary btn-sm',disabled:active||!manager()||S.ws.paused||(S.ctl&&!S.ctl.global_execution_enabled),onclick:()=>startRun(o)},active?'Running…':'Run research');
  return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},o.title),h('p',{class:'muted'},`${INDUSTRIES[o.icp.industry]||o.icp.industry} · ${o.icp.city}, ${o.icp.state} · ${o.icp.radius_km} km`)),pill(o.status,stateCls[o.status]||'st-plan')),
   h('div',{class:'obj-meta'},h('span',{},'Goal: ',h('b',{},`${o.target_value} ${(METRICS[o.metric]||o.metric).toLowerCase()}`),o.deadline?' by '+o.deadline:''),
    h('span',{},'Prospects qualified or approved: ',h('b',{},String(qualified))),h('span',{class:'muted'},'Conversations are confirmed manually until Gmail is connected.')),
   h('p',{class:'obj-offer'},'Offer: ',o.offer),o.restrictions?h('p',{class:'muted'},'Restrictions: '+o.restrictions):null,
   h('div',{class:'obj-foot'},btn,last?h('span',{class:'muted'},'Last run: ',pill(last.state,stateCls[last.state]),' ',fmt(last.created_at)):h('span',{class:'muted'},'Not run yet')))}
 function runsTable(list){
  if(!list.length)return empty('No research runs yet. Open Objectives and press Run research.');
  return h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Started','Objective','State','Attempts','Result',''].map(t=>h('th',{},t)))),
   h('tbody',{},...list.map(r=>{const o=S.obj.find(x=>x.id===r.objective_id);const sm=r.summary||{};
    const res=r.state==='succeeded'?`${sm.kept??0} kept of ${sm.found??0} · ${sm.verified??0}/${sm.websites_checked??0} sites verified · ${sm.approvals_created??0} drafts`:(r.error||'');
    const canRetry=manager()&&(r.state==='failed'||(r.state==='queued'))&&r.attempts<r.max_attempts;
    return h('tr',{},h('td',{},fmt(r.created_at)),h('td',{},o?o.title:'—'),h('td',{},pill(r.state,stateCls[r.state])),h('td',{},`${r.attempts}/${r.max_attempts}`),h('td',{class:'wrapcell'},res),
     h('td',{},canRetry?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>retryRun(r)},'Retry'):h('a',{href:'#activity/'+r.id},'Evidence')))}))))}
 function oppsTable(){
  if(!S.opps.length)return empty('No companies yet. Run research on an objective to discover real businesses.');
  return h('div',{class:'table-wrap'},h('table',{class:'opps'},h('thead',{},h('tr',{},...['Company','Score','Website','Contact','Status',''].map(t=>h('th',{},t)))),
   h('tbody',{},...S.opps.map(o=>{
    const site=o.website?h('a',{href:/^https?:/i.test(o.website)?o.website:'https://'+o.website,target:'_blank',rel:'noopener noreferrer nofollow'},o.website.replace(/^https?:\/\//,'').slice(0,40)):h('span',{class:'muted'},'none listed');
    const why=h('details',{},h('summary',{},'Why'),h('ul',{},...(o.score_reasons||[]).map(r=>h('li',{},r))),h('a',{href:'https://www.openstreetmap.org/'+o.source_ref,target:'_blank',rel:'noopener noreferrer'},'Source record ↗'));
    const act=manager()&&o.status!=='approved_for_outreach'?h('span',{class:'row-actions'},
     o.status!=='qualified'?h('button',{class:'linklike',onclick:()=>guard('op'+o.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:o.id,p_status:'qualified'});await load();render()})},'Qualify'):null,
     o.status!=='rejected'?h('button',{class:'linklike',onclick:()=>guard('op'+o.id,async()=>{await db.rpc('nrs_set_opportunity_status',{p_opportunity:o.id,p_status:'rejected'});await load();render()})},'Reject'):null):null;
    return h('tr',{},h('td',{},h('strong',{},o.name),h('div',{class:'muted small'},o.address||'')),h('td',{},h('span',{class:'score'},String(o.score))),
     h('td',{},site,' ',o.website?pill(o.website_verified?'verified':'unverified',o.website_verified?'st-live':'st-plan'):null),
     h('td',{},o.phone||h('span',{class:'muted'},'—')),h('td',{},pill(o.status.replace(/_/g,' '),stateCls[o.status]||'st-plan')),h('td',{},why,act))}))))}
 function approvals(){
  const pend=S.aps.filter(a=>a.status==='pending'),done=S.aps.filter(a=>a.status!=='pending');
  const one=a=>{const o=S.opps.find(x=>x.id===a.opportunity_id)||{};const p=a.payload||{};
   const note=h('input',{type:'text',maxlength:500,placeholder:'Optional note','aria-label':'Decision note'});
   const copy=h('button',{class:'linklike',onclick:async()=>{try{await navigator.clipboard.writeText('Subject: '+p.subject+'\n\n'+p.body);toast('Draft copied.','good')}catch{toast('Copy not available in this browser.','bad')}}},'Copy draft');
   return h('article',{class:'approval'},h('div',{class:'obj-head'},h('div',{},h('h3',{},o.name||'Prospect'),h('p',{class:'muted'},'Outreach draft · created '+fmt(a.created_at))),pill(a.status,stateCls[a.status])),
    h('p',{class:'draft-subj'},'Subject: ',p.subject||''),h('pre',{class:'draft'},p.body||''),h('p',{class:'muted small'},p.note||''),
    a.status==='pending'&&manager()?h('div',{class:'obj-foot'},note,
     h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('ap'+a.id,async()=>{await db.rpc('nrs_decide_approval',{p_approval:a.id,p_decision:'approved',p_note:note.value});await load();render();toast('Approved and recorded. Send it yourself; nothing was sent.','good')})},'Approve'),
     h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('ap'+a.id,async()=>{await db.rpc('nrs_decide_approval',{p_approval:a.id,p_decision:'rejected',p_note:note.value});await load();render()})},'Reject'),copy)
    :h('div',{class:'obj-foot'},h('span',{class:'muted'},a.decided_at?'Decided '+fmt(a.decided_at)+(a.note?' · '+a.note:''):''),copy))};
  return [card('Waiting for your approval',pend.length?h('div',{class:'stack'},...pend.map(one)):empty('Nothing waiting. Drafts appear here after a research run in supervised mode.')),
   card('Decided',done.length?h('div',{class:'stack'},...done.map(one)):empty('No decisions yet.'))]}
 async function activity(runId){
  const tl=h('ol',{class:'timeline'},...S.audit.map(e=>h('li',{},h('div',{class:'tl-head'},h('strong',{},e.event.replace('.',' · ').replace(/_/g,' ')),h('time',{},fmt(e.created_at))),
   e.reason?h('p',{},e.reason):null,h('p',{class:'muted small'},'Actor: '+e.actor_type+' · Authorized by: '+(e.authorized_by.startsWith('user:')&&S.user&&e.authorized_by===('user:'+S.user.id)?'you':e.authorized_by.split(':')[0].replace('run_request','your run request'))+(e.target_type?' · '+e.target_type:'')))));
  const runPick=h('select',{'aria-label':'Choose run'},...S.runs.map(r=>h('option',{value:r.id,selected:r.id===runId},fmt(r.created_at)+' · '+r.state)));
  const evBox=h('div',{});
  async function loadEv(id){if(!id){evBox.replaceChildren(empty('No runs yet.'));return}
   evBox.replaceChildren(h('p',{class:'muted'},'Loading evidence…'));
   try{const ev=await db.select('nrs_evidence_records','run_id=eq.'+id+'&order=fetched_at.asc&limit=300&select=id,kind,source_url,http_status,content_sha256,excerpt,fetched_at');
    evBox.replaceChildren(ev.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Kind','Source','HTTP','Fingerprint','Excerpt','Time'].map(t=>h('th',{},t)))),
     h('tbody',{},...ev.map(x=>h('tr',{},h('td',{},x.kind.replace('_',' ')),h('td',{class:'wrapcell'},h('a',{href:x.source_url,target:'_blank',rel:'noopener noreferrer nofollow'},x.source_url.replace(/^https?:\/\//,'').slice(0,60))),
      h('td',{},x.http_status??'—'),h('td',{},h('code',{title:x.content_sha256||''},x.content_sha256?x.content_sha256.slice(0,12)+'…':'—')),h('td',{class:'wrapcell'},x.excerpt),h('td',{},fmt(x.fetched_at)))))))
     :empty('This run stored no evidence.'))}catch(e){evBox.replaceChildren(empty(errMsg(e)))}}
  runPick.addEventListener('change',()=>loadEv(runPick.value));
  loadEv(runId||(S.runs[0]&&S.runs[0].id));
  return [card('Evidence by run',h('div',{class:'row'},h('label',{class:'muted'},'Run: ',runPick)),evBox),card('Activity timeline',S.audit.length?tl:empty('No activity yet.'))]}
 function services(){
  return card('My services',h('div',{class:'stack'},...S.defs.map(d=>{const i=S.inst.find(x=>x.service_id===d.id);const ok=d.availability==='staging_pilot';
   const ctrls=i&&manager()&&i.status!=='revoked'?h('span',{class:'row-actions'},
    i.status==='active'?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('i'+i.id,async()=>{await db.rpc('nrs_set_instance_status',{p_instance:i.id,p_status:'paused',p_reason:'Paused from dashboard'});await load();render()})},'Pause')
     :h('button',{class:'btn btn-primary btn-sm',onclick:()=>guard('i'+i.id,async()=>{await db.rpc('nrs_set_instance_status',{p_instance:i.id,p_status:'active',p_reason:'Resumed from dashboard'});await load();render()})},'Resume'),
    h('button',{class:'btn btn-danger btn-sm',type:'button'},'Revoke')):null;
   const row=h('article',{class:'svc-row'+(ok?'':' disabled')},h('div',{},h('h3',{},d.name,' ',pill(ok?'Free pilot':d.availability==='planned'?'Planned':'In development',ok?'st-live':d.availability==='planned'?'st-plan':'st-dev')),
    h('p',{class:'muted'},d.definition.tagline),i?h('p',{},'Status: ',pill(i.status,stateCls[i.status]),' · Mode: ',i.automation_mode,' · v',String(i.service_version)):h('p',{class:'muted'},ok?'Not activated in this workspace.':'Cannot be activated yet.')),ctrls);
   if(ctrls){const rv=ctrls.querySelector('.btn-danger');rv.onclick=()=>armConfirm(rv,'Confirm revoke',()=>guard('i'+i.id,async()=>{await db.rpc('nrs_set_instance_status',{p_instance:i.id,p_status:'revoked',p_reason:'Revoked from dashboard'});await load();render()}))}
   return row})))}
 function armConfirm(btn,label,fn){if(btn.dataset.armed){fn();return}btn.dataset.armed='1';const t=btn.textContent;btn.textContent=label;setTimeout(()=>{delete btn.dataset.armed;btn.textContent=t},5000)}
 function settings(){
  const pw=h('input',{type:'password',minlength:10,maxlength:128,autocomplete:'new-password','aria-label':'New password'});
  const pauseBtn=h('button',{class:S.ws.paused?'btn btn-primary':'btn btn-danger'},S.ws.paused?'Resume workspace':'Emergency stop: pause workspace');
  pauseBtn.onclick=()=>armConfirm(pauseBtn,S.ws.paused?'Confirm resume':'Confirm emergency stop',()=>guard('pause',async()=>{await db.rpc('nrs_set_workspace_paused',{p_workspace:S.ws.id,p_paused:!S.ws.paused,p_reason:S.ws.paused?'Resumed by owner':'Emergency stop by owner'});await load();render();toast(S.ws.paused?'Workspace paused. Queued work cancelled.':'Workspace resumed.','good')}));
  const wsSel=S.workspaces.length>1?h('select',{onchange:e=>{try{localStorage.setItem('nrs_ws',e.target.value)}catch{}location.reload()}},...S.workspaces.map(w=>h('option',{value:w.id,selected:w.id===S.ws.id},w.name))):null;
  return [card('Workspace',h('p',{},h('strong',{},S.ws.name),' · your role: ',S.ws.role||'owner'),wsSel,h('p',{class:'muted'},'Pausing cancels queued runs immediately; running work stops at its next checkpoint.'),S.ws.role==='owner'||!S.ws.role?pauseBtn:null),
   card('Account',h('p',{},'Signed in as ',h('strong',{},S.user.email||'')),h('div',{class:'row'},pw,h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>guard('pw',async()=>{if(pw.value.length<10)throw new Error('Use at least 10 characters.');await auth.updatePassword(pw.value);pw.value='';toast('Password updated.','good')})},'Change password')),
    h('p',{},h('button',{class:'btn btn-outline-dark btn-sm',onclick:async()=>{await auth.signOut();location.replace(BASE+'login/')}},'Log out')),S.admin?h('p',{},h('a',{href:BASE+'admin/'},'Open the platform control center →')):null),
   card('Billing',h('p',{},'The Customer Acquisition pilot is free. Nothing is being charged and no card is on file.'))]}
 function integrations(){return card('Integrations',h('div',{class:'stack'},...[['OpenStreetMap business data','Live','st-live','Used for discovery. No account needed.'],['Website verification','Live','st-live','Checks listed websites and stores evidence.'],
  ['Gmail','Planned','st-plan','Will use Google OAuth. Requires Google verification before launch.'],['Stripe','Planned','st-plan','Only after a paid service is deliverable.'],['Amazon Selling Partner API','Planned','st-plan','Developer registration not completed.']]
  .map(([n,s,c,d])=>h('div',{class:'svc-row'},h('div',{},h('h3',{},n,' ',pill(s,c)),h('p',{class:'muted'},d))))))}
 function overview(){
  const o=S.obj.filter(x=>x.status==='active');
  return [h('div',{class:'page-head'},h('h1',{},S.ws.name),h('p',{class:'muted'},'Everything below is live data from your workspace.')),...banner(),kpis(),
   card('Active objectives',o.length?h('div',{class:'stack'},...o.map(objectiveCard)):empty('No active objectives.')),card('Recent research runs',runsTable(S.runs.slice(0,5)))]}
 function objectives(){
  const add=manager()?h('button',{class:'btn btn-outline-dark btn-sm',onclick:()=>{S.inst=S.inst.filter(i=>i.status==='active');if(!S.inst.length){toast('Resume or activate the service first.','bad');return}onboarding()}},'+ New objective'):null;
  return [h('div',{class:'page-head'},h('h1',{},'Objectives'),add),...banner(),h('div',{class:'stack'},...S.obj.map(objectiveCard))]}
 const VIEWS={overview,services:()=>[services()],objectives,workforce:async()=>{const page=[h('div',{class:'page-head'},h('h1',{},'AI workforce'),h('p',{class:'muted'},'Existing authenticated research tasks and evidence-backed next actions. Persistent background dispatch to customer accounts is not enabled.')),...banner(),card('Research runs',runsTable(S.runs))];try{const {readAuthenticatedWorkforce,assessAuthenticatedWorkforce}=await import('./nrs-workforce.mjs');const snap=await readAuthenticatedWorkforce(window.NRS,S.ws.id);const result=assessAuthenticatedWorkforce(snap);page.push(card('Capability registry',...result.capabilities.map(c=>h('p',{},h('strong',{},c.id),' — ',c.state.replace(/_/g,' ')))));page.push(card('Observed objective progress',result.observations.length?h('div',{class:'stack'},...result.observations.map(o=>h('article',{class:'obj'},h('h3',{},o.title),h('p',{},o.sampledBusinesses+' sampled businesses · '+o.documentedWebsiteChecks+' evidence-linked website checks · '+o.completedResearchRuns+' completed runs · '+o.pendingApprovals+' pending drafts')))):empty('No active objectives in the sampled records.')));page.push(card('Next actions and research hypotheses',result.proposals.length?h('div',{class:'stack'},...result.proposals.map(p=>h('article',{class:'obj'},h('h3',{},p.title),h('p',{},p.reason),h('p',{class:'muted'},p.classification.replace(/_/g,' ')),h('a',{class:'btn btn-outline-dark btn-sm',href:p.action},'Review')))):empty('No new proposals from these records.'),h('p',{class:'muted'},'These bounded samples are not evidence of buyer demand, realized savings or revenue.')))}catch(e){page.push(card('Workforce intelligence',empty('Authenticated capability data unavailable. No action was taken.')))}return page},
  opportunities:()=>[h('div',{class:'page-head'},h('h1',{},'Companies & opportunities'),h('p',{class:'muted'},'Real businesses from public records. Scores use verified signals only.')),card(null,oppsTable())],
  approvals:()=>[h('div',{class:'page-head'},h('h1',{},'Tasks & approvals'),h('p',{class:'muted'},'Approving records your decision. NiteRun Services does not send email yet.')),...approvals()],
  integrations:()=>[integrations()],settings,support:()=>[card('Support',h('p',{},'Email ',h('a',{href:'mailto:chayson@niterun.com?subject=NiteRun%20Services%20support'},'chayson@niterun.com'),'. Include your workspace name, never your password.'))]};
 async function render(){
  const [view,arg]=(location.hash.slice(1)||'overview').split('/');const key=VIEWS[view]||view==='activity'?view:'overview';
  const pendingN=S.aps.filter(a=>a.status==='pending').length;
  const nav=h('nav',{class:'side','aria-label':'Dashboard'},h('div',{class:'side-ws'},h('small',{},'WORKSPACE'),h('strong',{},S.ws.name)),
   ...NAV.map(([k,t])=>h('a',{href:'#'+k,class:k===key?'on':'', 'aria-current':k===key?'page':null},t,k==='approvals'&&pendingN?h('span',{class:'count'},String(pendingN)):null)),
   h('div',{class:'side-sep'},'COMING LATER'),...PLANNED.map(t=>h('span',{class:'side-off','aria-disabled':'true'},t,h('em',{},'planned'))));
  const main=h('div',{class:'app-main'});
  root.replaceChildren(h('div',{class:'app-grid'},nav,main));
  const content=key==='activity'?await activity(arg):await VIEWS[key]();
  main.replaceChildren(...[].concat(content));
 }
 boot();
})();
