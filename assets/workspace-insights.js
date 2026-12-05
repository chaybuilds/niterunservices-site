// Read-only workspace intelligence. No external calls or payment actions.
// Existing server authorization and evidence rules remain authoritative.
const list=x=>Array.isArray(x)?x:[];
const scope=(rows,id)=>list(rows).filter(row=>row&&row.workspace_id===id);
const active=s=>['queued','running','requested','producing'].includes(s);
const limit={runs:40,opportunities:300,approvals:150,orders:200,ledger:500,proposals:100};
const keys=['revenue','refund','expense','wholesale_cost','commission_income'];
function emptyTotals(){return Object.fromEntries(keys.map(k=>[k,0]));}
function finish(t){return {...t,gross:t.revenue+t.commission_income-t.refund-t.wholesale_cost,net:t.revenue+t.commission_income-t.refund-t.wholesale_cost-t.expense};}
export function summarizeLedger(rows,workspaceId){
 const ledger=scope(rows,workspaceId);
 const reported=emptyTotals(),verified=emptyTotals();
 let excluded=0;
 for(const row of ledger){
  if(!keys.includes(row.kind)||!Number.isSafeInteger(row.amount_cents)||row.amount_cents<0){excluded++;continue;}
  if(row.verification==='verified')verified[row.kind]+=row.amount_cents;
  else if(row.verification==='reported')reported[row.kind]+=row.amount_cents;
  else excluded++;
 }
 const all=emptyTotals();
 for(const key of keys)all[key]=verified[key]+reported[key];
 return {reported:finish(reported),verified:finish(verified),combined:finish(all),count:ledger.length,excluded,mayBeTruncated:ledger.length>=limit.ledger};
}
export function workspaceInsights(s){
 const id=s.ws?.id;
 if(!id)return {actions:[],counts:{},samples:[],finance:summarizeLedger([],null)};
 const profile=s.profile?.workspace_id===id?s.profile:null;
 const inst=scope(s.inst,id),obj=scope(s.obj,id),runs=scope(s.runs,id),opps=scope(s.opps,id),aps=scope(s.aps,id),orders=scope(s.orders,id),offerings=scope(s.offerings,id),props=scope(s.props,id),fin=scope(s.fin,id);
 const canManage=['owner','admin'].includes(s.ws.role);
 const globallyEnabled=s.ctl?.global_execution_enabled===true;
 const executionAllowed=canManage&&globallyEnabled&&s.ws.paused!==true;
 const actions=[];
 const add=(key,title,detail,href,label,priority)=>actions.push({key,title,detail,href,label,priority});
 const selected=offerings.filter(o=>o.active);
 const ready=selected.filter(o=>o.source==='wholesale'?list(s.catalog).some(c=>c.id===o.item_id&&c.open===true):o.source==='distribution'&&list(s.dist).some(c=>c.id===o.item_id&&c.status==='authorized'));
 const objectives=obj.filter(o=>o.status==='active');
 const runnable=objectives.filter(o=>inst.some(i=>i.id===o.instance_id&&i.status==='active')&&!runs.some(r=>r.objective_id===o.id&&active(r.state)));
 const pending=aps.filter(a=>a.status==='pending');
 const openProposals=props.filter(p=>p.status==='proposed');
 const failedRuns=runs.filter(r=>r.state==='failed'&&r.attempts<r.max_attempts);
 const failedOrders=orders.filter(o=>['failed','requested'].includes(o.status)&&o.attempts<o.max_attempts);
 const delivered=orders.filter(o=>o.status==='delivered'&&o.deliverable_id);
 const pendingRecord=delivered.filter(o=>o.retail_cents>0&&!fin.some(f=>f.order_id===o.id&&f.kind==='revenue'&&f.amount_cents>0));
 const qualified=opps.filter(o=>['qualified','approved_for_outreach'].includes(o.status));
 const working=runs.filter(r=>active(r.state)).length+orders.filter(o=>active(o.status)).length;
 if(!canManage)add('read_only','Review your business','Your role can view the workspace. A manager must authorize changes.','#settings','View role',0);
 if(!globallyEnabled||s.ws.paused)add('paused','Execution is paused',!globallyEnabled?'The platform execution control is off or unavailable.':'This business is paused. Review your settings before starting work.','#settings','View settings',1);
 if(!profile||!objectives.length)add('identity','Set up your business','Confirm your business identity and at least one active objective.','#identity','Review identity',5);
 if(!ready.length)add('offerings','Choose a deliverable offering',selected.length?'Your selected offerings are not currently open for fulfillment or authorized distribution.':'Select an offering that can currently be fulfilled or distributed.','#offerings','View catalog',10);
 if(pending.length)add('approvals','Review outreach drafts',pending.length+' drafts are awaiting a decision. Approval does not send a message.','#pipeline','Review drafts',15);
 if(executionAllowed&&failedOrders.length)add('orders','Review unfinished production',failedOrders.length+' requested or retryable failed orders need attention.','#orders','View orders',20);
 if(executionAllowed&&failedRuns.length)add('retry','Review research attempts',failedRuns.length+' failed research runs have attempts remaining. Inspect evidence before retrying.','#workforce','View runs',25);
 if(working)add('working','Monitor work in progress',working+' research or production jobs are queued or running in these records.','#workforce','View workforce',30);
 if(pendingRecord.length)add('payment','Review delivered orders',pendingRecord.length+' delivered orders have no positive payment record in the loaded ledger. Confirm actual payment before recording it.','#orders','View delivered orders',35);
 if(executionAllowed&&runnable.length&&!opps.length&&!failedRuns.length&&!working)add('research','Discover potential customers','Run research for an active objective. Discovered businesses are not confirmed buyer demand.','#workforce','View objectives',40);
 if(opps.some(o=>o.status==='new'))add('qualify','Review discovered businesses','Review public evidence and qualify actual commercial fit.','#opportunities','View opportunities',45);
 if(openProposals.length)add('proposals','Review business recommendations',openProposals.length+' proposals are open; these are not validated outcomes.','#intelligence','Review proposals',50);
 if(!actions.length)add('review','Review business performance','Check your records, customer outcomes and next objectives.','#performance','View performance',60);
 const samples=Object.entries({runs,opportunities:opps,approvals:aps,orders,ledger:fin,proposals:props}).filter(([k,v])=>v.length>=limit[k]).map(([k])=>k);
 return {actions:actions.sort((a,b)=>a.priority-b.priority),counts:{selectedOffers:selected.length,readyOffers:ready.length,activeObjectives:objectives.length,qualifiedProspects:qualified.length,pendingApprovals:pending.length,deliveredOrders:delivered.length,working},samples,finance:summarizeLedger(fin,id)};
}
// A stale response must never overwrite a newer workspace snapshot.
export function latestRequest(){let generation=0;return {begin:()=>++generation,isCurrent:ticket=>ticket===generation};}
