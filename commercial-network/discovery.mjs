import {evaluateOpportunity} from './intelligence.mjs';
// Proposes testable product bundles from available owned offers only. It never publishes an offer.
export function discoverBundles(state,assumptions){
 const need=(x,m)=>{if(!x)throw Error(m)};
 const fields=['probabilityLow','probabilityBase','probabilityHigh','acquisitionCents','downsideCents','discountBps','coordinationCents'];
 need(assumptions&&Object.keys(assumptions).length===fields.length&&fields.every(k=>Object.hasOwn(assumptions,k)),'explicit bundle assumptions required');
 const {discountBps,coordinationCents,...scenario}=assumptions;
 need(Number.isSafeInteger(discountBps)&&discountBps>=0&&discountBps<=3000,'discount must be 0-30%');
 need(Number.isSafeInteger(coordinationCents)&&coordinationCents>=0&&coordinationCents<=100000000,'invalid coordination cost');
 // Validate scenario even when there are fewer than two offers.
 evaluateOpportunity({...scenario,priceCents:0,costCents:0});
 const offers=state.offers.filter(o=>o.model==='owned_production'&&o.status==='fixture_approved').slice(0,20);
 const candidates=[];
 for(let i=0;i<offers.length;i++)for(let j=i+1;j<offers.length;j++){
  const a=offers[i],b=offers[j],priceCents=Math.round((a.priceCents+b.priceCents)*(10000-discountBps)/10000),costCents=a.costCents+b.costCents+coordinationCents;
  const economics=evaluateOpportunity({...scenario,priceCents,costCents});
  if(economics.contributionCents<=0)continue;
  candidates.push({sourceOfferIds:[a.id,b.id],name:a.name+' + '+b.name,classification:'unvalidated_offer_hypothesis',priceCents,costCents,economics,publication:'blocked_pending_review',counterevidence:['Buyer willingness to purchase both services is unknown.','Delivery capacity and incremental support burden are not established.','Assumed discount and conversion probabilities are not observed.'],experiment:{hypothesis:'A combined offer increases contribution per eligible buyer compared with separate offers.',control:'Existing separately priced approved offers',treatment:'Proposed combined offer after scope, capacity and rights review',primaryMetric:'Realized contribution per eligible assigned buyer after acquisition, fulfillment, refunds and fees',minimumEvidence:'Pre-register sample size, budget, duration and allocation before testing; reconcile actual payment and delivery.',stopRule:'Stop on loss cap, rights or quality failure; no automatic promotion.',execution:'review_only'}});
 }
 return {classification:'synthetic_fixture_hypothesis',candidates:candidates.sort((a,b)=>b.economics.scenarioCents.base-a.economics.scenarioCents.base).slice(0,10),catalogOffersConsidered:offers.length,realVerifiedRevenueCents:0,publication:'disabled'};
}
