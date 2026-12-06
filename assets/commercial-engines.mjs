// Commercial control plane. Evidence and review only; no commercial release or external execution.
export const GATES=Object.freeze({legal:'Business, licensing and insurance',service_scope:'Offer, exclusions and seller identity',fulfillment:'Actual workforce and quality proof',payments:'Processor, cost and refund reconciliation',data_security:'Client authorization and secure access',customer_care:'Support, rework and dispute procedure'});
export function routeWork({held=false,paused=false,global_stop=false,kind,providerSlots=0,reviewerSlots=0,funded=false,qualified=false}){
 if(paused||global_stop)return 'blocked';
 if(kind==='unassigned_visit')return providerSlots>0&&!held?'review_provider_schedule':'capacity_review';
 if(kind==='response_draft')return !held&&funded&&qualified&&reviewerSlots>0?'funded_frontier_review':'human_review';
 if(['data_cleanup','workload_report','request_triage'].includes(kind))return 'existing_internal_review';
 return 'manual_review';
}
const usd=n=>(Number(n||0)/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const fmt=t=>t?new Date(t).toLocaleString():'—';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
async function boot(){
 const root=document.querySelector('[data-commercial-engines]');if(!root)return;
 const {auth,db}=window.NRS,{SERVICE_LABELS}=await import('./growth-intelligence.mjs');
 const h=(tag,attrs,...kids)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else if(['checked','disabled','selected'].includes(k))el[k]=!!v;else el.setAttribute(k,v===true?'':String(v))}for(const x of kids.flat()){if(x==null||x===false)continue;el.append(x instanceof Node?x:document.createTextNode(String(x)))}return el};
 const p=(t,c='muted')=>h('p',{class:c},t),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x);
 const field=(t,el)=>h('label',{class:'field'},h('span',{},t),el);
 const input=(a,v='')=>{const el=h('input',a);el.value=v;return el};
 const note=(placeholder,v='')=>{const el=h('textarea',{rows:2,maxlength:500,placeholder});el.value=v;return el};
 const select=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 const check=t=>{const x=h('input',{type:'checkbox'});return [x,h('label',{class:'consent'},x,h('span',{},t))]};
 const stat=(t,v)=>h('div',{class:'obj'},h('strong',{},v),p(t));
 let busy=false,generation=0,workspace=null;
 const q=new URLSearchParams(location.search).get('workspace');if(uuid(q))workspace=q;
 const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
 const button=(label,fn,cls='btn btn-outline-dark btn-sm')=>h('button',{type:'button',class:cls,onclick:async e=>{
  if(busy)return;const el=e.currentTarget;busy=true;el.disabled=true;status.textContent='';
  try{await fn();await render()}catch{status.textContent='Action not completed. Verify your role, current records and evidence. No commercial action was taken.'}finally{busy=false;el.disabled=false}
 }},label);
 const command=(ws,action,payload)=>db.rpc('nrs_ce_command',{p_workspace:ws,p_action:action,p_payload:payload});
 async function render(){
  const g=++generation;
  try{
   const user=await auth.user();if(g!==generation)return;
   if(!user){root.replaceChildren(h('div',{class:'auth-wrap'},h('div',{class:'auth-card'},h('h1',{},'Commercial operating workspace'),p('Sign in to manage independent qualification, workforce and evidence. Customers may link an existing booking to an accepted referral.'),h('a',{class:'btn btn-primary btn-block',href:'../../login/?commercial=1'},'Sign in'),h('a',{class:'btn btn-outline-dark btn-block',href:'../../signup/?commercial=1'},'Create account'))));return}
   const first=await db.rpc('nrs_ce_snapshot',{p_workspace:null}),ws=first.workspaces||[];
   if(!ws.some(w=>w.id===workspace))workspace=ws[0]?.id||null;
   const data=workspace?await db.rpc('nrs_ce_snapshot',{p_workspace:workspace}):first;if(g!==generation)return;
   const m=data.manager,admin=data.admin,parts=[];
   if(m){
    const measure=m.measurement,r=measure.readiness,w=measure.workforce,ph=measure.physical,bo=measure.remote;
    const pick=select(ws.map(x=>[x.id,x.name]));pick.value=workspace;pick.addEventListener('change',()=>{workspace=pick.value;render()});
    parts.push(panel('Commercial readiness',field('Enterprise',pick),h('div',{class:'grid2'},stat('Current independently reviewed evidence gates',r.current_gates+' / '+r.required_gates),stat('Launch status',r.held?'Private launch hold':r.paused?'Paused':'Existing operating workspace')),p('Recommended next action: '+r.next_action),p('Review accepts an evidence reference only. No legal qualification, storefront publication, checkout or AI spending is released by this page.'),
     ...Object.entries(GATES).map(([key,label])=>{
      const g=m.gates.find(x=>x.gate===key),n=note('Actual non-sensitive evidence reference',g?.evidence_ref||''),[ok,c]=check('I recorded actual evidence for this gate; no customer data or credentials.');
      return h('article',{class:'obj'},h('h3',{},label),p(g?.current?'Current independent review':g?.review_state||'Evidence needed'),g?.valid_until?p('Review expires '+fmt(g.valid_until)):null,g?.review_note?p(g.review_note):null,field('Evidence reference',n),c,button('Submit '+label+' evidence',()=>{if(!ok.checked)throw Error('Consent');return command(workspace,'propose_gate',{gate:key,note:n.value.trim(),consent:true})}));
     })));
    const subject=select((m.subjects||[]).map(x=>[x.kind+':'+x.subject_id,x.kind==='provider'?x.label:'Reviewer '+x.subject_id.slice(0,8)]));
    const slots=input({type:'number',min:1,max:20,step:1},'1'),ev=note('Actual availability and capability evidence'),[ok,c]=check('I reviewed this subject’s actual availability and scope. These are planning slots, not dispatch authority.');
    parts.push(panel('Universal workforce',h('div',{class:'grid2'},stat('Current reviewed provider slots / day',w.reviewed_provider_daily_slots),stat('Current reviewed human-review slots / day',w.reviewed_reviewer_daily_slots),stat('Document-ready provider records',w.provider_document_records),stat('Assigned or in-progress visits today',w.assigned_today)),
     p('Reuses the physical provider network and scoped human reviewers. Existing deterministic jobs and separately funded frontier drafts use their established controls; no new worker grants.'),
     m.subjects.length?h('div',{class:'stack'},field('Existing qualified subject',subject),field('Proposed daily slots (1–20)',slots),field('Availability evidence',ev),c,button('Propose workforce capacity',()=>{const [kind,subject_id]=subject.value.split(':');if(!ok.checked)throw Error('Consent');return command(workspace,'propose_workforce',{kind,subject_id,slots:Number(slots.value),note:ev.value.trim(),consent:true})})):p('No eligible recorded provider or reviewer subjects.'),
     ...m.workforce.map(f=>h('article',{class:'obj'},p(f.kind+' · '+f.subject_id.slice(0,8)+' · '+f.state),p('Reviewed slots '+f.approved_daily_slots+' · current '+(f.current?'yes':'no')+' · expires '+fmt(f.valid_until)),f.review_note?p(f.review_note):null,f.state!=='paused'?button('Pause '+f.kind+' '+f.subject_id.slice(0,8),()=>command(workspace,'pause_workforce',{kind:f.kind,subject_id:f.subject_id})):null)),
     h('h3',{},'Current workload recommendations'),...(m.work_plan?.length?m.work_plan.map(t=>h('article',{class:'obj'},h('strong',{},t.task_kind+' · '+t.target_date),p(t.recommendation),p('Internal work ID '+t.work_id,'small muted'))):[p('No upcoming unassigned visits or pending managed work.')]),h('a',{href:'../../app/?workspace='+encodeURIComponent(workspace)},'Open existing operating workspace')));
    parts.push(panel('Commercial reconciliation',p('Physical work and remote managed operations are different ledgers. No sum across them, no bank balance assertion and no profit claim.'),
     h('div',{class:'grid2'},stat('Completed visit records (30d)',ph.completed_records_30d),stat('Manual collection records (30d)',ph.manual_collection_records_30d),stat('Recorded card gross (30d)',usd(ph.recorded_card_gross_cents_30d)),stat('Processor-observed available net, fresh within 24h',usd(ph.processor_available_net_cents_30d)),stat('Available records with recorded provider pay',ph.available_records_with_provider_pay_30d),stat('Net less recorded provider pay (partial, not profit)',usd(ph.net_less_recorded_provider_pay_cents_30d)),stat('Customer-consented linked bookings',ph.attributed_plans),stat('Unassigned visits next 7 days',ph.next_7d_unassigned)),
     p('Provider pay, supplies, travel, rework, refunds and bank transfers still require reconciliation. Recorded card payments do not count as independently observed live cash until the read-only processor observer confirms them.'),
     h('h3',{},'Managed operations evidence'),h('div',{class:'grid2'},stat('Queued internal work',bo.queued),stat('Awaiting review',bo.review_pending),stat('Released deliveries (30d)',bo.delivered_30d),stat('Customer-accepted deliveries (30d)',bo.customer_accepted_30d),stat('Recorded current funded net',usd(bo.current_funded_net_cents)),stat('Fresh model headroom (not spending permission)',usd(bo.fresh_model_headroom_cents)),stat('Recorded frontier costs (30d)',usd(bo.frontier_cost_cents_30d)),stat('Model policy qualification',bo.model_policy_qualified?'Recorded':'Disabled / unqualified')),
     p('Current frontier route eligible for review: '+(bo.frontier_route_eligible_for_review?'yes; runtime gates still apply':'no')+'.'),
     h('h3',{},'Daily evidence history'),...(m.history?.length?m.history.map(o=>h('article',{class:'obj'},h('strong',{},o.observed_on),p('Reviewed gates '+o.snapshot.readiness.current_gates+' · current provider slots '+o.snapshot.workforce.reviewed_provider_daily_slots+' · available processor records '+o.snapshot.physical.processor_available_records_30d))):[p('No recorded daily observations yet.')])));
   }
   if(admin){
    const review=(x,isWork)=>{
     const n=note('Independent findings, evidence reference'),days=input({type:'number',min:1,max:isWork?7:30,step:1},'7'),slots=input({type:'number',min:1,max:x.requested_daily_slots||20,step:1},String(x.requested_daily_slots||1)),[ok,c]=check('I independently reviewed the source evidence and am not a manager of this enterprise. This is not a commercial release.');
     const send=decision=>()=>{if(!ok.checked)throw Error('Consent');return command(x.workspace_id,isWork?'review_workforce':'review_gate',{...(isWork?{kind:x.kind,subject_id:x.subject_id,slots:Number(slots.value)}:{gate:x.gate}),decision,days:Number(days.value),note:n.value.trim(),consent:true})};
     return h('article',{class:'obj'},h('h3',{},x.name+' · '+(isWork?x.kind:GATES[x.gate])),p(x.evidence_ref||x.proposal_note),isWork?field('Reviewed daily slots',slots):null,field('Validity days',days),field('Independent findings',n),c,h('div',{class:'row'},button('Accept internal review',send(isWork?'approved':'accepted')),button('Return for correction',send('returned'))));
    };
    parts.push(panel('Independent qualification queue',p('Platform reviewers cannot approve their own workspace or proposal.'),...admin.pending_gates.map(x=>review(x,false)),...admin.pending_workforce.map(x=>review(x,true)),admin.pending_gates.length+admin.pending_workforce.length===0?p('No pending independent reviews.'):null));
    parts.push(panel('Enterprise expansion intelligence',p('Observed 30-day demand; distinct reported contacts are not verified buyers. Ranked investigation opportunities only, not launch authorization. Last daily market snapshot: '+fmt(admin.last_market_observation)),
     ...(admin.markets.length?admin.markets.map(x=>h('article',{class:'obj'},h('h3',{},(SERVICE_LABELS[x.category]||x.category)+' · '+x.city+', '+x.state),p(x.requests+' inquiries · '+x.qualified+' qualified records · '+x.distinct_qualified_contacts+' distinct reported qualified contacts'),p(x.active_stores+' active storefronts · '+x.reviewed_supply_stores+' stores with current workforce review · '+x.uncovered_qualified+' uncovered qualified records · '+x.linked_bookings+' linked bookings'),p(x.recommendation))):[p('No observed demand sufficient to investigate.')])));
   }
   const refs=(data.buyer_referrals||[]).map(r=>{
    const token=input({type:'password',maxlength:200,autocomplete:'off',placeholder:'Private booking management token'}),[ok,c]=check('I authorize linking this actual booking to my selected referral for attribution and reconciliation. The private token is not stored by this link.');
    return h('article',{class:'obj'},h('h3',{},r.brand),p(r.linked?'Booking already linked':r.state),r.linked?null:h('div',{class:'stack'},p('Use only the private code from your own existing booking management link, not your password or payment information.'),field('Private booking code',token),c,button('Link my existing booking',async()=>{if(!ok.checked)throw Error('Consent');const value=token.value;token.value='';await db.rpc('nrs_ce_link',{p_referral:r.referral_id,p_booking_token:value,p_consent:true})})));
   });
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},'Commercial operating workspace'),p('Readiness, workforce, reconciliation and expansion evidence.')),button('Sign out',async()=>{await auth.signOut()})),status,
    h('div',{class:'row'},h('a',{href:'../../enterprise/portfolio/'},'Enterprise portfolio'),h('a',{href:'../demand/'},'Demand and referrals')),
    ...parts,panel('Link an actual referral booking',p('Optional buyer-authorized attribution; no booking or charge is created. The linked records are retained for commercial evidence and audit.'),...(refs.length?refs:[p('No eligible accepted referrals to link.')]))));
  }catch{if(g===generation)root.replaceChildren(panel('Commercial workspace unavailable',p('Check current session and deployment.'),button('Retry',async()=>{})))}
 }
 try{auth.consumeUrlSession()}catch{}await render();
}
if(typeof document!=='undefined')boot().catch(()=>{const el=document.querySelector('[data-commercial-engines]');if(el)el.textContent='Commercial workspace unavailable.'});
