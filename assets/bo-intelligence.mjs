// Operator controls for funded work, recipient grants, explicit release and measured service quality.
import {KINDS} from './business-operations.mjs';
const cents=v=>{const s=String(v).trim();if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(s))throw Error('Enter a non-negative dollar amount.');return Math.round(Number(s)*100)};
const utcDate=(ms=Date.now())=>new Date(ms).toISOString().slice(0,10);
export function periodEconomics(period,jobs){
 const paid=period.verified_live===true&&period.funding_state==='funded'&&!period.frozen?Number(period.net_cents||0):0;
 const cap=Math.min(Number(period.model_cap_cents||0),Math.max(0,paid-Number(period.other_reserve_cents||0)));
 const scoped=jobs.filter(j=>j.period_id===period.id);
 const spent=scoped.reduce((n,j)=>n+Number(j.charged_cents||0),0);
 const held=scoped.filter(j=>['dispatched','uncertain'].includes(j.state)).reduce((n,j)=>n+Math.max(0,Number(j.reserved_cents||0)-Number(j.charged_cents||0)),0);
 return {paid,cap,spent,held,available:Math.max(0,cap-spent-held)};
}
export function serviceEvidence(tasks,jobs,deliveries,feedback){
 const delivered=deliveries.length,reviewed=feedback.length;
 return {submitted:tasks.length,prepared:tasks.filter(t=>['review','accepted'].includes(t.state)).length,frontierReviewed:jobs.filter(j=>['review','accepted','rejected'].includes(j.state)).length,delivered,reviewed,accepted:feedback.filter(f=>f.outcome==='accepted').length,rework:feedback.filter(f=>f.outcome==='rework_requested').length,meanRating:reviewed?feedback.reduce((n,f)=>n+Number(f.rating),0)/reviewed:null};
}
export async function intelligencePanels({workspace,db,h,rerender,guard,contracts,tasks}){
 const ws=workspace.id,filter='workspace_id=eq.'+encodeURIComponent(ws);
 const [periods,jobs,grants,deliveries,feedback,budget]=await Promise.all([
  db.select('nrs_bo_periods',filter+'&select=*&order=created_at.desc&limit=100'),
  db.select('nrs_bo_frontier_jobs',filter+'&select=id,workspace_id,period_id,task_id,state,reserved_cents,charged_cents,model_id,provider_generation_id,result,created_at,review_note&order=created_at.desc&limit=100'),
  db.select('nrs_bo_client_grants',filter+'&select=*&order=created_at.desc&limit=100'),
  db.select('nrs_bo_deliveries',filter+'&select=*&order=released_at.desc&limit=100'),
  db.select('nrs_bo_feedback',filter+'&select=*&order=created_at.desc&limit=100'),db.rpc('nrs_bo_budget_summary',{p_workspace:ws})
 ]);
 const p=(t,c='muted')=>h('p',{class:c},t),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x);
 const field=(label,el)=>h('label',{class:'field'},h('span',{},label),el);
 const input=(a,v='')=>{const el=h('input',a);el.value=v;return el};
 const sel=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 const money=n=>'$'+(Number(n||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const status=s=>h('span',{class:'st '+(['funded','accepted'].includes(s)?'st-live':['blocked','uncertain','frozen'].includes(s)?'st-bad':'st-dev')},s);
 const button=(label,key,action)=>h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:()=>guard('intel:'+ws+':'+key,async()=>{await action();await rerender()})},label);
 const cmd=(a,p)=>db.rpc('nrs_bo_intel_command',{p_workspace:ws,p_action:a,p_payload:p});
 const manage=(a,p)=>db.rpc('nrs_bo_portal_manage',{p_workspace:ws,p_action:a,p_payload:p});
 const active=contracts.filter(c=>c.state==='active'&&Date.parse(c.authorized_until)>Date.now());
 const con=sel(active.map(c=>[c.id,c.client_label]));
 const start=input({type:'date',required:true},utcDate()),end=input({type:'date',required:true},utcDate(Date.now()+7*864e5)),reserve=input({type:'number',min:0,step:'0.01'},'900'),cap=input({type:'number',min:0.01,step:'0.01'},'150');
 const ref=input({maxlength:240,placeholder:'Written hosted processing consent reference'}),ok=h('input',{type:'checkbox'});
 const periodForm=active.length?h('div',{class:'stack'},field('Active contract',con),h('div',{class:'grid2'},field('Start date (UTC)',start),field('End date (exclusive UTC)',end)),h('div',{class:'grid2'},field('Other fulfillment/refund reserve (USD)',reserve),field('Model cap (USD)',cap)),field('Consent evidence reference',ref),h('label',{class:'consent'},ok,h('span',{},'Client expressly agreed to hosted AI processing of permitted non-sensitive work for this period.')),
  button('Create unfunded period','period',()=>cmd('create_period',{contract_id:con.value,starts_on:start.value,ends_on:end.value,other_reserve_cents:cents(reserve.value),model_cap_cents:cents(cap.value),consent_ref:ref.value.trim(),consent:ok.checked}))):p('Authorize a client contract first.');
 const periodRows=periods.map(b=>{
  const snapshot=budget.periods?.find(x=>x.period_id===b.id),c=contracts.find(c=>c.id===b.contract_id);const paid=b.verified_live===true&&b.funding_state==='funded'&&!b.frozen?Number(b.net_cents):0;const e=snapshot?{paid,cap:Number(snapshot.cap_cents),spent:Number(snapshot.charged_cents),held:Number(snapshot.held_cents),available:Math.max(0,Number(snapshot.cap_cents)-Number(snapshot.charged_cents)-Number(snapshot.held_cents))}:{paid,cap:0,spent:0,held:0,available:0};
  const candidates=tasks.filter(t=>t.contract_id===b.contract_id&&t.kind==='response_draft'&&t.state==='escalated'&&t.evidence_mode==='model_not_qualified'&&!jobs.some(j=>j.task_id===t.id));
  const task=sel(candidates.map(t=>[t.id,t.title]));
  return h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},c?.client_label||'Client period'),status(b.frozen?'frozen':b.funding_state)),p(b.starts_on+' to '+b.ends_on+' · agreed '+money(b.agreed_cents)),p('Processor-observed live net (usable only if unfrozen): '+money(e.paid)+' · planned non-model reserve '+money(b.other_reserve_cents)),p('Model cap '+money(e.cap)+' · charged '+money(e.spent)+' · unresolved reservations '+money(e.held)+' · arithmetic headroom '+money(e.available)),p(b.funding_reason||'No processor observation'),p('Headroom uses server-side totals. It is not authorization: a fresh processor check, qualified model and deployment gates are still required.','small muted'),
    candidates.length&&!b.frozen?h('div',{class:'row'},field('Escalated draft task',task),button('Queue funded draft','queue'+b.id,()=>cmd('queue_frontier',{period_id:b.id,task_id:task.value}))):null);
 });
 const jobRows=jobs.map(j=>{
  const t=tasks.find(t=>t.id===j.task_id),note=input({maxlength:500,placeholder:'QA evidence or reason','aria-label':'Frontier review note'});
  const doReview=a=>()=>cmd(a,{job_id:j.id,note:note.value.trim()});
  return h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},t?.title||'Frontier draft'),status(j.state)),p('Reservation '+money(j.reserved_cents)+' · reconciled cost '+money(j.charged_cents)+' · '+(j.model_id||'No model dispatched')),j.result?h('pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere'},JSON.stringify(j.result,null,2)):null,j.review_note?p('Review: '+j.review_note):null,
   ['review','queued'].includes(j.state)?h('div',{class:'stack'},field('Review reason',note),h('div',{class:'row'},j.state==='review'?button('Accept draft QA','accept'+j.id,doReview('accept_frontier')):null,j.state==='review'?button('Reject draft','reject'+j.id,doReview('reject_frontier')):null,j.state==='queued'?button('Cancel queued draft','cancel'+j.id,doReview('cancel_frontier')):null)):null);
 });
 const gc=sel(active.map(c=>[c.id,c.client_label])),uid=input({maxlength:36,placeholder:'Confirmed customer account UUID'}),days=input({type:'number',min:1,max:30,step:1},'7'),gref=input({maxlength:240,placeholder:'Verified customer access authorization reference'}),gok=h('input',{type:'checkbox'});
 const grantForm=active.length?h('div',{class:'stack'},field('Client contract',gc),field('Customer account identifier',uid),field('Grant days (max 30)',days),field('Written authorization reference',gref),h('label',{class:'consent'},gok,h('span',{},'I verified this account belongs to the intended customer and have explicit written authorization.')),
   button('Grant scoped portal access','grant',()=>manage('grant_client',{contract_id:gc.value,user_id:uid.value.trim(),days:Number(days.value),consent_ref:gref.value.trim(),consent:gok.checked}))):p('No active contracts.');
 const grantRows=grants.map(g=>h('article',{class:'obj'},p((contracts.find(c=>c.id===g.contract_id)?.client_label||'Client')+' · '+g.user_id),p(g.revoked_at?'Revoked':'Expires '+new Date(g.access_until).toLocaleString()),!g.revoked_at?button('Revoke access','revoke'+g.contract_id+g.user_id,()=>manage('revoke_client',{contract_id:g.contract_id,user_id:g.user_id})):null));
 const releaseRows=tasks.filter(t=>t.state==='accepted'||jobs.some(j=>j.task_id===t.id&&j.state==='accepted')).map(t=>{
  const recipients=grants.filter(g=>g.contract_id===t.contract_id&&!g.revoked_at&&Date.parse(g.access_until)>Date.now()&&!deliveries.some(d=>d.task_id===t.id&&d.recipient_user_id===g.user_id));
  if(!recipients.length)return null;
  const recipient=sel(recipients.map(g=>[g.user_id,g.user_id])),note=input({maxlength:500,placeholder:'Delivery QA evidence'}),confirm=h('input',{type:'checkbox'}),frontier=jobs.find(j=>j.task_id===t.id&&j.state==='accepted');
  return h('article',{class:'obj'},h('h3',{},t.title),field('Authorized recipient',recipient),field('Reviewed release evidence',note),h('label',{class:'consent'},confirm,h('span',{},'I inspected the result and confirmed it is appropriate for this recipient.')),
    button('Release reviewed work','release'+t.id,()=>manage('release_result',{task_id:t.id,user_id:recipient.value,note:note.value.trim(),consent:confirm.checked,...(frontier?{frontier_job_id:frontier.id}:{})})));
 }).filter(Boolean);
 const ev=serviceEvidence(tasks,jobs,deliveries,feedback);
 return [
 panel('Customer-funded frontier intelligence',p('Only live available Stripe evidence can fund a model reservation. Sandbox is never live cash. Database policy: '+(budget.database_policy_ready?'qualified workspace policy recorded; runtime gates still apply':'disabled')+'. These controls do not create a charge or invoke a model.'),periodForm,...periodRows),
 panel('Frontier work queue',p('A model draft is not a sent response. Cost is charged to the period only from provider evidence; ambiguous dispatches stay reserved.'),...(jobRows.length?jobRows:[p('No frontier jobs.') ])),
 panel('Customer portal access',h('a',{href:'../client/operations/',target:'_blank',rel:'noopener noreferrer'},'Open customer portal'),p('Explicit account grants only; no customer login to your operator workspace.'),grantForm,...grantRows),
 panel('Reviewed customer delivery',p('Internal acceptance alone is not delivery.'),...(releaseRows.length?releaseRows:[p('No reviewed work with an available authorized recipient.')]),...deliveries.map(d=>h('article',{class:'obj'},p((tasks.find(t=>t.id===d.task_id)?.title||'Work item')+' · released '+new Date(d.released_at).toLocaleString()),p(feedback.find(f=>f.delivery_id===d.id)?'Customer: '+feedback.find(f=>f.delivery_id===d.id).outcome+' · '+feedback.find(f=>f.delivery_id===d.id).rating+'/5':'Awaiting customer feedback')))),
 panel('Outcome intelligence',p('Recent records only; do not interpret these counts as all-time financial statements.'),h('div',{class:'grid2'},...Object.entries(ev).map(([k,v])=>h('div',{class:'obj'},h('strong',{},v==null?'—':typeof v==='number'?String(Math.round(v*100)/100):String(v)),p(k)))))
 ];
}
