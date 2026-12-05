// Dated public research, not permission to contact, qualified buyers, current contracts, or guaranteed vacancies.
export const RESEARCH_SIGNALS=Object.freeze([
  {
    "company": "Just Better Home Services",
    "segment": "home_services",
    "signal_type": "hiring_signal",
    "source_url": "https://www.justbetterhomeservices.com/careers",
    "observed_on": "2026-12-05",
    "signal_summary": "Company careers page lists a full-time CSR/dispatcher for its HVAC, plumbing and electrical business. Investigate structured inquiry triage and back-office reporting; do not pitch replacing licensed or voice-dependent work.",
    "possible_scope": [
      "request_triage",
      "workload_report",
      "response_draft"
    ]
  },
  {
    "company": "WM Henderson",
    "segment": "home_services",
    "signal_type": "hiring_signal",
    "source_url": "https://wmhenderson.applicantpro.com/jobs/4290612.html",
    "observed_on": "2026-12-05",
    "signal_summary": "Employer's applicant tracking page advertises a customer service coordinator/dispatcher with a December 30 closing date. Research non-voice scheduling administration and workload reporting support; no purchasing intent confirmed.",
    "possible_scope": [
      "request_triage",
      "workload_report"
    ]
  },
  {
    "company": "Advantage Plumbing",
    "segment": "home_services",
    "signal_type": "hiring_signal",
    "source_url": "https://advantageplumbingfl.com/careers/customer-service-representative-dispatcher/",
    "observed_on": "2026-12-05",
    "signal_summary": "Company careers page describes a CSR/dispatcher handling job records, schedule review and customer follow-up. Explore narrowly scoped record cleanup and reporting first, not live dispatch or collections.",
    "possible_scope": [
      "data_cleanup",
      "workload_report",
      "response_draft"
    ]
  },
  {
    "company": "Guild Garage Group",
    "segment": "home_services",
    "signal_type": "hiring_signal",
    "source_url": "https://job-boards.greenhouse.io/guildgaragegroup/jobs/4288277009",
    "observed_on": "2026-12-05",
    "signal_summary": "Employer's Greenhouse listing describes a dispatcher coordinating appointment changes, job information and issue routing. Investigate supplementary back-office task handling only.",
    "possible_scope": [
      "request_triage",
      "workload_report",
      "response_draft"
    ]
  },
  {
    "company": "FirstService Residential",
    "segment": "property_management",
    "signal_type": "hiring_signal",
    "source_url": "https://careers.fsresidential.com/jobs/18526824-maintenance-coordinator",
    "observed_on": "2026-12-05",
    "signal_summary": "Employer careers page dated November 30 advertises a maintenance coordinator in El Dorado Hills handling work-order follow-up and dispatch. Investigate administrative reporting; exclude regulated property management and urgent safety decisions.",
    "possible_scope": [
      "workload_report",
      "request_triage"
    ]
  },
  {
    "company": "Offshore Launch",
    "segment": "outsourcing_partner",
    "signal_type": "hiring_signal",
    "source_url": "https://job-boards.greenhouse.io/offshorelaunch",
    "observed_on": "2026-12-05",
    "signal_summary": "Public employer job board shows remote home-service operations roles, including dispatch and office management. This is a potential wholesale fulfillment or referral partner to research, not an authorized partner or client.",
    "possible_scope": [
      "data_cleanup",
      "workload_report",
      "request_triage"
    ]
  }
]);
export const SEGMENTS=Object.freeze({home_services:'Home services',property_management:'Property management',ecommerce:'E-commerce',professional_services:'Professional services',outsourcing_partner:'Outsourcing partner',other:'Other'});
export const NEXT_STAGE=Object.freeze({researched:'contact_ready',contact_ready:'contacted',contacted:'conversation',conversation:'qualified',qualified:'proposal',proposal:'contracted'});
const n=x=>Number.isFinite(Number(x))&&Number(x)>=0?Number(x):0;
export function cohortEconomics(prospect,cohort){
 const won=n(cohort?.live_funded),lost=n(cohort?.closed_lost),resolved=won+lost;
 const margin=n(prospect.estimated_fee_cents)-n(prospect.estimated_cost_cents),cac=n(prospect.acquisition_cost_cents),risk=n(prospect.downside_cents);
 if(!resolved)return {resolved:0,probability:null,low:null,high:null,ev_cents:null,margin_cents:margin};
 const p=won/resolved,z=1.96,den=1+z*z/resolved,center=(p+z*z/(2*resolved))/den,spread=z*Math.sqrt(p*(1-p)/resolved+z*z/(4*resolved*resolved))/den;
 const low=Math.max(0,center-spread),high=Math.min(1,center+spread);
 return {resolved,probability:p,low,high,ev_cents:Math.round(p*margin-cac-(1-p)*risk),margin_cents:margin};
}
export function rankProspects(rows,cohorts,now=new Date()){
 return rows.map(r=>{const age=Math.max(0,Math.floor((now-new Date(r.observed_on+'T00:00:00Z'))/86400000));const stats=cohortEconomics(r,cohorts.find(c=>c.segment===r.segment));
  return {...r,...stats,age_days:age,needs_recheck:!Number.isFinite(age)||age>30};})
 .sort((a,b)=>Number(a.needs_recheck)-Number(b.needs_recheck)||(b.ev_cents??-Infinity)-(a.ev_cents??-Infinity)||a.age_days-b.age_days||a.company.localeCompare(b.company));
}
export function taskRoute(kind,{authorized=false,funded=false,qualifiedModel=false,highRisk=false}={}){
 if(!authorized)return {route:'blocked',reason:'Scope or current authority missing'};
 if(highRisk)return {route:'human',reason:'Exception or high-risk work requires qualified review'};
 if(['data_cleanup','workload_report','request_triage'].includes(kind))return {route:'deterministic',reason:'Validated structured transformation, with review'};
 if(kind==='response_draft')return funded&&qualifiedModel?{route:'frontier_review',reason:'Eligible for separately reserved, reviewed draft'}:{route:'human',reason:'Live funding or model qualification not demonstrated'};
 return {route:'blocked',reason:'Unsupported task'};
}
export async function acquisitionPanel({workspace,db,h,rerender,guard,contracts}){
 const ws=workspace.id,filter='workspace_id=eq.'+encodeURIComponent(ws);
 const [prospects,summary]=await Promise.all([db.select('nrs_bo_prospects',filter+'&select=*&order=created_at.desc&limit=200'),db.rpc('nrs_bo_sales_summary',{p_workspace:ws})]);
 const p=(t,c='muted')=>h('p',{class:c},t),field=(label,el)=>h('label',{class:'field'},h('span',{},label),el);
 const input=(a,v='')=>{const x=h('input',a);x.value=v;return x};
 const select=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 const money=n=>'$'+(Number(n||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const cents=v=>{if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(String(v)))throw Error('Use non-negative USD estimates.');return Math.round(Number(v)*100)};
 const cmd=(a,p)=>db.rpc('nrs_bo_sales_command',{p_workspace:ws,p_action:a,p_payload:p});
 const btn=(label,key,fn)=>h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:()=>guard('sales:'+ws+':'+key,async()=>{await fn();await rerender()})},label);
 const safeLink=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?h('a',{href:u.href,target:'_blank',rel:'noopener noreferrer'},'Inspect source'):p('Invalid source')}catch{return p('Invalid source')}};
 const fee=input({type:'number',min:0,step:'0.01'},'1500'),cost=input({type:'number',min:0,step:'0.01'},'900'),cac=input({type:'number',min:0,step:'0.01'},'50'),down=input({type:'number',min:0,step:'0.01'},'100');
 const company=input({maxlength:120}),segment=select(Object.entries(SEGMENTS)),type=select([['hiring_signal','Hiring signal'],['customer_inquiry','Consented inquiry'],['partner_referral','Partner referral'],['manual_research','Manual research']]),source=input({type:'url',maxlength:500}),observed=input({type:'date'},new Date().toISOString().slice(0,10)),signal=h('textarea',{rows:4,maxlength:800}),note=input({maxlength:500}),verified=h('input',{type:'checkbox'});
 const checks=['data_cleanup','workload_report','request_triage','response_draft'].map(k=>[k,h('input',{type:'checkbox'})]);
 const populate=r=>{company.value=r.company;segment.value=r.segment;type.value=r.signal_type;source.value=r.source_url;observed.value=r.observed_on;signal.value=r.signal_summary;checks.forEach(([k,x])=>x.checked=r.possible_scope.includes(k));note.value='';verified.checked=false;company.focus();};
 const add=btn('Record reviewed prospect','add',async()=>{
  if(!verified.checked||note.value.trim().length<5)throw Error('Review the original source and record your evidence.');
  const u=new URL(source.value);if(u.protocol!=='https:'||u.username||u.password)throw Error('A valid HTTPS evidence source is required.');
  await cmd('record_signal',{company:company.value.trim(),segment:segment.value,signal_type:type.value,source_url:u.href,observed_on:observed.value,signal_summary:signal.value.trim(),possible_scope:checks.filter(([,x])=>x.checked).map(([k])=>k),estimated_fee_cents:cents(fee.value),estimated_cost_cents:cents(cost.value),acquisition_cost_cents:cents(cac.value),downside_cents:cents(down.value),evidence_note:note.value.trim(),confirmed_source_review:true});
 });
 const rows=rankProspects(prospects,summary.cohorts||[]).map(r=>{
  const next=NEXT_STAGE[r.stage],reason=input({maxlength:500,placeholder:'Actual dated action/outcome evidence'}),contract=select(contracts.filter(c=>c.state==='active').map(c=>[c.id,c.client_label]));
  return h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},r.company),h('span',{class:'st st-dev'},r.stage.replaceAll('_',' '))),p(SEGMENTS[r.segment]+' · '+r.signal_type.replaceAll('_',' ')+' · source observed '+r.observed_on),p(r.signal_summary),safeLink(r.source_url),p(r.needs_recheck?'Source is stale; recheck before any contact.':'Source still requires review before contact.'),p('Proposed first-month contribution '+money(r.margin_cents)+' · '+(r.ev_cents===null?'No resolved funded/lost cohort; EV unavailable.':'Observed resolved cohort n='+r.resolved+' · funded proportion '+(r.probability*100).toFixed(1)+'% (Wilson 95% '+(r.low*100).toFixed(1)+'–'+(r.high*100).toFixed(1)+'%) · scenario EV '+money(r.ev_cents))),next?h('div',{class:'stack'},field('Actual evidence or reason',reason),next==='contracted'?field('Existing scoped contract',contract):null,h('div',{class:'row'},btn('Record '+next.replaceAll('_',' '),'next'+r.id,()=>cmd('record_outcome',{prospect_id:r.id,stage:next,evidence_note:reason.value.trim(),...(next==='contracted'?{contract_id:contract.value}:{})})),btn('Record closed/lost','lost'+r.id,()=>cmd('record_outcome',{prospect_id:r.id,stage:'closed_lost',evidence_note:reason.value.trim()})))):null);
 });
 return h('section',{class:'panel'},h('h2',{},'Client acquisition intelligence'),p('Public evidence is a demand signal, not a buyer, and no message is sent by recording a prospect. Only approved contact channels and real outcomes may advance a stage.'),
  h('h3',{},'Dated research queue'),p('Initial public hiring signals inspected December 5, 2026. Recheck each source.'),
  ...RESEARCH_SIGNALS.map(r=>h('article',{class:'obj'},h('h3',{},r.company),p(r.signal_summary),safeLink(r.source_url),' ',h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:()=>populate(r)},'Prepare reviewed record'))),
  h('h3',{},'Record evidence'),h('div',{class:'grid2'},field('Company',company),field('Segment',segment),field('Signal type',type),field('Observed date',observed)),field('Source URL',source),field('Summary and possible scoped need',signal),...checks.map(([k,x])=>h('label',{class:'consent'},x,h('span',{},k.replaceAll('_',' ')))),
  p('Planning assumptions only. Do not claim buyer budget or profitability.'),h('div',{class:'grid2'},field('Proposed monthly fee (USD)',fee),field('Direct cost estimate (USD)',cost),field('Acquisition cost estimate (USD)',cac),field('Downside estimate (USD)',down)),field('Source review evidence',note),h('label',{class:'consent'},verified,h('span',{},'I reviewed this source and recorded only research evidence.')),add,
  h('h3',{},'Workspace pipeline'),p('Funded outcome is based on current verified processor records; unresolved contracts are excluded. Wilson intervals are descriptive of the resolved sample, not calibrated sales predictions. Latest 200 displayed.'),...(rows.length?rows:[p('No reviewed prospects recorded in this workspace.')]));
}
