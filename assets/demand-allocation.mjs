// Customer-selected referrals. Private data stays in the original request; no contact sharing or automatic dispatch.
export function bookingHref(slug){
 if(typeof slug!=='string'||!/^[a-z0-9-]{3,40}$/.test(slug))return null;
 return slug==='coastal-cleaning'?'../../clean/':'../../book/?b='+encodeURIComponent(slug);
}
export function turnoverScenario({window_minutes,clean_minutes,laundry_minutes,replenish_minutes,travel_minutes,buffer_minutes,workers,hourly_cents,other_cents,price_cents}){
 const vals=[window_minutes,clean_minutes,laundry_minutes,replenish_minutes,travel_minutes,buffer_minutes,workers,hourly_cents,other_cents,price_cents];
 if(!vals.every(Number.isSafeInteger)||vals.some(n=>n<0)||window_minutes<1||window_minutes>1440||workers<1||workers>10||price_cents<100||[clean_minutes,laundry_minutes,replenish_minutes,travel_minutes,buffer_minutes].some(n=>n>1440)||[hourly_cents,other_cents,price_cents].some(n=>n>10000000))throw Error('Invalid planning inputs');
 // Conservative sequential plan: never assume overlapping laundry or reduced elapsed time from more workers.
 const elapsed=clean_minutes+laundry_minutes+replenish_minutes+travel_minutes+buffer_minutes;
 const labor=Math.ceil(elapsed*workers*hourly_cents/60);
 return {elapsed_minutes:elapsed,remaining_minutes:window_minutes-elapsed,fits_window:elapsed<=window_minutes,labor_cents:labor,direct_cost_cents:labor+other_cents,planned_contribution_cents:price_cents-labor-other_cents};
}
const fmt=t=>t?new Date(t).toLocaleString():'—';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
async function boot(){
 const root=document.querySelector('[data-demand-allocation]');if(!root)return;
 const {auth,db}=window.NRS,{SERVICE_LABELS}=await import('./growth-intelligence.mjs');
 const h=(tag,attrs,...children)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else if(['checked','disabled','selected'].includes(k))el[k]=!!v;else el.setAttribute(k,v===true?'':String(v))}for(const c of children.flat()){if(c==null||c===false)continue;el.append(c instanceof Node?c:document.createTextNode(String(c)))}return el};
 const p=(s,c='muted')=>h('p',{class:c},s),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x);
 const field=(label,el)=>h('label',{class:'field'},h('span',{},label),el);
 const input=(a,v='')=>{const el=h('input',a);el.value=v;return el};
 const note=(placeholder)=>h('textarea',{rows:2,maxlength:500,placeholder});
 const select=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 let busy=false,generation=0,workspaceId=null;
 const requested=new URLSearchParams(location.search).get('workspace');if(uuid(requested))workspaceId=requested;
 const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
 const command=(action,payload,workspace=null)=>db.rpc('nrs_da_command',{p_workspace:workspace,p_action:action,p_payload:payload});
 const button=(label,fn,cls='btn btn-outline-dark btn-sm',refresh=true)=>h('button',{type:'button',class:cls,onclick:async e=>{
  if(busy)return;const control=e.currentTarget;busy=true;control.disabled=true;status.textContent='';
  try{await fn();if(refresh)await render()}catch{status.textContent='Request not completed. Check your authorization, consent and current availability, then refresh.'}finally{busy=false;control.disabled=false}
 }},label);
 const consent=(label)=>{const x=h('input',{type:'checkbox'});return [x,h('label',{class:'consent'},x,h('span',{},label))]};
 async function render(){
  const g=++generation;
  try{
   const user=await auth.user();if(g!==generation)return;
   if(!user){root.replaceChildren(h('div',{class:'auth-wrap'},h('div',{class:'auth-card'},h('h1',{},'Demand & referral workspace'),p('Sign in with the confirmed email used on your service request. An original receipt code is also required. Existing operators may sign in to manage capacity.'),h('a',{class:'btn btn-primary btn-block',href:'../../login/?demand=1'},'Sign in'),h('a',{class:'btn btn-outline-dark btn-block',href:'../../signup/?demand=1'},'Create account'))));return}
   const first=await db.rpc('nrs_da_snapshot',{p_workspace:null});
   const workspaces=first.workspaces||[];
   if(workspaceId&&!workspaces.some(w=>w.id===workspaceId))workspaceId=null;
   if(!workspaceId&&workspaces.length)workspaceId=workspaces[0].id;
   const snapshot=workspaceId?await db.rpc('nrs_da_snapshot',{p_workspace:workspaceId}):first;if(g!==generation)return;
   const requestKey=input({placeholder:'Original request receipt UUID',maxlength:36,autocomplete:'off','aria-label':'Request receipt code'});
   const claim=button('Link my request',()=>{const k=requestKey.value.trim();if(!uuid(k))throw Error('Receipt required');return db.rpc('nrs_da_claim',{p_key:k})},'btn btn-primary btn-sm');
   const requests=(snapshot.buyer_requests||[]).map(d=>{
    const candidates=d.candidates||[],refs=d.referrals||[];
    const candidateCards=candidates.map(c=>{
     const [ok,check]=consent('I choose this business and allow it to see only the service type, city, state, ZIP, timing and cadence. No name, email, address or request text is shared. This is not a booking or charge.');
     return h('article',{class:'obj'},h('h4',{},c.brand),check,button('Request referral to this business',()=>{if(!ok.checked)throw Error('Consent required');return command('choose_enterprise',{request_id:d.id,workspace_id:c.workspace_id,consent:true})}));
    });
    const refCards=refs.map(r=>{
     const link=r.available&&r.state==='accepted'?bookingHref(r.slug):null,open=['offered','accepted'].includes(r.state);
     return h('article',{class:'obj'},h('h4',{},r.brand),p(r.state.replaceAll('_',' ')+' · expires '+fmt(r.expires_at)),p(r.available?'Current referral capacity confirmed by the recorded eligibility checks.':'This referral is not currently available; no booking is promised.'),
      link?h('a',{class:'btn btn-primary btn-sm',href:link},'Open business booking page'):null,
      open?button('Withdraw referral',()=>command('withdraw_referral',{referral_id:r.id})):null,
      r.state==='accepted'?h('div',{class:'row'},button('I contacted this business',()=>command('close_referral',{referral_id:r.id,outcome:'contacted'})),button('I did not contact this business',()=>command('close_referral',{referral_id:r.id,outcome:'not_contacted'}))):null);
    });
    return h('article',{class:'obj'},h('h3',{},SERVICE_LABELS[d.category]||d.category),p(d.city+', '+d.state+' · '+d.status),...refCards,...candidateCards,
     candidates.length?null:p('No available new shortlist at this time. Review, capacity or service qualification may still be pending.'));
   });
   const manager=snapshot.manager;
   let ownerPanel=null;
   if(manager){
    const pick=select(workspaces.map(w=>[w.id,w.name]));pick.value=workspaceId;pick.addEventListener('change',()=>{workspaceId=pick.value;render()});
    const slots=input({type:'number',min:1,max:20,step:1},'1'),evidence=note('Current availability and capacity evidence (no customer data)');
    const [ok,check]=consent('I verified actual provider availability and propose a maximum number of open referrals, not a guarantee of bookings.');
    const c=manager.capacity;
    const rows=(manager.referrals||[]).map(r=>h('article',{class:'obj'},h('h3',{},SERVICE_LABELS[r.category]||r.category),p(r.city+', '+r.region+' · ZIP '+r.zip+' · '+r.timing+' · '+r.cadence),p(r.state+' · expires '+fmt(r.expires_at)),p('No customer identity or contact details are provided.'),
     r.state==='offered'?h('div',{class:'row'},button('Accept referral',()=>command('accept_referral',{referral_id:r.id},workspaceId)),button('Decline referral',()=>command('decline_referral',{referral_id:r.id},workspaceId))):null));
    ownerPanel=panel('Enterprise capacity & referrals',field('Business',pick),manager.launch_held?p('Private enterprise launch hold: capacity can be proposed, but not approved for customer referrals.'):p('Only an independently approved, active storefront with eligible providers and matching service coverage can receive a referral.'),
     c?p('Recorded capacity: '+c.state+' · approved '+c.approved_slots+' / requested '+c.requested_slots+' · until '+fmt(c.approved_until)):p('No capacity proposal.'),
     c?.approval_note?p('Review: '+c.approval_note):null,
     c?.state==='approved'?p('Submitting a new proposal suspends current capacity until it is independently reviewed again.'):null,
     field('Maximum open referrals (1–20)',slots),field('Capacity evidence',evidence),check,button('Propose capacity for independent review',()=>command('propose_capacity',{slots:Number(slots.value),note:evidence.value.trim(),consent:ok.checked},workspaceId)),
     c?button('Pause allocation capacity',()=>command('pause_capacity',{},workspaceId)):null,
     h('h3',{},'Current consented referrals'),...(rows.length?rows:[p('No currently eligible referrals.')]),h('h3',{},'Observed referral outcomes'),p((manager.outcomes?.offered||0)+' referrals recorded · '+(manager.outcomes?.customer_reported_contacted||0)+' customer-reported contacts. Neither is a verified paid job.'));
   }
   const admin=snapshot.admin;let adminPanel=null;
   if(admin){
    const rows=(admin.capacities||[]).map(c=>{
     const slots=input({type:'number',min:1,max:c.requested_slots,step:1},String(c.requested_slots)),days=input({type:'number',min:1,max:7,step:1},'1'),evidence=note('Independent provider, coverage, compliance and availability evidence');
     const [ok,check]=consent('I independently reviewed service capacity, insurance, compliance and actual availability. This approves referrals only, not commercial launch or payment.');
     return h('article',{class:'obj'},h('h3',{},c.name),p(c.state+' · '+c.requested_slots+' requested slots'),p(c.proposal_note),
      c.launch_held?p('Commercial launch hold — not eligible for approval.'):c.own_proposal?p('Independent reviewer required.'):c.state==='pending'?h('div',{class:'stack'},field('Approved slots',slots),field('Approval days (1–7)',days),field('Independent review evidence',evidence),check,button('Approve current referral capacity',()=>command('approve_capacity',{slots:Number(slots.value),days:Number(days.value),note:evidence.value.trim(),consent:ok.checked},c.workspace_id))):null);
    });
    adminPanel=panel('Platform allocation intelligence',p('Current 30-day requests: '+(admin.totals?.requests_30d||0)+' · qualified: '+(admin.totals?.qualified_30d||0)+' · eligible open referrals: '+(admin.open_referrals||0)),
     p('Automatic evaluation is an internal observation, not a customer contact or booking.'),h('h3',{},'Independent capacity reviews'),...(rows.length?rows:[p('No capacity proposals.')]),
     h('h3',{},'Latest matching observations'),...((admin.decisions||[]).length?admin.decisions.map(d=>h('article',{class:'obj'},h('h4',{},(SERVICE_LABELS[d.category]||d.category)+' · '+d.city+', '+d.state),p('ZIP '+d.zip+' · '+d.eligible_count+' eligible shortlisted candidates · '+fmt(d.evaluated_at)),p(d.reason))):[p('No reviewed demand observations yet.')]));
   }
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},'Demand & referral workspace'),p('Verified request ownership, customer choice and independent capacity review.')),button('Sign out',async()=>{await auth.signOut()})),status,
    panel('My service requests',p('Use the receipt code shown when you submitted the request. Sign in using the same confirmed email. Matching is not consent to share; you choose a business separately.'),field('Original request receipt code',requestKey),claim,...(requests.length?requests:[p('No linked service requests.')]),h('a',{href:'../../#request'},'Submit a service request')),
    ownerPanel,adminPanel,h('a',{class:'btn btn-outline-dark btn-sm',href:'../commercial/'},'Commercial readiness or link an actual referral booking'),p('No payments, customer dispatch or automatic messages are initiated by this workspace.')));
  }catch{if(g===generation)root.replaceChildren(panel('Demand workspace unavailable',p('Check sign-in and deployment access.'),button('Retry',async()=>{})))}
 }
 try{auth.consumeUrlSession()}catch{}
 await render();
}
if(typeof document!=='undefined')boot().catch(()=>{const e=document.querySelector('[data-demand-allocation]');if(e)e.textContent='Demand workspace unavailable.'});
