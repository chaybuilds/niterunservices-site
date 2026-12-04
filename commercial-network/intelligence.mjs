export function evaluateOpportunity(input) {
  const need=(x,m)=>{if(!x)throw Error(m)};
  const cent=x=>Number.isSafeInteger(x)&&x>=0&&x<=100000000000;
  const p=x=>Number.isFinite(x)&&x>=0&&x<=1;
  const {priceCents,costCents,acquisitionCents,downsideCents,probabilityLow,probabilityBase,probabilityHigh}=input;
  need([priceCents,costCents,acquisitionCents,downsideCents].every(cent),"invalid monetary input");
  need([probabilityLow,probabilityBase,probabilityHigh].every(p)&&probabilityLow<=probabilityBase&&probabilityBase<=probabilityHigh,"invalid probability range");
  const contribution=priceCents-costCents;
  const expected=q=>Math.round(q*contribution-acquisitionCents-(1-q)*downsideCents);
  const slope=contribution+downsideCents;
  const breakEven=slope>0?(acquisitionCents+downsideCents)/slope:null;
  return {classification:"assumption_based_forecast",contributionCents:contribution,scenarioCents:{low:expected(probabilityLow),base:expected(probabilityBase),high:expected(probabilityHigh)},breakEvenProbability:breakEven!==null&&breakEven<=1?breakEven:null,recommendation:contribution<=0||expected(probabilityHigh)<=0?"reject":expected(probabilityLow)>0?"candidate_for_review":"research_before_commitment"};
}

export function cohortEstimate(input) {
  const {successes,trials}=input;
  if(!Number.isSafeInteger(successes)||!Number.isSafeInteger(trials)||trials<1||successes<0||successes>trials)throw Error("invalid observations");
  const rate=successes/trials,z=1.959963984540054,den=1+z*z/trials;
  const mid=(rate+z*z/(2*trials))/den;
  const half=z*Math.sqrt(rate*(1-rate)/trials+z*z/(4*trials*trials))/den;
  return {classification:"sample_estimate_not_causal",successes,trials,rate,interval95:{low:Math.max(0,mid-half),high:Math.min(1,mid+half)}};
}

export function rankOpportunities(records) {
  if(!Array.isArray(records)||records.length>10000)throw Error("invalid records");
  return records.map(r=>{if(typeof r.id!=="string"||!r.id)throw Error("invalid id");return {id:r.id,...evaluateOpportunity(r)}}).sort((a,b)=>b.scenarioCents.base-a.scenarioCents.base||a.id.localeCompare(b.id));
}
