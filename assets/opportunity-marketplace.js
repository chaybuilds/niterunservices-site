// Opportunity discovery from the authenticated catalog and scoped workspace evidence.
// Availability is not buyer demand. This module makes no network calls or mutations.
import {acquisitionBoard} from './entrepreneurship.js';
const arr=x=>Array.isArray(x)?x:[];
const scoped=(rows,id)=>id?arr(rows).filter(r=>r?.workspace_id===id):[];
const str=(v,max=500)=>typeof v==='string'?v.slice(0,max):'';
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const verifiedMaturity=new Set(['tested','commercially_available','independently_verified']);
const safeCents=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000?v:null;
export const MARKET_STATUSES={pilot:'Pilot workflow',authorized:'Authorized partner offer',prospect:'Prospect record',proposal:'Intelligence proposal',planned:'Planning only'};
export const MARKET_CATEGORIES={services:'Wholesale services',distribution:'Distribution',business:'Business models',prospects:'Your prospects',ideas:'Expansion ideas'};
export const MARKET_ROUTES=new Set(['#marketplace','#identity','#offerings','#workforce','#acquisition','#opportunities','#pipeline','#orders','#performance','#intelligence','#network','#settings','#offer-studio']);
function route(label,href){if(!MARKET_ROUTES.has(href))throw Error('Unrecognized marketplace route');return {kind:'route',label,href};}
function catalogCard(c,state,context){
 const {id,ready,canStart,hasWorkspace,profile,offerings,activeObjectives}=context;
 // Only the original implemented audit worker is actually wired for production today.
 // Catalog flags alone must never turn on a new workflow.
 const auditReady=c.id==='website-audit'&&c.open===true&&arr(state.defs).some(d=>d.id==='digital-agency'&&d.availability==='staging_pilot')&&arr(state.caps).some(x=>x.id==='production.website_audit'&&verifiedMaturity.has(x.maturity));
 const active=offerings.find(o=>o.source==='wholesale'&&o.item_id===c.id&&o.active===true);
 const retail=safeCents(active?.retail_cents??c.retail_cents),wholesale=safeCents(c.wholesale_cents);
 const priceValid=retail!==null&&wholesale!==null;
 const eligible=auditReady&&priceValid;
 let action,detail,steps;
 if(!eligible){action=hasWorkspace&&ready?route('Model a package','#offer-studio'):null;detail='Production is not enabled through this marketplace. Do not sell or promise delivery yet.';steps=['Review the proposed scope and costs.','Validate fulfillment before accepting a customer order.'];}
 else if(!hasWorkspace){action={kind:'setup',label:'Start with this service',model:'digital-agency',itemId:c.id};detail='Open for pilot use; no confirmed buyer is attached. Set up a business before running the workforce.';steps=['Choose your brand and target market.','Run approved research or identify a website to audit.','Review the audit and decide whether to approach the prospect.'];}
 else if(!ready){action={kind:'resume',label:'Finish business setup'};detail='Finish the existing setup before activating an offer.';steps=['Complete your business identity and objective.','Return to this opportunity.'];}
 else if(!canStart){action=route('Review workspace settings','#settings');detail='The role or execution controls do not permit starting work right now.';steps=['Review permissions and execution controls.'];}
 else if(profile?.business_type!=='digital-agency'){action=route('Review your offerings','#offerings');detail='This pilot worker is currently scoped to the digital agency model.';steps=['Confirm the selected business model supports the workflow.'];}
 else if(!active){action={kind:'activate',label:'Choose this offering',itemId:c.id};detail='Choose this pilot offering at your own proposed retail price. Activation saves a catalog selection, not an order.';steps=['Save a proposed selling price.','Choose a target customer objective.','Run research or audit a prospect website.'];}
 else {action=activeObjectives.length?route('Find potential customers','#workforce'):route('Set an objective','#identity');detail='Already selected for your business. Start work from the existing research and audit tools.';steps=['Run research on an active objective.','Review prospect fit and website evidence.','Produce an audit and review outreach; confirm actual buyer interest.'];}
 return {id:'service:'+c.id,category:'services',status:eligible?'pilot':'planned',title:c.name,description:str(c.description),detail,steps,action,active:!!active,retail,wholesale,billing:c.billing,priority:eligible?10:80,evidence:eligible?'Existing catalog open flag and tested audit capability; pilot only.':'Catalog record; no available marketplace fulfillment workflow.',model:'digital-agency',itemId:c.id};
}
function modelCard(d,context,auditReady){
 const {hasWorkspace,ready,canStart,profile}=context;
 const pilot=d.id==='digital-agency'&&d.availability==='staging_pilot'&&auditReady;
 let action=null;
 if(pilot&&!hasWorkspace)action={kind:'setup',label:'Start this business',model:d.id,itemId:'website-audit'};
 else if(pilot&&!ready)action={kind:'resume',label:'Finish business setup'};
 else if(pilot&&hasWorkspace&&profile?.business_type===d.id)action=route('Open business workspace','#identity');
 else if(hasWorkspace&&ready)action=route('Review business direction','#identity');
 const D=d.definition||{};
 return {id:'model:'+d.id,category:'business',status:pilot?'pilot':'planned',title:d.name,description:str(D.tagline),detail:pilot?'Start with the website-audit pilot; other fulfillment and autonomous sales are not commercially enabled.':'A business-model concept. Its operating capabilities are not currently activated through this marketplace.',steps:pilot?['Create a business identity.','Choose the audit pilot offering and a target market.','Research, review and deliver with supervision.']:['Review the business model.','Confirm demand, commercial rights and fulfillment readiness before launch.'],action,priority:pilot?15:90,evidence:'Business model registry. No earnings or buyer commitments are implied.',model:d.id};
}
function partnerCard(d,context){
 const {hasWorkspace,ready}=context;
 return {id:'partner:'+d.id,category:'distribution',status:'authorized',title:d.product_name,description:str(d.description),detail:'Review the commercial terms with the partner. An authorized catalog listing is not operator-specific sales authority, an assigned buyer or a payout guarantee.',steps:['Review partner and product terms.','Confirm your eligibility, sales rights and attribution.','Pursue a buyer only within those approved terms.'],action:hasWorkspace&&ready?route('Review partner offer','#network'):null,priority:25,evidence:'Authorized distribution record with an agreement reference; scope and operator eligibility must still be checked.',partner:str(d.partner_name,160),price:str(d.price_description,300),commission:str(d.commission_description,300)};
}
function prospectCards(state,id){
 const board=acquisitionBoard(state);
 const opps=scoped(state.opps,id);
 return board.rows.filter(r=>r.stage!=='rejected'&&r.stage!=='payment_verified'&&validId(r.id)).map(r=>{
  const o=opps.find(x=>x.id===r.id);
  const evidence=r.websiteVerified?'Website check linked to evidence. No confirmed buyer intent.':'Public business record; commercial fit and buyer intent remain unconfirmed.';
  const href=r.stage==='review_draft'?'#pipeline':r.stage==='production'||r.stage==='delivered'?'#orders':r.stage==='payment_reported'?'#performance':'#acquisition';
  const label=r.stage==='review_draft'?'Review draft':r.stage==='production'?'Inspect order':r.stage==='delivered'?'Review delivery':r.stage==='payment_reported'?'Reconcile payment':'Review prospect';
  const urgent=['review_draft','production','delivered','payment_reported'].includes(r.stage);
  return {id:'prospect:'+r.id,category:'prospects',status:'prospect',title:str(r.name,200),description:r.next,detail:'This is your own prospect record, not a buyer request or marketplace assignment. Evidence score '+r.score+'/100 is not a probability of sale.',steps:[r.next],action:route(label,href),priority:urgent?5:35,evidence,sourceRef:str(o?.source_ref,100),score:r.score,prospectId:r.id,stage:r.stage};
 });
}
export function marketplace(state={}){
 const id=state.ws?.id,hasWorkspace=!!id;
 const profile=state.profile?.workspace_id===id&&id?state.profile:null;
 const inst=scoped(state.inst,id),obj=scoped(state.obj,id);
 const ready=hasWorkspace&&!!profile&&inst.length>0&&obj.length>0;
 const canManage=ready&&['owner','admin'].includes(state.ws.role);
 const canStart=canManage&&state.ws.paused===false&&state.ctl?.global_execution_enabled===true;
 const activeObjectives=obj.filter(o=>o.status==='active'&&inst.some(i=>i.id===o.instance_id&&i.status==='active'));
 const context={id,hasWorkspace,ready,canManage,canStart,profile,offerings:scoped(state.offerings,id),activeObjectives};
 const services=arr(state.catalog).filter(c=>validId(c.id)&&str(c.name)&&['one_time','monthly'].includes(c.billing)).map(c=>catalogCard(c,state,context));
 const auditReady=services.some(c=>c.itemId==='website-audit'&&c.status==='pilot');
 const models=arr(state.defs).filter(d=>validId(d.id)&&str(d.name)).map(d=>modelCard(d,context,auditReady));
 const partners=arr(state.dist).filter(d=>validId(d.id)&&d.status==='authorized'&&str(d.agreement_ref).trim()&&str(d.product_name)).map(d=>partnerCard(d,context));
 const prospects=ready?prospectCards(state,id):[];
 const ideas=ready?scoped(state.props,id).filter(p=>p.status==='proposed'&&validId(p.id)&&str(p.title)).map(p=>({id:'proposal:'+p.id,category:'ideas',status:'proposal',title:str(p.title,200),description:str(p.rationale,600),detail:'Review the underlying evidence and assumptions. A recommendation is not validated demand or a commercial offer.',steps:['Inspect the intelligence proposal.','Decide whether to test the hypothesis.','Record outcomes before expanding.'],action:route('Review proposal','#intelligence'),priority:45,evidence:'Existing workspace proposal, not a confirmed transaction.'})):[];
 const unique=new Map();
 for(const c of [...services,...models,...partners,...prospects,...ideas])if(!unique.has(c.id))unique.set(c.id,c);
 const cards=[...unique.values()].sort((a,b)=>a.priority-b.priority||(b.score||0)-(a.score||0)||a.title.localeCompare(b.title));
 const counts=Object.fromEntries(Object.keys(MARKET_STATUSES).map(k=>[k,cards.filter(c=>c.status===k).length]));
 const next=cards.find(c=>c.action&&c.priority===5)||cards.find(c=>c.category==='services'&&c.status==='pilot'&&c.action)||cards.find(c=>c.action&&c.status==='prospect')||null;
 return {cards,counts,next,hasWorkspace,ready,canManage,canStart,auditReady,buyerRequestsEnabled:false,mayBePartial:ready&&(arr(state.opps).length>=300||arr(state.aps).length>=150||arr(state.orders).length>=200||arr(state.fin).length>=500||arr(state.props).length>=100)};
}
export function filterMarket(m,query='',category='all',status='all'){
 if(category!=='all'&&!Object.hasOwn(MARKET_CATEGORIES,category))return [];
 if(status!=='all'&&!Object.hasOwn(MARKET_STATUSES,status))return [];
 const q=str(query,200).trim().toLowerCase();
 return m.cards.filter(c=>(category==='all'||c.category===category)&&(status==='all'||c.status===status)&&(!q||[c.title,c.description,c.detail,c.partner].filter(Boolean).join(' ').toLowerCase().includes(q)));
}
// Recompute from current state; stale cards must not authorize mutations.
export function selectionCommand(state,cardId,retailCents){
 const m=marketplace(state),c=m.cards.find(x=>x.id===cardId);
 if(!m.canStart||!c||c.action?.kind!=='activate'||c.status!=='pilot'||safeCents(retailCents)===null||retailCents>10000000)throw Error('This opportunity is not currently eligible for activation.');
 return {p_workspace:state.ws.id,p_source:'wholesale',p_item:c.itemId,p_retail_cents:retailCents,p_active:true};
}
