// Deterministic decision support, never automatic launch authority.
// Customer-reported demand, coverage and observed outcomes remain distinct.
export const SERVICE_LABELS=Object.freeze({cleaning:'Home cleaning',turnover:'Rental turnover',detailing:'Mobile detailing',lawn:'Lawn care',cleanout:'Property cleanout',facilities:'Commercial facilities',business_ops:'Managed business operations',other:'Something else'});
export const SOURCE_LABELS=Object.freeze({direct:'Direct / unknown',google_maps:'Google Maps',google_search:'Google Search',social:'Social media',referral:'Referral',partner:'Partner',other:'Other'});
const STATES=new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
const text=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const n=v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):0;
const allowed=(obj,v)=>Object.hasOwn(obj,v);
export function normalizeRequest(d,key){
 const category=text(d.category,30),city=text(d.city,80).replace(/\s+/g,' '),state=text(d.state,2).toUpperCase(),zip=text(d.zip,5);
 const need=text(d.need,1200),name=text(d.name,100),email=text(d.email,180).toLowerCase();
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key)||!allowed(SERVICE_LABELS,category)||city.length<2||!STATES.has(state)||!/^\d{5}$/.test(zip)||String(d.zip).trim()!==zip||need.length<10||name.length<2||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email)||!['asap','week','month','flexible'].includes(d.timing)||!['once','recurring','unsure'].includes(d.cadence)||d.consent!==true||d.trap)throw Error('Please check your service, location, details, email and consent.');
 return {p_key:key,p_category:category,p_city:city,p_state:state,p_zip:zip,p_request:need,p_name:name,p_email:email,p_timing:d.timing,p_cadence:d.cadence,p_source:allowed(SOURCE_LABELS,d.source)?d.source:'direct',p_consent:true,p_trap:''};
}
export function sourceFromSearch(search){
 const s=new URLSearchParams(search).get('src');
 return allowed(SOURCE_LABELS,s)?s:'direct';
}
export const CHANNEL_ACTIONS=Object.freeze([
 {id:'maps',label:'Google Business Profile',action:'Check genuine in-person service eligibility, owner authorization and service area; prepare a truthful profile only for the actual operator.',metric:'Qualified requests from Maps',route:'?src=google_maps'},
 {id:'search',label:'Organic search',action:'Publish useful service and coverage information where supported. Do not generate doorway pages or pretend to cover unavailable locations.',metric:'Qualified search requests',route:'?src=google_search'},
 {id:'social',label:'Local social visibility',action:'Share genuine provider work with permission and follow group rules; no unsolicited automation.',metric:'Qualified social requests',route:'?src=social'},
 {id:'partner',label:'Commercial partnerships',action:'Identify property managers and businesses; confirm permission and actual purchase requirements.',metric:'Qualified partner requests',route:'?src=partner'},
 {id:'referral',label:'Customer referrals',action:'Ask satisfied, consenting customers for genuine referrals after successful service. No review gating or fake reviews.',metric:'Qualified referrals',route:'?src=referral'}
]);
export function marketDecision(row){
 const requests=n(row.requests),qualified=n(row.qualified),uncovered=n(row.uncovered_qualified),stores=n(row.active_storefronts),docs=n(row.providers_with_current_docs),paid=n(row.processor_paid_records),recurring=n(row.active_recurring_plans),card=n(row.card_enabled),unassigned=n(row.unassigned_next_7d);
 // Pilot thresholds are policy assumptions, not statistically established demand or forecasts.
 const next= row.category==='business_ops'?(qualified>=5?['design','Investigate nationwide scoped operations contracts and capacity']:qualified>0?['validate','Confirm recurring workload and written client scope']:requests>0?['review','Review business operations inquiries']:['observe','Collect recurring operational demand']): !requests&&!stores?['observe','Collect real service requests'] :
  stores&&(!docs||unassigned)?['supply','Verify provider coverage and availability; resolve unassigned jobs'] :
  stores&&!card?['payments','Complete payment and refund acceptance tests before enabling cards'] :
  stores&&!paid?['proof','Complete and reconcile real paid work before replicating'] :
  qualified>=5&&uncovered>=3?['design','Investigate an additional local operating unit; validate costs, coverage and demand'] :
  !stores&&qualified>=5?['design','Investigate an operating model and recruit qualified providers'] :
  !stores&&qualified>0?['validate','Contact consenting requesters and validate repeat demand'] :
  requests>qualified&&n(row.unreviewed)>0?['review','Review outstanding inquiries and confirm genuine demand'] :
  stores&&recurring>0?['retain','Focus on retention, reliability and contribution economics'] :
  ['observe','Collect more evidence before expansion'];
 const blockers=[];
 if(!qualified)blockers.push('No qualified request records');
 if(!stores)blockers.push('No active storefront');
 if(!docs)blockers.push('No active providers with current recorded documents');
 if(!card)blockers.push('No card-enabled storefront');
 if(!paid)blockers.push('No recent processor-paid visit records');
 blockers.push('Coverage, insurance, licensing, availability, true unit economics and customer acceptance require review');
 return {phase:next[0],recommendation:next[1],blockers,launchAuthorized:false};
}
export function rankMarkets(rows){
 return (Array.isArray(rows)?rows:[]).filter(r=>r&&allowed(SERVICE_LABELS,r.category)&&typeof r.city==='string'&&STATES.has(r.state)).map(r=>({...r,...marketDecision(r)}))
  .sort((a,b)=>n(b.uncovered_qualified)-n(a.uncovered_qualified)||n(b.qualified)-n(a.qualified)||n(b.requests)-n(a.requests)||a.city.localeCompare(b.city)||a.category.localeCompare(b.category));
}

const MODELS=Object.freeze({
 cleaning:{offer:'Standard, deep, and move-out cleaning; offer recurring visits only after repeatable quality and capacity are demonstrated.',supply:'Local insured cleaners with documented scope, availability, supplies, travel costs and payment terms.',qa:'Room checklist, before/after evidence with customer consent, issue resolution and customer acceptance.'},
 turnover:{offer:'Rental turnover, linen handling and property condition checks with a defined handover window.',supply:'Qualified cleaners and linen partners; verify access arrangements and turnaround capacity.',qa:'Inventory and readiness checklist, access security, condition evidence and manager acceptance.'},
 detailing:{offer:'Mobile detailing with vehicle-size and condition-dependent scope.',supply:'Qualified mobile detailers with water/power arrangements, appropriate insurance and disposal requirements.',qa:'Vehicle condition record, scope checklist, consented photos and customer acceptance.'},
 lawn:{offer:'Defined mowing and routine lawn care; recurring schedules subject to season and conditions.',supply:'Equipped providers with appropriate insurance, route capacity and any locally required credentials.',qa:'Property boundaries, agreed scope, safety checks, completion evidence and weather rescheduling.'},
 cleanout:{offer:'Property cleanout estimates based on actual volume, material and lawful disposal requirements.',supply:'Qualified insured hauling providers and approved disposal facilities; validate material restrictions.',qa:'Document agreed items, exclude hazardous materials, verify removal and disposal records.'},
 facilities:{offer:'Scoped commercial facilities work with measurable service standards and agreed recurring frequency.',supply:'Vetted commercial providers with capacity, appropriate credentials, insurance and written service terms.',qa:'Site-specific checklist, issue response, service acceptance and contract compliance.'},
 business_ops:{offer:'Managed, scoped recurring back-office operations: low-risk data cleanup, workload reporting, structured triage and reviewed response drafts.',supply:'Qualified model and human reviewer capacity; authorized customer work, processor-confirmed funding, no automatic client-system access.',qa:'Verify each input, prepared output, review, customer delivery, feedback and actual direct cost; frontier dispatch requires separately funded authority.'},
 other:{offer:'Research the repeated unmet need before defining a product or service.',supply:'Identify lawful, qualified supply and document why it can meet the need.',qa:'Define measurable acceptance criteria with actual customers before offering delivery.'}
});
export function operatingBlueprint(row,zips=[]){
 const model=MODELS[row.category]||MODELS.other;
 const matching=(Array.isArray(zips)?zips:[]).filter(z=>z.category===row.category&&z.city===row.city&&z.state===row.state);
 const target=matching.filter(z=>!z.configured_coverage&&n(z.qualified)>0).sort((a,b)=>n(b.qualified)-n(a.qualified)).slice(0,5).map(z=>z.zip);
 const qualified=n(row.qualified);
 return {
  title:(SERVICE_LABELS[row.category]||'Service')+' · '+row.city+', '+row.state,
  status:qualified>=5?'Investigation candidate':'Collect and validate demand',
  observations:qualified+' admin-reviewed requests; '+n(row.uncovered_qualified)+' outside configured coverage; '+n(row.qualified_recurring)+' recurring requests; '+n(row.providers_with_current_docs)+' providers with recorded current documents.',
  targetZips:target,offer:model.offer,supply:model.supply,quality:model.qa,
  experiment:'Contact consenting requesters to confirm scope and willingness to pay. Obtain written provider quotes and available schedules; test a small number of real customer-funded jobs only after release gates are met.',
  economics:'Estimate customer price minus provider pay, processing, travel/supplies borne by the operator, acquisition, refunds, insurance and overhead. Replace estimates with observed costs and reconciled payments.',
  acceptance:'Confirm coverage, insurance, applicable licensing, customer consent, provider agreement, positive measured contribution, quality and refund handling. Stop or revise if any gate fails.',
  launchAuthorized:false
 };
}
