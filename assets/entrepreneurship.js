// Entrepreneurship primitives for the existing NRS workspace. No network or model calls.
const arr=x=>Array.isArray(x)?x:[];
const scoped=(rows,id)=>id?arr(rows).filter(r=>r?.workspace_id===id):[];
const cents=(x,name,max=100000000)=>{if(!Number.isSafeInteger(x)||x<0||x>max)throw new Error('Invalid '+name);return x;};
export function parseMoney(value){
 const s=String(value).trim();
 if(!/^\d{1,7}(\.\d{1,2})?$/.test(s))throw new Error('Enter a nonnegative dollar amount with up to two decimals.');
 const [d,p='']=s.split('.');
 return cents(Number(d)*100+Number((p+'00').slice(0,2)),'amount');
}
export function planOffer(catalog,selection,prices,assumptions={}){
 if(!Array.isArray(selection)||!selection.length||selection.length>20)throw new Error('Select one to twenty distinct catalog items.');
 if(new Set(selection).size!==selection.length)throw new Error('Duplicate catalog item.');
 const feeBps=cents(assumptions.feeBps??290,'processing basis points',10000);
 const feeFixed=cents(assumptions.feeFixed??30,'processing fee',10000);
 const otherOneTime=cents(assumptions.otherOneTime??0,'one-time costs');
 const otherMonthly=cents(assumptions.otherMonthly??0,'monthly costs');
 const rows=selection.map(id=>{
  const c=arr(catalog).find(x=>x.id===id);
  if(!c||!['one_time','monthly'].includes(c.billing))throw new Error('Catalog item unavailable: '+id);
  return {id:c.id,name:c.name,description:c.description,billing:c.billing,open:c.open===true,wholesale:cents(c.wholesale_cents,'wholesale price'),suggested:cents(c.retail_cents,'suggested price')};
 });
 const economics=(billing,other)=>{
  const items=rows.filter(r=>r.billing===billing);
  const retail=cents(prices?.[billing]??0,billing+' retail price');
  if(!items.length){
   if(retail||other)throw new Error('Remove price and costs for a billing period with no items.');
   return {items:0,retail:0,wholesale:0,processing:0,other:0,spread:0,contribution:0,marginBps:null};
  }
  const wholesale=items.reduce((s,r)=>s+r.wholesale,0);
  const processing=retail>0?Math.round(retail*feeBps/10000)+feeFixed:0;
  const contribution=retail-wholesale-processing-other;
  return {items:items.length,retail,wholesale,processing,other,spread:retail-wholesale,contribution,marginBps:retail?Math.round(contribution*10000/retail):null};
 };
 const oneTime=economics('one_time',otherOneTime),monthly=economics('monthly',otherMonthly);
 const unavailable=rows.filter(r=>!r.open).map(r=>r.id);
 return {rows,oneTime,monthly,unavailable,allItemsOpen:unavailable.length===0,positiveContribution:[oneTime,monthly].every(p=>!p.items||p.contribution>0),feeBps,feeFixed,status:'planning_only',canPlaceBundleOrder:false};
}
const usd=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
export function offerDraftText({brand,title,plan}){
 if(!plan||plan.status!=='planning_only')throw new Error('Missing offer plan.');
 const clean=(s,max)=>String(s??'').replace(/[\r\n\u0000-\u001f]+/g,' ').trim().slice(0,max);
 const name=clean(title,100);if(!name)throw new Error('Enter a package name.');
 const lines=['INTERNAL OFFER DRAFT — NOT A QUOTE OR ORDER',clean(brand,80),name,''];
 for(const [label,p,billing] of [['One-time',plan.oneTime,'one_time'],['Monthly',plan.monthly,'monthly']]){
  if(!p.items)continue;
  lines.push(label+' proposed customer price: '+usd(p.retail),label+' proposed wholesale cost: '+usd(p.wholesale),label+' modeled processing and other costs: '+usd(p.processing+p.other),label+' modeled contribution: '+usd(p.contribution));
  for(const r of plan.rows.filter(x=>x.billing===billing))lines.push('- '+clean(r.name,100)+(r.open?' (pilot item)':' (not open for fulfillment)'));
  lines.push('');
 }
 lines.push('Planning only. Availability, final scope, acceptance, prices, payment and delivery require confirmation. No bundled order, invoice, payment or customer commitment has been created.');
 return lines.join('\n');
}
export const ACQUISITION_STAGES=['discovered','qualified','review_draft','outreach_approved','production','delivered','payment_reported','payment_verified','rejected'];
const rank=Object.fromEntries(ACQUISITION_STAGES.map((s,i)=>[s,i]));
export function acquisitionBoard(state){
 const id=state?.ws?.id;
 const opportunities=scoped(state?.opps,id),approvals=scoped(state?.aps,id),orders=scoped(state?.orders,id),ledger=scoped(state?.fin,id);
 const orderMap=new Map(orders.map(o=>[o.id,o]));
 const byOrder=new Map();
 for(const e of ledger){
  if(!orderMap.has(e.order_id)||!['revenue','refund'].includes(e.kind)||!['reported','verified'].includes(e.verification)||!Number.isSafeInteger(e.amount_cents)||e.amount_cents<0)continue;
  const totals=byOrder.get(e.order_id)||{reportedNet:0,verifiedNet:0,verifiedRefunds:0,reportedRefunds:0};
  totals[e.verification+'Net']+=(e.kind==='revenue'?1:-1)*e.amount_cents;
  if(e.kind==='refund')totals[e.verification+'Refunds']+=e.amount_cents;
  byOrder.set(e.order_id,totals);
 }
 const rows=opportunities.map(o=>{
  const a=approvals.filter(x=>x.opportunity_id===o.id);
  const linked=orders.filter(x=>x.opportunity_id===o.id);
  const delivered=linked.filter(x=>x.status==='delivered'&&x.deliverable_id);
  const verifiedNet=linked.reduce((s,x)=>s+(byOrder.get(x.id)?.verifiedNet||0),0);
  const reportedNet=linked.reduce((s,x)=>s+(byOrder.get(x.id)?.reportedNet||0),0);
  // A self-reported refund is a reason to reconcile, not silently retain verified-payment status.
  const unresolvedRefund=linked.some(x=>(byOrder.get(x.id)?.reportedRefunds||0)>0);
  const verifiedPaid=verifiedNet>0&&!unresolvedRefund;
  const pending=a.some(x=>x.status==='pending'),approved=a.some(x=>x.status==='approved');
  let stage='discovered',next='Review source and qualify commercial fit.';
  if(o.status==='qualified'||o.status==='approved_for_outreach'){stage='qualified';next='Inspect the evidence and consider a tailored offer.';}
  if(approved){stage='outreach_approved';next='Review and send manually if appropriate; approval is not sending.';}
  if(pending){stage='review_draft';next='Review draft before any outreach.';}
  if(linked.some(x=>['requested','producing','failed'].includes(x.status))){stage='production';next='Inspect order status and fulfillment evidence.';}
  if(delivered.length){stage='delivered';next='Review deliverable and confirm whether the buyer actually paid.';}
  if(reportedNet>0||verifiedNet>0){stage='payment_reported';next='Reconcile reported or disputed payment with independent evidence.';}
  if(verifiedPaid){stage='payment_verified';next='Review delivery, retention and actual costs.';}
  if(o.status==='rejected'){stage='rejected';next='Excluded from active outreach; historical records remain.';}
  return {id:o.id,name:o.name,score:Number.isFinite(o.score)?o.score:0,websiteVerified:o.website_verified===true&&!!o.evidence_id,website:o.website||null,status:o.status,stage,next,pending,approved,delivered:delivered.length,verifiedNet,reportedNet,unresolvedRefund,orderId:delivered[0]?.id||linked[0]?.id||null,objectiveId:o.objective_id};
 });
 const counts=Object.fromEntries(ACQUISITION_STAGES.map(k=>[k,rows.filter(x=>x.stage===k).length]));
 const priority={review_draft:0,production:1,delivered:2,payment_reported:3,qualified:4,discovered:5,outreach_approved:6,payment_verified:7,rejected:8};
 rows.sort((a,b)=>priority[a.stage]-priority[b.stage]||b.score-a.score||a.name.localeCompare(b.name));
 return {rows,counts,prospects:rows.length,distinctVerifiedPaymentProspects:rows.filter(x=>x.stage==='payment_verified').length,reportedNetCents:rows.reduce((s,x)=>s+x.reportedNet,0),verifiedNetCents:rows.reduce((s,x)=>s+x.verifiedNet,0),unlinkedOrders:orders.filter(o=>!o.opportunity_id||!opportunities.some(p=>p.id===o.opportunity_id)).length,mayBePartial:opportunities.length>=300||approvals.length>=150||orders.length>=200||ledger.length>=500||ledger.some(e=>e.order_id&&!orderMap.has(e.order_id))};
}
export function searchAcquisition(board,query='',stage='all'){
 const q=String(query).trim().toLowerCase().slice(0,200);
 if(stage!=='all'&&!ACQUISITION_STAGES.includes(stage))return [];
 return board.rows.filter(r=>(stage==='all'||r.stage===stage)&&(!q||String(r.name).toLowerCase().includes(q)||String(r.website||'').toLowerCase().includes(q)));
}
// Draft inputs are non-sensitive pricing/catalog selections; saved only for this signed-in account and business.
export function draftKey(userId,workspaceId){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(userId||'')||!/^[a-zA-Z0-9_-]{1,100}$/.test(workspaceId||''))throw new Error('Workspace and account required.');
 return 'nrs:offer-studio:v1:'+userId+':'+workspaceId;
}
export function normalizeDraft(raw,catalog){
 const valid=new Set(arr(catalog).map(c=>c.id));
 const selection=[...new Set(arr(raw?.selection).filter(id=>valid.has(id)))].slice(0,20);
 const field=(x,d)=>typeof x==='string'&&/^\d{0,7}(\.\d{0,2})?$/.test(x)?x:d;
 return {title:typeof raw?.title==='string'?raw.title.slice(0,100):'',selection,oneTime:field(raw?.oneTime,'0'),monthly:field(raw?.monthly,'0'),otherOneTime:field(raw?.otherOneTime,'0'),otherMonthly:field(raw?.otherMonthly,'0')};
}
