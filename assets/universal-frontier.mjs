// Private frontier console. Status is observed, never a grant of authority.
const usd=n=>(Number(n||0)/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
async function boot(){
 const root=document.querySelector('[data-universal-frontier]');if(!root)return;
 const {auth,db}=window.NRS;
 const h=(tag,attrs,...kids)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,String(v))}for(const x of kids.flat()){if(x==null||x===false)continue;el.append(x instanceof Node?x:document.createTextNode(String(x)))}return el};
 const p=s=>h('p',{class:'muted'},s),panel=(t,...x)=>h('section',{class:'panel'},h('h2',{},t),...x),stat=(t,v)=>h('div',{class:'obj'},h('strong',{},v),p(t));
 let w=null,rev=0;const requested=new URLSearchParams(location.search).get('workspace');if(uuid(requested))w=requested;
 const button=(label,fn)=>h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:async e=>{e.currentTarget.disabled=true;try{await fn()}finally{e.currentTarget.disabled=false}}},label);
 async function render(){
  const g=++rev;
  try{
   if(!await auth.user()){root.replaceChildren(panel('Universal frontier intelligence',p('Sign in as an enterprise manager.'),h('a',{class:'btn btn-primary',href:'../../login/?portfolio=1'},'Sign in')));return}
   const first=await db.rpc('nrs_uf_snapshot',{w:null}),ws=first.workspaces||[];
   if(!ws.some(x=>x.id===w))w=ws[0]?.id||null;
   const data=w?await db.rpc('nrs_uf_snapshot',{w}):first;if(g!==rev)return;const d=data.detail;
   const pick=h('select',{},...ws.map(x=>h('option',{value:x.id},x.name)));pick.value=w||'';pick.addEventListener('change',()=>{w=pick.value;render()});
   const r=d?.route_plan;
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},'Universal frontier intelligence'),p('Shared gateway, council routing, funded compute and workforce evidence')),button('Refresh status',render)),
    h('div',{class:'row'},h('a',{href:'../portfolio/'},'Enterprise portfolio'),w?h('a',{href:'../../app/?workspace='+encodeURIComponent(w)+'#business-ops'},'Scoped contracts and tasks'):null,h('a',{href:'../evidence/'},'Research & outcomes')),
    panel('Gateway and model council',ws.length?h('label',{class:'field'},h('span',{},'Enterprise'),pick):p('No enterprise yet. Create a private unit to continue.'),
     p(d?.gateway_enabled?'Deployment policy currently enabled; per-task funding, provider qualification and consent still required.':'Paid frontier execution disabled. No customer funds can be used by this gateway.'),
     ...(data.catalog||[]).map(c=>h('article',{class:'obj'},h('strong',{},c.model+' · '+c.provider),p('Catalog candidate — not production-qualified. Observed '+new Date(c.observed_at).toLocaleDateString()),p('Advertised modalities: '+c.modalities.join(', ')),p('Reference prices: $'+c.input_microusd_per_token+' / $'+c.output_microusd_per_token+' per million input/output tokens, excluding possible surcharges.'))),
     p('Pilot supports bounded text drafts only. Advertised image/file capabilities do not imply implemented multimodal customer ingestion.')),
    panel('Intelligent model router',p(r?'Candidate route from current qualified endpoints: '+r.primary_model+' → '+r.critic_model:'No pair of qualified distinct-lab routes.'),r?p('Estimated reservation: '+usd(r.primary_reserve+r.critic_reserve)+'; observed qualification floor '+r.quality_floor_bps/100+'%. This is not permission to call the models.'):null,p('The council requires a draft and a separate critique. Agreement leads to human review, never automatic delivery.')),
    panel('Customer-funded compute',d?h('div',{class:'grid2'},stat('Qualified routes',d.qualified_routes),stat('Authorized periods',d.authorized_periods),stat('Fresh funded headroom (not bank cash)',usd(d.current_funded_headroom_cents)),stat('Recorded council cost, rounded up',usd(d.recorded_council_cost_cents)),stat('Queued jobs',d.queued_jobs),stat('Council attempts',d.council_runs),stat('Review-ready outcomes',d.review_ready),stat('Uncertain settlements',d.uncertain)):p('Select a workspace.'),
     p('The existing customer funding ledger reserves both calls atomically. Unknown liability freezes the period. Provider prices and funding snapshots do not establish net profit.')),
    panel('Persistent workforce receipts',...((d?.latest||[]).length?d.latest.map(x=>h('article',{class:'obj'},h('strong',{},x.state+' · '+x.job_id),p('Reserved '+usd(x.reserved_cents)+' · recorded cost '+usd(x.charged_cents)),p(x.reason||'Awaiting settlement'))):[p('No council dispatches yet.')]))));
  }catch{if(g===rev)root.replaceChildren(panel('Frontier workspace unavailable',p('Check current authorization and deployment.'),button('Retry',render),h('a',{href:'../portfolio/'},'Enterprise portfolio')))}
 }
 try{auth.consumeUrlSession()}catch{}await render();
}
if(typeof document!=='undefined')boot().catch(()=>{const el=document.querySelector('[data-universal-frontier]');if(el)el.textContent='Frontier workspace unavailable.'});
