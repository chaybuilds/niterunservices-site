// Private portfolio and versioned enterprise provisioning. No direct table writes or commerce.
export function scenario({price_cents,cost_cents,volume,acquisition_cents}){
 if(![price_cents,cost_cents,volume,acquisition_cents].every(Number.isSafeInteger)||price_cents<100||cost_cents<0||volume<1||volume>10000||acquisition_cents<0||Math.max(price_cents,cost_cents,acquisition_cents)>10000000)throw Error('Invalid planning values');
 return {revenue:price_cents*volume,contribution:(price_cents-cost_cents)*volume-acquisition_cents};
}
import {isAIUnit} from './ai-native-intelligence.mjs';
export function unitHref(unit){
 const id=unit.workspace_id;if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw Error('Invalid workspace ID');
 if(isAIUnit(unit.package_id))return '../intelligence/?workspace='+encodeURIComponent(id);
 return '../../app/?workspace='+encodeURIComponent(id)+'#'+(unit.package_id==='business_ops'?'business-ops':unit.package_id?'ops/storefront':'overview');
}
const USD=n=>Number(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const parseCents=s=>{if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(String(s).trim()))throw Error('Use a valid USD amount.');return Math.round(Number(s)*100)};
async function start(){
 const root=document.querySelector('[data-enterprise-portfolio]');if(!root)return;
 const {auth,db}=window.NRS;
 const h=(tag,attrs,...children)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else if(k==='checked'||k==='disabled'||k==='selected')el[k]=!!v;else el.setAttribute(k,v===true?'':String(v))}for(const c of children.flat()){if(c==null||c===false)continue;el.append(c instanceof Node?c:document.createTextNode(String(c)))}return el};
 const p=(s,c='muted')=>h('p',{class:c},s),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x);
 const input=(a,v='')=>{const el=h('input',a);el.value=v;return el};
 const textarea=(a,v='')=>{const el=h('textarea',a);el.value=v;return el};
 const field=(t,el)=>h('label',{class:'field'},h('span',{},t),el);
 const states='AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
 const fmt=t=>t?new Date(t).toLocaleString():'No scheduled observation yet';
 const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
 let busy=false,revision=0,requestKey=null,fingerprint=null;
 const action=(label,fn,cls='btn btn-outline-dark btn-sm',refresh=true)=>h('button',{type:'button',class:cls,onclick:async()=>{if(busy)return;busy=true;status.textContent='';try{await fn();if(refresh)await render()}catch(e){status.textContent=e?.message||'Request not completed. Check access and inputs.'}finally{busy=false}}},label);
 const command=(id,a,payload)=>db.rpc('nrs_ep_command',{p_workspace:id,p_action:a,p_payload:payload});
 const {turnoverScenario}=await import('./demand-allocation.mjs');
 function turnoverPlanner(){
  const fields=[['window_minutes','Checkout to check-in window (minutes)',300],['clean_minutes','Cleaning (minutes)',120],['laundry_minutes','Laundry (minutes)',60],['replenish_minutes','Inspection and restock (minutes)',30],['travel_minutes','Travel (minutes)',30],['buffer_minutes','Contingency (minutes)',30],['workers','Workers',1],['hourly_cents','Labor per worker-hour (cents)',2500],['other_cents','Other direct costs (cents)',2500],['price_cents','Proposed turnover price (cents)',19900]];
  const controls=fields.map(([key,label,v])=>[key,label,input({type:'number',step:1,min:0},String(v))]),output=p('');
  function calculate(){try{const r=turnoverScenario(Object.fromEntries(controls.map(([k,,el])=>[k,Number(el.value)])));output.textContent=(r.fits_window?'Fits assumed window. ':'Exceeds assumed window. ')+r.elapsed_minutes+' minutes planned · '+r.remaining_minutes+' minutes remaining · direct cost '+USD(r.direct_cost_cents)+' · contribution '+USD(r.planned_contribution_cents)+'.';}catch{output.textContent='Enter valid nonnegative integer inputs.'}}
  controls.forEach(([, ,el])=>el.addEventListener('input',calculate));calculate();
  return h('details',{},h('summary',{},'Rental turnover capacity & cost planner'),p('Conservative sequential estimate, not a provider commitment. Time includes travel and contingency; verify actual access, laundry, staffing and guest deadline. No booking or price change occurs here.'),h('div',{class:'grid2'},...controls.map(([,label,el])=>field(label,el))),output);
 }

 async function render(){
  const generation=++revision;
  try{
   const user=await auth.user();if(generation!==revision)return;
   if(!user){root.replaceChildren(h('div',{class:'auth-wrap'},h('div',{class:'auth-card'},h('h1',{},'Start your enterprise'),p('Choose a business model and create a free private operating workspace. Commercial activation is separate. No payment, purchase, franchise agreement or earnings promise.'),h('div',{class:'stack'},h('a',{class:'btn btn-primary btn-block',href:'../../signup/?portfolio=1'},'Create account'),h('a',{class:'btn btn-outline-dark btn-block',href:'../../login/?portfolio=1'},'Sign in')))));return;}
   const [packages,snap,admins]=await Promise.all([db.select('nrs_ep_packages','select=*&order=name.asc,version.desc'),db.rpc('nrs_ep_snapshot',{}),db.select('nrs_admins','user_id=eq.'+encodeURIComponent(user.id)+'&select=user_id')]);
   if(generation!==revision)return;
   const latest=packages.filter((b,i)=>packages.findIndex(a=>a.id===b.id)===i),workspaces=snap.workspaces||[];
   const pkg=h('select',{},...latest.map(x=>h('option',{value:x.id},x.name))),brand=input({maxlength:80,required:true,placeholder:'Your business name'}),city=input({maxlength:80,required:true,placeholder:'City or home office'}),state=h('select',{},...states.map(s=>h('option',{value:s,selected:s==='NC'},s))),consent=h('input',{type:'checkbox'});
   const chosen=p('');const update=()=>{const x=latest.find(a=>a.id===pkg.value);chosen.textContent=x?x.description+' '+(x.market_scope==='national'?'Remote market.':'Local market.')+' '+x.qualification_note:''};pkg.addEventListener('change',update);update();
   const create=action('Create private enterprise',async()=>{
    if(!consent.checked||brand.value.trim().length<2||city.value.trim().length<2)throw Error('Provide a name, market and explicit private-workspace consent.');
    const x=latest.find(a=>a.id===pkg.value);if(!x)throw Error('Choose a model.');
    const body={p_package:x.id,p_version:x.version,p_brand:brand.value.trim(),p_city:city.value.trim(),p_state:state.value};
    const f=JSON.stringify(body);if(f!==fingerprint||!requestKey){requestKey=crypto.randomUUID();fingerprint=f;}
    await db.rpc('nrs_ep_provision',{p_request:requestKey,...body});requestKey=null;fingerprint=null;
   },'btn btn-primary');
   const createPanel=panel('Start another enterprise',p('Existing account capacity: '+snap.created_count+' / '+snap.workspace_limit+' created workspaces. Model templates are private setup packages, not businesses for sale.'),
    ...(snap.created_count>=snap.workspace_limit?[p('Workspace limit reached. Continue with your existing businesses.')]:[field('Operating model',pkg),chosen,field('Business name',brand),h('div',{class:'grid2'},field('City or home office',city),field('State',state)),h('label',{class:'consent'},consent,h('span',{},'I understand this creates a private workspace only. It does not register a legal entity, buy a business, enable bookings or grant commercial permissions.')),create]));
   const unitCard=u=>{
    if(!u.package_id)return h('article',{class:'obj'},h('h3',{},u.name),p('Existing workspace · '+u.role),h('a',{class:'btn btn-outline-dark btn-sm',href:unitHref(u)},'Open workspace'));
    const template=packages.find(x=>x.id===u.package_id&&x.version===u.package_version),i=u.intelligence;
    if(!i)return h('article',{class:'obj'},h('h3',{},u.name),p('Private enterprise · '+u.role+' · manager access required.'));
    const editable=u.review_state!=='review_requested',items=(u.setup||[]).map(x=>{
     const note=textarea({rows:2,maxlength:500,placeholder:'Record evidence reference, not confidential documents'},x.evidence_note||'');
     return h('article',{class:'obj'},h('div',{class:'row'},h('h4',{},x.label),h('span',{class:'st '+(x.recorded_at?'st-live':'st-dev')},x.recorded_at?'Evidence recorded':'To do')),p(x.guidance),
     editable?h('div',{class:'stack'},field('Evidence reference / finding',note),action('Save evidence',()=>command(u.workspace_id,'record_setup',{item_key:x.item_key,note:note.value.trim()}))):p(x.evidence_note));
    });
    const price=input({type:'number',min:1,step:'0.01'},String(u.planned_price_cents/100)),cost=input({type:'number',min:0,step:'0.01'},String(u.planned_cost_cents/100)),volume=input({type:'number',min:1,max:10000,step:1},String(u.planned_volume)),cac=input({type:'number',min:0,step:'0.01'},String(u.planned_acquisition_cents/100));
    const projection=p('');const values=()=>({price_cents:parseCents(price.value),cost_cents:parseCents(cost.value),volume:Number(volume.value),acquisition_cents:parseCents(cac.value)});
    function calculate(){try{const e=scenario(values());projection.textContent='Planned monthly revenue '+USD(e.revenue)+' · planned contribution '+USD(e.contribution)+' before fixed overhead and taxes.'}catch{projection.textContent='Enter valid assumptions.'}}
    for(const el of [price,cost,volume,cac])el.addEventListener('input',calculate);calculate();
    const note=textarea({rows:2,maxlength:500,placeholder:'Summary and evidence for the independent reviewer'}),ok=h('input',{type:'checkbox'});
    return h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},u.name),h('span',{class:'st st-dev'},u.review_state.replaceAll('_',' '))),p((template?.name||u.package_id)+' · '+(template?.market_scope==='national'?'Remote market':u.city+', '+u.state)),
     p('Commercial hold: no public bookings, checkout, legacy executive grants or customer model execution. Internal review does not release this hold.'),
     h('a',{class:'btn btn-outline-dark btn-sm',href:unitHref(u)},isAIUnit(u.package_id)?'Open AI intelligence workspace':u.package_id==='business_ops'?'Open managed operations':'Configure private storefront and services'),
     h('a',{class:'btn btn-outline-dark btn-sm',href:'../../client/demand/?workspace='+encodeURIComponent(u.workspace_id)},'Demand and capacity workspace'),
     h('a',{class:'btn btn-outline-dark btn-sm',href:'../../client/commercial/?workspace='+encodeURIComponent(u.workspace_id)},'Commercial readiness and workforce'),
     h('div',{class:'grid2'},h('div',{class:'obj'},h('strong',{},i.setup_recorded+' / '+i.setup_total),p('Owner evidence records')),h('div',{class:'obj'},h('strong',{},i.next_step),p('Recommended next step')),h('div',{class:'obj'},h('strong',{},i.demand_90d==null?'Insufficient cohort':String(i.demand_90d)),p('Open network requests, last 90 days (aggregate only)')),h('div',{class:'obj'},h('strong',{},i.qualified_90d==null?'Insufficient cohort':String(i.qualified_90d)),p('Qualified network requests; not assigned customers'))),
     p('Private internal observations: '+i.observed_prospect_records+' prospect records · '+i.internally_accepted_tasks+' internally accepted work items. Last scheduled observation: '+fmt(u.last_observation_at)),
     h('details',{},h('summary',{},'Model workflows and planning economics'),...((template?.workflow_manifest||[]).map(w=>p(w))),p('Assumptions only; use realistic direct costs and reserves. No earnings promise.'),
      h('div',{class:'grid2'},field('Price per service unit (USD)',price),field('Direct cost per unit (USD)',cost),field('Monthly volume assumption',volume),field('Monthly acquisition cost (USD)',cac)),projection,editable?action('Save assumptions',()=>{const v=values();scenario(v);return command(u.workspace_id,'update_economics',v)}):null),
     u.package_id==='turnover'?turnoverPlanner():null,
     h('details',{},h('summary',{},'Readiness evidence ('+i.setup_recorded+'/'+i.setup_total+')'),...items),
     u.review_state==='review_requested'?action('Withdraw review request',()=>command(u.workspace_id,'withdraw_review',{})):u.review_state==='setup'?h('details',{},h('summary',{},'Request independent internal review'),field('Review summary',note),h('label',{class:'consent'},ok,h('span',{},'I recorded truthful evidence and request internal qualification review only.')),action('Submit review request',()=>command(u.workspace_id,'request_review',{note:note.value.trim(),consent:ok.checked}))):p('Internal review recorded. Commercial launch still requires separate qualification.'),
     u.review_note?p('Review note: '+u.review_note):null);
   };
   let reviewPanel=null;
   if(admins.length){
    const queue=await db.rpc('nrs_ep_review_queue',{});if(generation!==revision)return;
    reviewPanel=panel('Platform internal review queue',p('Independent review evaluates evidence; never grants commercial release.'),...queue.map(r=>{
     const note=textarea({rows:3,maxlength:500,placeholder:'Independent assessment'});
     return h('article',{class:'obj'},h('h3',{},r.name),p(r.package_id+' · '+r.city+', '+r.state),p(r.review_note),...r.setup.map(x=>p(x.label+': '+x.evidence_note)),field('Independent review note',note),h('div',{class:'row'},action('Record internal review',()=>command(r.workspace_id,'review_internal',{note:note.value.trim()})),action('Return for correction',()=>command(r.workspace_id,'return_review',{note:note.value.trim()}))));
    }),queue.length?null:p('No pending independent reviews.'));
   }
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},'Enterprise portfolio'),p('Start a private operating unit from day one.')),action('Sign out',async()=>{await auth.signOut()},'btn btn-outline-dark btn-sm')),
    status,h('a',{class:'btn btn-outline-dark btn-sm',href:'../../client/demand/'},'Shared demand & referral workspace'),h('a',{class:'btn btn-outline-dark btn-sm',href:'../../client/commercial/'},'Commercial operating workspace'),h('a',{class:'btn btn-outline-dark btn-sm',href:'../evidence/'},'Research, delivery and outcomes'),h('a',{class:'btn btn-outline-dark btn-sm',href:'../frontier/'},'Universal frontier intelligence'),createPanel,panel('Your businesses',...(workspaces.length?workspaces.map(unitCard):[p('No workspaces yet. Choose a model to start.')])),reviewPanel));
  }catch(e){if(generation===revision)root.replaceChildren(panel('Portfolio unavailable',p('Check your account and deployment configuration.'),action('Retry',async()=>{}),h('a',{href:'../../app/?legacy=1'},'Existing workspace')))}
 }
 try{auth.consumeUrlSession()}catch{}
 await render();
}
if(typeof document!=='undefined')start().catch(()=>{const el=document.querySelector('[data-enterprise-portfolio]');if(el)el.textContent='Portfolio unavailable.'});
