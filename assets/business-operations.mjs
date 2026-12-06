// Independent business operations dashboard: manager-scoped, no client secrets, no automatic delivery.
export const KINDS=Object.freeze({
 data_cleanup:{label:'Data cleanup',example:{items:[' Office supplies ','office supplies','Meeting notes','  ']},hint:'One to 100 non-sensitive labels. Normalizes spacing, removes blanks and case-insensitive duplicates.'},
 workload_report:{label:'Workload report',example:{items:[{label:'Scheduling',open:4,completed:10,blocked:1},{label:'Administration',open:2,completed:8,blocked:0}]},hint:'One to 50 categories with non-negative open, completed and blocked counts.'},
 request_triage:{label:'Request triage',example:{topic:'scheduling',urgency:'normal',description:'Client requests a change to an appointment.'},hint:'Topic: scheduling, status, administrative, complaint, billing, security, other. Urgency: normal or urgent.'},
 response_draft:{label:'AI response drafting (qualification pending)',example:{brief:'Draft a neutral acknowledgement without claiming a booking or payment.'},hint:'Non-sensitive brief only. Queues a human escalation until a production model is qualified.'}
});
const cents=v=>{const x=String(v).trim();if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(x))throw Error('Enter a valid non-negative USD amount.');const n=Math.round(Number(x)*100);if(n>10000000)throw Error('Amount exceeds pilot limit.');return n};
export function planEconomics(contracts){
 return (Array.isArray(contracts)?contracts:[]).filter(c=>c.state==='active'&&Date.parse(c.authorized_until)>Date.now()).reduce((r,c)=>({active:r.active+1,plannedFees:r.plannedFees+Number(c.monthly_fee_cents||0),plannedCost:r.plannedCost+Number(c.planned_monthly_cost_cents||0)}),{active:0,plannedFees:0,plannedCost:0});
}
export async function businessOperationsView({workspace,role,db,h,rerender,guard}){
 if(!workspace||!['owner','admin'].includes(role))return [h('h1',{},'Business operations'),h('p',{class:'muted'},'Only owners and workspace administrators can access scoped client work.')];
 const ws=workspace.id,filter='workspace_id=eq.'+encodeURIComponent(ws);
 const [contracts,tasks,receipts]=await Promise.all([
  db.select('nrs_bo_contracts',filter+'&select=*&order=created_at.desc&limit=100'),
  db.select('nrs_bo_tasks',filter+'&select=*&order=created_at.desc&limit=100'),
  db.select('nrs_bo_receipts',filter+'&select=*&order=observed_at.desc&limit=100')
 ]);
 const p=(t,c='muted')=>h('p',{class:c},t);
 const panel=(title,...kids)=>h('section',{class:'panel'},h('h2',{},title),...kids);
 const field=(label,el,hint)=>h('label',{class:'field'},h('span',{},label),el,hint?h('small',{class:'muted'},hint):null);
 const input=(a,v='')=>{const x=h('input',a);x.value=v;return x};
 const opts=(values)=>h('select',{},...values.map(([v,t])=>h('option',{value:v},t)));
 const money=n=>'$'+(Number(n||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const format=t=>t?new Date(t).toLocaleString():'—';
 const status=t=>h('span',{class:'st '+(['active','accepted'].includes(t)?'st-live':t==='escalated'?'st-bad':'st-dev')},t);
 const call=(a,payload)=>db.rpc('nrs_bo_command',{p_workspace:ws,p_action:a,p_payload:payload});
 const button=(t,key,fn)=>h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>guard('bo:'+ws+':'+key,async()=>{await fn();await rerender()})},t);
 const econ=planEconomics(contracts);
 const metric=(n,label)=>h('div',{class:'kpi'},h('strong',{},String(n)),h('span',{},label));
 const name=input({required:true,maxlength:100,placeholder:'Client or pilot label'});
 const fee=input({type:'number',min:0,max:100000,step:'0.01'},'1500'),cost=input({type:'number',min:0,max:100000,step:'0.01'},'900');
 const cap=input({type:'number',min:1,max:20,step:1},'5');
 const checks=Object.keys(KINDS).map((k,i)=>[k,h('input',{type:'checkbox',checked:i<3})]);
 const create=h('form',{onsubmit:e=>{e.preventDefault();guard('bo:'+ws+':create',async()=>{
  const scope=checks.filter(([,x])=>x.checked).map(([k])=>k);
  if(name.value.trim().length<2||!scope.length||!Number.isInteger(Number(cap.value))||Number(cap.value)<1||Number(cap.value)>20)throw Error('Enter a client label, scope and daily task cap.');
  await call('create_contract',{client_label:name.value.trim(),monthly_fee_cents:cents(fee.value),planned_monthly_cost_cents:cents(cost.value),daily_task_cap:Number(cap.value),scope});await rerender();
 })}},h('div',{class:'grid2'},field('Client label (not a personal name)',name),field('Daily task cap',cap)),
 h('div',{class:'grid2'},field('Proposed monthly client fee (USD)',fee),field('Estimated monthly direct cost (USD)',cost)),
 h('div',{class:'stack'},...checks.map(([k,x])=>h('label',{class:'consent'},x,h('span',{},KINDS[k].label)))),
 p('Draft only. No billing, binding offer, new customer access or inferred permission.'),
 h('button',{type:'submit',class:'btn btn-primary btn-sm'},'Create draft contract'));
 const contractRows=contracts.map(c=>{
  const valid=c.state==='active'&&Date.parse(c.authorized_until)>Date.now();
  const ref=input({maxlength:240,placeholder:'Reference to approved written client scope','aria-label':'Authorization evidence for '+c.client_label});
  const days=input({type:'number',min:1,max:30,step:1,'aria-label':'Authorization days'},'14');
  const ok=h('input',{type:'checkbox'});
  return h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},c.client_label),status(valid?'active':c.state==='active'?'expired':c.state)),
   p(c.scope.map(k=>KINDS[k]?.label||k).join(' · ')),p('Planned fee '+money(c.monthly_fee_cents)+' / month · planned cost '+money(c.planned_monthly_cost_cents)+' · '+c.daily_task_cap+' tasks / 24 hours'),
   p('Authority expires: '+format(c.authorized_until),'small muted'),
   c.state!=='ended'?h('details',{},h('summary',{},valid?'Renew or stop authority':'Record written authority'),
    field('Client authorization reference',ref,'Record a reference, not credentials or sensitive agreement contents.'),field('Days (maximum 30)',days),
    h('label',{class:'consent'},ok,h('span',{},'I have documented the client’s permission for these internal tasks. No confidential data or external actions are authorized.')),
    h('div',{class:'row'},button('Authorize internal pilot','auth'+c.id,async()=>{
     if(!ok.checked||ref.value.trim().length<8)throw Error('Explicit documented authorization is required.');
     await call('authorize_contract',{contract_id:c.id,authorization_ref:ref.value.trim(),days:Number(days.value),consent:true});
    }),valid?button('Pause','pause'+c.id,()=>call('pause_contract',{contract_id:c.id})):null,
    button('End contract','end'+c.id,async()=>{if(!confirm('End this internal pilot?'))return;await call('end_contract',{contract_id:c.id})}))):null);
 });
 const active=contracts.filter(c=>c.state==='active'&&Date.parse(c.authorized_until)>Date.now());
 const contract=opts(active.map(c=>[c.id,c.client_label]));
 const kind=opts([]);const title=input({required:true,minlength:3,maxlength:120,placeholder:'Work item title'});
 const payload=h('textarea',{rows:8,maxlength:16000,required:true,'aria-label':'Structured task input'});
 const hint=p('');
 const update=()=>{const c=active.find(c=>c.id===contract.value);kind.replaceChildren(...(c?.scope||[]).map(k=>h('option',{value:k},KINDS[k]?.label||k)));updateKind()};
 const updateKind=()=>{const k=KINDS[kind.value];payload.value=k?JSON.stringify(k.example,null,2):'';hint.textContent=k?.hint||''};
 contract.addEventListener('change',update);kind.addEventListener('change',updateKind);update();
 let requestKey=null,fingerprint=null;
 const taskForm=active.length?h('form',{onsubmit:e=>{e.preventDefault();guard('bo:'+ws+':submit',async()=>{
  let data;try{data=JSON.parse(payload.value)}catch{throw Error('Task input must be valid JSON.')}
  const body={contract_id:contract.value,kind:kind.value,title:title.value.trim(),input:data};
  const f=JSON.stringify(body);if(f!==fingerprint||!requestKey){requestKey=crypto.randomUUID();fingerprint=f}
  await call('submit_task',{...body,request_key:requestKey});await rerender();
 })}},h('div',{class:'grid2'},field('Active contract',contract),field('Task type',kind)),field('Task title',title),field('Task input (JSON)',payload),hint,
 p('Use non-sensitive examples or explicitly permitted low-risk input only. Never include passwords, customer personal data, payment data, health records or proprietary documents.'),
 h('button',{class:'btn btn-primary btn-sm',type:'submit'},'Queue internal work')):p('Authorize a scoped pilot contract first.');
 const rows=tasks.map(t=>{
  const note=input({maxlength:500,placeholder:'Review evidence or reason (5+ characters)','aria-label':'Review note for '+t.title});
  const action=(a)=>async()=>{if(note.value.trim().length<5)throw Error('Enter a review reason.');await call(a,{task_id:t.id,note:note.value.trim()})};
  return h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},t.title),status(t.state)),
   p((KINDS[t.kind]?.label||t.kind)+' · '+(contracts.find(c=>c.id===t.contract_id)?.client_label||'Client')+' · '+format(t.created_at),'small muted'),
   t.evidence_mode?p('Evidence: '+t.evidence_mode):null,
   t.result?h('details',{},h('summary',{},'Inspect prepared work'),h('pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere'},JSON.stringify(t.result,null,2))):null,
   t.review_note?p('Review: '+t.review_note):null,
   ['queued','review','escalated'].includes(t.state)?h('div',{class:'stack'},field('Reason',note),h('div',{class:'row'},
    t.state==='review'?button('Accept internal result','accept'+t.id,action('accept_task')):null,
    ['review','escalated'].includes(t.state)?button('Reject / return','reject'+t.id,action('reject_task')):null,
    t.state==='queued'?button('Cancel task','cancel'+t.id,action('cancel_task')):null)):null);
 });
 let extra=[];try{const [{intelligencePanels},{acquisitionPanel}]=await Promise.all([import('./bo-intelligence.mjs'),import('./bo-acquisition.mjs')]);const shared={workspace,db,h,rerender,guard,contracts,tasks};const [intel,acq]=await Promise.all([intelligencePanels(shared),acquisitionPanel(shared)]);extra=[...intel,acq]}catch{extra=[panel('Intelligence extensions',p('The new intelligence modules are unavailable for this session. Existing internal operations remain available.'))]}
 try{const {networkPanel}=await import('./bo-network.mjs');extra.push(await networkPanel({workspace,db,h,rerender,guard}))}catch{extra.push(panel('Shared capability and distribution network',p('The network extension is unavailable. Existing operations remain available.')))}
 return [
 h('div',{class:'page-head'},h('div',{},h('h1',{},'Managed business operations'),p('AI-first back-office enterprise · Internal pilot'))),
 h('div',{class:'kpis'},metric(econ.active,'Active authorization records'),metric(money(econ.plannedFees),'Planned monthly fees (not revenue)'),metric(money(econ.plannedFees-econ.plannedCost),'Planned direct contribution'),metric(tasks.filter(t=>t.state==='queued').length,'Queued work (recent)'),metric(tasks.filter(t=>['review','escalated'].includes(t.state)).length,'Needs review (recent)')),
 panel('Scope and safety',p('The scheduler prepares structured low-risk work and records evidence. AI text drafting is blocked until a model and customer inference are qualified. No automatic emails, client logins, money movement, billing or delivery.')),
 panel('Client contracts',p('Plans are operator-entered assumptions, not paid contracts. Latest 100 records.'),create,...contractRows),
 panel('Incoming work',taskForm),
 panel('Quality and work queue',p('Latest 100 tasks. Accepting means internal QA acceptance, not customer delivery, payment or approval.'),...(rows.length?rows:[p('No work queued yet.')])),
 ...extra,
 panel('Activity receipts',p('Append-only internal evidence. Zero model calls and external actions in the v1 database runtime.'),...(receipts.length?receipts.map(r=>h('div',{class:'row'},h('span',{},r.action),p(format(r.observed_at),'small muted'))):[p('No receipts yet.')]))
 ];
}
