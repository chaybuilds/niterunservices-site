// Shared live-research and delivery evidence console. No outbound actions.
export function expectedContribution({fee,cost,acquisition,downside,probability}){
 if(![fee,cost,acquisition,downside,probability].every(Number.isFinite)||[fee,cost,acquisition,downside].some(x=>x<0)||probability<0||probability>1)throw Error('Invalid scenario');
 return probability*(fee-cost)-acquisition-(1-probability)*downside;
}
export function routeEvidence({kind,held,paused,globalStop,frontierQualified,freshHeadroom,reviewerSlots}){
 if(paused||globalStop||held)return 'blocked';
 if(['data_cleanup','workload_report','request_triage'].includes(kind))return 'existing_deterministic_worker';
 if(kind==='response_draft'&&frontierQualified&&freshHeadroom>0&&reviewerSlots>0)return 'funded_frontier_review';
 return 'human_review';
}
const money=n=>(Number(n||0)/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
async function boot(){
 const root=document.querySelector('[data-evidence-delivery]');if(!root)return;
 const {auth,db}=window.NRS;
 const h=(tag,attrs,...kids)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else if(['checked','disabled','selected'].includes(k))el[k]=!!v;else el.setAttribute(k,v===true?'':String(v))}for(const x of kids.flat()){if(x==null||x===false)continue;el.append(x instanceof Node?x:document.createTextNode(String(x)))}return el};
 const p=(s,c='muted')=>h('p',{class:c},s),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x);
 const select=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 const field=(t,e)=>h('label',{class:'field'},h('span',{},t),e);
 const num=(v,max=10000000)=>{const e=h('input',{type:'number',min:0,max,step:1});e.value=String(v);return e};
 const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
 let w=null,busy=false,revision=0,key=null,fingerprint=null;const requested=new URLSearchParams(location.search).get('workspace');if(uuid(requested))w=requested;
 const button=(label,fn)=>h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:async e=>{if(busy)return;const el=e.currentTarget;busy=true;el.disabled=true;status.textContent='';try{await fn();await render()}catch{status.textContent='Not completed. Confirm authorization, current source evidence and assumptions.'}finally{busy=false;el.disabled=false}}},label);
 async function render(){
  const g=++revision;
  try{
   const user=await auth.user();if(g!==revision)return;
   if(!user){root.replaceChildren(panel('Research to delivery',p('Sign in as an authorized enterprise manager.'),h('a',{class:'btn btn-primary',href:'../../login/?portfolio=1'},'Sign in')));return}
   const first=await db.rpc('nrs_ed_snapshot',{w:null}),ws=first.workspaces||[];
   if(!ws.some(x=>x.id===w))w=ws[0]?.id||null;
   const data=w?await db.rpc('nrs_ed_snapshot',{w}):first;if(g!==revision)return;
   const m=data.detail?.measurement,done=new Set((data.detail?.intakes||[]).map(x=>String(x.fetch_id)));
   const pick=select(ws.map(x=>[x.id,x.name]));pick.value=w||'';pick.addEventListener('change',()=>{w=pick.value;key=null;fingerprint=null;render()});
   const briefs=(data.briefs||[]).map(b=>{
    const job=select((b.candidates||[]).map(j=>[j.job_id,j.title])),fee=num(150000),cost=num(90000),acq=num(5000,1000000),risk=num(10000,1000000),ok=h('input',{type:'checkbox'});
    const valid=w&&b.status==='observed'&&b.candidates.length&&!done.has(String(b.fetch_id))&&Date.now()-Date.parse(b.observed_at)<48*3600000;
    return h('article',{class:'obj'},h('h3',{},b.company),p(b.status+' · HTTP '+(b.http_status??'—')+' · '+new Date(b.observed_at).toLocaleString()),p(b.job_count==null?'Source unavailable or invalid':b.job_count+' public postings observed'),
     ...(b.candidates||[]).map(j=>h('div',{class:'obj'},h('strong',{},j.title),h('p',{},h('a',{href:j.source_url,target:'_blank',rel:'noopener noreferrer'},'Public source')))),
     p('Hiring signals only; no purchasing intent, budget, or outreach permission established.'),b.source_sha256?p('Source receipt: '+b.source_sha256):null,
     done.has(String(b.fetch_id))?p('Already reviewed/imported for this workspace.'):null,
     valid?h('div',{class:'stack'},field('Candidate',job),p('All economic inputs are assumptions in integer USD cents.'),h('div',{class:'grid2'},field('Expected contract fee',fee),field('Delivery cost',cost),field('Acquisition cost',acq),field('Risk downside',risk)),h('label',{class:'consent'},ok,h('span',{},'I reviewed the public source and these assumptions. Import a research record only; no contact or purchasing authority.')),
      button('Import reviewed evidence to CRM',async()=>{if(!ok.checked)throw Error('Consent');const estimates={estimated_fee_cents:Number(fee.value),estimated_cost_cents:Number(cost.value),acquisition_cost_cents:Number(acq.value),downside_cents:Number(risk.value)};const payload={w,p_fetch:b.fetch_id,p_job:job.value,p_estimates:estimates,p_consent:true};const fp=JSON.stringify(payload);if(!key||fp!==fingerprint){key=crypto.randomUUID();fingerprint=fp}await db.rpc('nrs_ed_intake',{...payload,p_batch:key});key=null;fingerprint=null})):null);
   });
   const stats=m?h('div',{class:'grid2'},...Object.entries({Prospects:m.prospects,'Reviewed source imports':m.reviewed_imports,'Contracted prospects':m.contracted_prospects,'Recorded funded prospects':m.funded_prospects,'Reproducible outputs':m.qa_passed,'QA exceptions':m.qa_failed,'Released deliveries':m.deliveries,'Accepted customer feedback':m.accepted_feedback,'Rework feedback':m.rework_feedback,'Fresh processor-funded net':money(m.current_processor_funded_net_cents),'Recorded model cost':money(m.observed_model_cost_cents)}).map(([k,v])=>h('div',{class:'obj'},h('strong',{},v),p(k)))):p('Select an enterprise to view its outcome evidence.');
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},'Research to delivery'),p('Public evidence, reviewed acquisition, quality and commercial outcomes')),button('Sign out',()=>auth.signOut())),status,
    h('div',{class:'row'},h('a',{href:'../../enterprise/portfolio/'},'Enterprise portfolio'),w?h('a',{href:'../../app/?workspace='+encodeURIComponent(w)+'#business-ops'},'Existing customer workflows & CRM'):null,h('a',{href:'../../client/commercial/'},'Commercial readiness'),h('a',{href:'../frontier/'+(w?'?workspace='+encodeURIComponent(w):'')},'Universal frontier intelligence')),
    panel('Evidence-based acquisition',ws.length?field('Enterprise',pick):p('No managed enterprise selected.'),p('Two approved public boards are checked daily. Briefs are generated from source responses; manager review is required before CRM import. No messages or applications are sent.'),...(briefs.length?briefs:[p('No completed source observations.')]),button('Refresh evidence',async()=>{})),
    panel('Customer workflow and model routing',p('Use the existing scoped managed-operations contract and client portal for actual intake. Deterministic work is prepared by the existing worker; a separate human must review before delivery. Frontier drafts require a separately qualified model, verified funding and a separate review. No new model authorization.'),p('Frontier review route currently eligible: '+(m?.frontier_route?.frontier_route_eligible_for_review?'recorded eligible; execution gates still apply':'no')),p('No automatic external delivery or contact.')),
    panel('Observed outcomes',stats,p('Observed receipts are not profit, and funded records are not bank cash. Customer feedback is not independently audited. Historical observations do not automatically change prices or grant execution.'),...(data.detail?.history||[]).map(x=>p(x.observed_on+' · '+x.snapshot.prospects+' prospects · '+x.snapshot.deliveries+' deliveries · '+x.snapshot.accepted_feedback+' accepted feedback records'))),
    panel('Reproducibility evidence',...((data.detail?.quality||[]).length?data.detail.quality.map(x=>h('article',{class:'obj'},h('strong',{},x.passed?'Recomputed result matched':'QA exception'),p(x.task_id),p('Output receipt: '+x.output_sha256))):[p('No task QA observations yet.')]))));
  }catch{if(g===revision)root.replaceChildren(panel('Research workspace unavailable',p('Manager access or deployment configuration required.'),h('a',{href:'../../enterprise/portfolio/'},'Enterprise portfolio'),button('Retry',async()=>{})))}
 }
 try{auth.consumeUrlSession()}catch{}await render();
}
if(typeof document!=='undefined')boot().catch(()=>{const el=document.querySelector('[data-evidence-delivery]');if(el)el.textContent='Research workspace unavailable.'});
