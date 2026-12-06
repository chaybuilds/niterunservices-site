// Private intelligence lab: structured numerical evidence, not live customer data or external execution.
export const AI_MODELS=Object.freeze({
 ai_opportunity:{contract_value_cents:1000000,delivery_cost_cents:650000,bid_cost_cents:15000,win_probability_bps:2500,days_remaining:14,eligibility_confirmed:1},
 ai_sales:{fit_score:85,signal_score:75,contract_value_cents:150000,delivery_cost_cents:75000,conversion_probability_bps:1500,acquisition_cost_cents:3000},
 ai_bi:{prior_value:100,current_value:115,sample_count:50,minimum_sample:30},
 ai_recovery:{quote_value_cents:200000,delivery_cost_cents:120000,recovery_probability_bps:2000,followup_cost_cents:1000,contact_authorized:1,open_quote:1},
 ai_documents:{documents:20,fields_required:100,fields_verified:95,exceptions:2,minutes_per_document:4},
 ai_procurement:{current_unit_cents:1500,alternative_unit_cents:1200,monthly_units:500,switching_cost_cents:50000,qualification_confirmed:1},
 ai_support:{open_tickets:20,overdue_tickets:3,minutes_per_ticket:12,available_minutes:180,critical_tickets:1},
 ai_billing:{invoiced_cents:250000,received_cents:150000,credited_cents:10000,disputed_cents:20000,days_overdue:15},
 ai_ecommerce:{active_listings:100,listing_defects:8,open_orders:50,order_exceptions:4,minutes_per_exception:10},
 ai_property:{open_requests:15,overdue_requests:2,urgent_requests:1,minutes_per_request:20,available_minutes:240}
});
export function samplePacket(model){if(!Object.hasOwn(AI_MODELS,model))throw Error('Unknown model');return [{row_id:1,...AI_MODELS[model]}]}
export function parsePacket(raw,fields){
 if(typeof raw!=='string'||raw.length>20000||!Array.isArray(fields))throw Error('Invalid packet');
 const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length<1||rows.length>30)throw Error('Use 1–30 numeric rows.');
 const keys=['row_id',...fields],seen=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==keys.length)throw Error('Use exact numeric fields.');
  for(const k of keys){
   const v=row[k];
   const max=k.endsWith('_bps')?10000:k.endsWith('_score')?100:['eligibility_confirmed','qualification_confirmed','open_quote','contact_authorized'].includes(k)?1:k.endsWith('_cents')?1000000000:1000000;
   if(!Object.hasOwn(row,k)||!Number.isSafeInteger(v)||v<0||v>max||k==='row_id'&&v===0)throw Error('Invalid field: '+k);
  }
  if(seen.has(row.row_id))throw Error('Duplicate row ID');seen.add(row.row_id);
 }
 return rows;
}
export const isAIUnit=x=>typeof x==='string'&&Object.hasOwn(AI_MODELS,x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const fmt=k=>k.replaceAll('_',' ');
const val=(key,n)=>n===null?'Not applicable':key.endsWith('_cents')?(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'}):Number(n).toLocaleString('en-US',{maximumFractionDigits:2})+(key.endsWith('_pct')?'%':'');
async function boot(){
 const root=document.querySelector('[data-ai-intelligence]');if(!root)return;
 const {auth,db}=window.NRS;
 const h=(tag,attrs,...kids)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else if(['checked','disabled','selected'].includes(k))el[k]=!!v;else el.setAttribute(k,v===true?'':String(v))}for(const x of kids.flat()){if(x==null||x===false)continue;el.append(x instanceof Node?x:document.createTextNode(String(x)))}return el};
 const p=(s,c='muted')=>h('p',{class:c},s),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x);
 const field=(t,el)=>h('label',{class:'field'},h('span',{},t),el);
 const select=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 const input=(a,v='')=>{const el=h('input',a);el.value=v;return el};
 const stat=(t,v)=>h('div',{class:'obj'},h('strong',{},v),p(t));
 let busy=false,revision=0,w=null,key=null,fingerprint=null;
 const q=new URLSearchParams(location.search).get('workspace');if(uuid(q))w=q;
 const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
 const button=(label,fn,cls='btn btn-outline-dark btn-sm',refresh=true)=>h('button',{type:'button',class:cls,onclick:async e=>{
  if(busy)return;const el=e.currentTarget;busy=true;el.disabled=true;status.textContent='';
  try{await fn();if(refresh)await render()}catch(e){status.textContent='Not completed: check input bounds, current workspace authorization and execution controls. '+(e?.message?.startsWith('Invalid field:')?e.message:'')}finally{busy=false;el.disabled=false}
 }},label);
 async function render(){
  const g=++revision;
  try{
   const user=await auth.user();if(g!==revision)return;
   if(!user){root.replaceChildren(panel('AI enterprise intelligence',p('Sign in to your private operating unit.'),h('a',{class:'btn btn-primary',href:'../../login/?portfolio=1'},'Sign in'),h('a',{href:'../portfolio/'},'Enterprise portfolio')));return}
   const first=await db.rpc('nrs_ai_snapshot',{w:null}),ws=first.workspaces||[];
   if(!ws.some(x=>x.workspace_id===w))w=ws[0]?.workspace_id||null;
   const data=w?await db.rpc('nrs_ai_snapshot',{w}):first;if(g!==revision)return;
   const d=data.detail;
   if(!d){root.replaceChildren(panel('AI enterprise intelligence',p('Create an AI-native operating unit to access its private workflow.'),h('a',{class:'btn btn-primary',href:'../portfolio/'},'Open enterprise portfolio')));return}
   const pick=select(ws.map(x=>[x.workspace_id,x.name]));pick.value=w;pick.addEventListener('change',()=>{w=pick.value;key=null;fingerprint=null;render()});
   const kind=select([['synthetic','Synthetic example — practice only'],['operator_aggregate','Owner-attested non-sensitive aggregate — not independently verified']]);
   const date=input({type:'date'},new Date().toISOString().slice(0,10));
   const raw=h('textarea',{rows:14,maxlength:20000,spellcheck:'false','aria-label':'Structured numeric packet'});raw.value=JSON.stringify(samplePacket(d.package),null,2);
   const ok=h('input',{type:'checkbox'});kind.addEventListener('change',()=>{ok.checked=false;if(kind.value==='operator_aggregate')raw.value='';else raw.value=JSON.stringify(samplePacket(d.package),null,2)});
   const submit=button('Queue private intelligence run',async()=>{
    if(!ok.checked)throw Error('Consent');const records=parsePacket(raw.value,d.fields),payload={w,p_kind:kind.value,p_date:date.value,p_records:records,p_consent:true};
    const f=JSON.stringify(payload);if(f!==fingerprint||!key){key=crypto.randomUUID();fingerprint=f}
    await db.rpc('nrs_ai_submit',{...payload,p_key:key});key=null;fingerprint=null;
   },'btn btn-primary');
   const runs=(d.runs||[]).map(r=>{
    const items=r.result?.items||[],review=select([['source_insufficient','Source insufficient'],['calculation_issue','Calculation issue'],['scope_issue','Scope issue']]);
    return h('article',{class:'obj'},h('h3',{},r.source_kind.replaceAll('_',' ')+' · '+r.state),p('Evidence date '+r.observed_on+' · '+(r.decision||'No independent internal review')),
     r.result?.reason?p(r.result.reason):null,...items.map(i=>h('div',{class:'obj'},h('strong',{},'Row '+i.row_id+' · '+fmt(i.status)),p(i.recommendation),...Object.entries(i.metrics||{}).map(([k,n])=>p(fmt(k)+': '+val(k,n))))),
     p('Input receipt: '+r.input_sha256,'small muted'),r.output_sha256?p('Result receipt: '+r.output_sha256,'small muted'):null,
     r.state==='prepared'&&!r.decision&&!r.own_run?h('div',{class:'stack'},p('Separate current workspace manager review. This verifies internal calculation review only, not source facts or delivery.'),button('Accept internal calculation review',()=>db.rpc('nrs_ai_review',{w,p_run:r.id,p_decision:'accepted_internal',p_reason:'calculation_checked'})),field('Reason to reject',review),button('Reject internal result',()=>db.rpc('nrs_ai_review',{w,p_run:r.id,p_decision:'rejected',p_reason:review.value}))):null);
   });
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},d.name),p('Private enterprise intelligence · model v'+d.version)),button('Sign out',async()=>auth.signOut())),status,
    h('div',{class:'row'},h('a',{href:'../portfolio/'},'Portfolio'),h('a',{href:'../../app/?workspace='+encodeURIComponent(w)+'#business-ops'},'Shared acquisition and managed operations'),h('a',{href:'../../client/commercial/?workspace='+encodeURIComponent(w)},'Commercial readiness'),h('a',{href:'../evidence/?workspace='+encodeURIComponent(w)},'Research and delivery evidence')),
    panel('Operating intelligence',field('Enterprise',pick),p(d.boundary),...d.workflow.map(x=>p(x)),h('div',{class:'grid2'},stat('Queued runs',d.counts.queued),stat('Prepared results',d.counts.prepared),stat('Accepted internal reviews',d.counts.accepted_internal),stat('Existing prospect records',d.prospect_records)),p('Private deterministic workflow only. No paid model, client delivery, live customer access, external outreach or commercial launch.')),
    panel('Run a structured analysis',p('Use aggregate numbers only. No names, contact information, personal data, documents or secrets. Currency inputs are integer cents, probabilities are basis points (10000 = 100%), scores are 0–100 and confirmation flags are 0 or 1. Maximum 30 rows, 10 runs per workspace per day.'),field('Source class',kind),field('Evidence date (UTC)',date),p('Fields: row_id, '+d.fields.join(', ')),field('Numeric records (JSON)',raw),
     button('Reset to synthetic example',async()=>{kind.value='synthetic';raw.value=JSON.stringify(samplePacket(d.package),null,2);ok.checked=false},'btn btn-outline-dark btn-sm',false),
     h('label',{class:'consent'},ok,h('span',{},'I authorize this private aggregate calculation. The source is correctly classified, and I understand the result does not authorize external action.')),
     d.paused||!d.global_enabled?p('Execution stopped. Resume only through existing authorized controls.'):submit,button('Refresh results',async()=>{}),p('The scheduled worker evaluates queued analyses every five minutes. Check the result and its assumptions before use.')),
    panel('Evidence and results',...(runs.length?runs:[p('No runs yet. Start with the synthetic example.')]))));
  }catch{if(g===revision)root.replaceChildren(panel('Intelligence workspace unavailable',p('Check current account and deployment configuration.'),button('Retry',async()=>{}),h('a',{href:'../portfolio/'},'Portfolio')))}
 }
 try{auth.consumeUrlSession()}catch{}await render();
}
if(typeof document!=='undefined')boot().catch(()=>{const el=document.querySelector('[data-ai-intelligence]');if(el)el.textContent='Intelligence workspace unavailable.'});
