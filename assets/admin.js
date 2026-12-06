// NiteRun Services control center: platform emergency stop, workspace pauses, runs and platform audit.
// Access is enforced by the database (nrs_admins + RLS); this page only renders what the server allows.
(function(){
 const root=document.querySelector('[data-admin]');if(!root)return;
 const {auth,db}=window.NRS;const BASE=location.pathname.replace(/admin\/?$/,'');
 function h(tag,attrs,...kids){const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v)}
  for(const k of kids.flat()){if(k==null||k===false)continue;el.append(k instanceof Node?k:document.createTextNode(String(k)))}return el}
 const fmt=t=>t?new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';
 const pill=(t,c)=>h('span',{class:'st '+c},t);
 const cls={succeeded:'st-live',failed:'st-bad',running:'st-dev',queued:'st-dev',cancelled:'st-plan',delivered:'st-live',producing:'st-dev',requested:'st-dev'};
 const msg=(t,kind)=>{const el=root.querySelector('.form-status');if(el){el.className='form-status '+kind;el.textContent=t}};
 async function render(){
  const user=await auth.user();if(!user){location.replace(BASE+'login/');return}
  const adm=await db.select('nrs_admins','user_id=eq.'+user.id+'&select=user_id');
  if(!adm.length){root.replaceChildren(h('div',{class:'app-loading'},h('h1',{},'Not authorized'),h('p',{},'The control center is for platform administrators.'),h('a',{class:'btn btn-primary',href:BASE+'app/'},'Go to your dashboard')));return}
  const [stores,offers,owners,buyers,tasks,pays,ctl,ws,runs,audit,defs,caps,apps,orders]=await Promise.all([db.select('nrs_storefronts','select=*&order=created_at.asc'),db.select('nrs_franchise_offers','select=*&order=created_at.desc&limit=10'),db.select('nrs_owner_applications','select=*&order=created_at.desc&limit=200'),db.select('nrs_buyer_requests','select=*&order=created_at.desc&limit=100'),db.select('nrs_tasks','select=*&order=created_at.desc&limit=60'),db.select('nrs_payment_events','select=*&order=received_at.desc&limit=30'),db.select('nrs_controls','id=eq.1&select=*'),db.select('nrs_workspaces','select=*&order=created_at.desc&limit=200'),
   db.select('nrs_workflow_runs','select=*&order=created_at.desc&limit=50'),db.select('nrs_audit_events','select=*&order=id.desc&limit=60'),db.select('nrs_service_definitions','select=id,name,availability,version'),
   db.select('nrs_capabilities','select=*&order=department.asc,id.asc'),db.select('nrs_partner_applications','select=*&order=created_at.desc&limit=100'),db.select('nrs_orders','select=id,workspace_id,item_id,client_name,status,created_at&order=created_at.desc&limit=50')]);
  const MAT=['planned','in_development','implemented','tested','commercially_available','independently_verified'];
  const capRow=c=>{const sel=h('select',{'aria-label':'Maturity for '+c.name},...MAT.map(m=>h('option',{value:m,selected:m===c.maturity},m.replace(/_/g,' '))));const evd=h('input',{type:'text',maxlength:400,placeholder:'Evidence','aria-label':'Evidence'});evd.value=c.evidence||'';
   return h('tr',{},h('td',{},c.name,h('div',{class:'muted small'},c.department)),h('td',{},sel),h('td',{},evd),h('td',{},h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:async()=>{try{await db.rpc('nrs_admin_set_capability',{p_id:c.id,p_maturity:sel.value,p_evidence:evd.value});render()}catch(e){msg(e.message,'error')}}},'Save')))};
  const c=ctl[0];const on=c.global_execution_enabled;
  const reason=h('input',{type:'text',maxlength:300,placeholder:'Reason (required)','aria-label':'Reason'});
  const sw=h('button',{class:on?'btn btn-danger':'btn btn-primary',type:'button'},on?'EMERGENCY STOP: halt all execution':'Re-enable execution');
  sw.addEventListener('click',async()=>{
   if(reason.value.trim().length<4){msg('Enter a reason first.','error');reason.focus();return}
   if(!sw.dataset.armed){sw.dataset.armed='1';sw.textContent='Click again to confirm';setTimeout(()=>{delete sw.dataset.armed;sw.textContent=on?'EMERGENCY STOP: halt all execution':'Re-enable execution'},5000);return}
   try{await db.rpc('nrs_admin_set_global',{p_enabled:!on,p_reason:reason.value.trim()});render()}catch(e){msg(e.message,'error')}
  });
  const pause=w=>h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:async()=>{try{await db.rpc('nrs_set_workspace_paused',{p_workspace:w.id,p_paused:!w.paused,p_reason:'Admin control center'});render()}catch(e){msg(e.message,'error')}}},w.paused?'Resume':'Pause');
  const counts={};for(const r of runs)counts[r.state]=(counts[r.state]||0)+1;
  root.replaceChildren(h('div',{class:'admin-wrap wrap'},
   h('div',{class:'page-head'},h('h1',{},'Control center'),h('a',{class:'btn btn-primary btn-sm',href:BASE+'admin/growth/'},'Growth & market density'),h('p',{class:'muted'},'Signed in as ',user.email||'',' · ',h('a',{href:BASE+'app/'},'Your dashboard'))),
   h('section',{class:'panel '+(on?'':'panel-bad')},h('h2',{},'Global execution'),h('p',{},'Status: ',on?pill('Running','st-live'):pill('STOPPED','st-bad'),c.reason?' · '+c.reason:'',' · updated ',fmt(c.updated_at)),
    h('div',{class:'row'},reason,sw),h('div',{class:'form-status',role:'status','aria-live':'polite'})),
   h('section',{class:'panel'},h('h2',{},'Business model registry'),h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},h('th',{},'Service'),h('th',{},'Version'),h('th',{},'Availability'))),
    h('tbody',{},...defs.map(d=>h('tr',{},h('td',{},d.name),h('td',{},'v'+d.version),h('td',{},pill(d.availability.replace('_',' '),d.availability==='staging_pilot'?'st-live':d.availability==='planned'?'st-plan':'st-dev')))))))),
   h('section',{class:'panel'},h('h2',{},'Capability maturity'),h('p',{class:'muted'},'Commercially available and independently verified require written evidence. Every change is audited.'),h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Capability','Maturity','Evidence',''].map(t=>h('th',{},t)))),h('tbody',{},...caps.map(capRow))))),
   h('section',{class:'panel'},h('h2',{},'Partner applications (',String(apps.length),')'),apps.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Company','Offer','Commission','Contact','Status'].map(t=>h('th',{},t)))),
    h('tbody',{},...apps.map(a=>h('tr',{},h('td',{},a.company,h('div',{class:'muted small'},a.website)),h('td',{class:'wrapcell'},a.offer),h('td',{},a.proposed_commission),h('td',{},a.contact_email),h('td',{},pill(a.status,'st-dev'))))))):h('p',{class:'empty'},'No applications yet.')),
   h('section',{class:'panel'},h('h2',{},'Service companies (',String(stores.length),')'),h('p',{class:'muted'},'Card payments settle to the platform Stripe account, so turn them on only for companies NiteRun itself runs until Stripe Connect is set up.'),
    stores.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Company','Type','Area','Taking bookings','Card payments',''].map(t=>h('th',{},t)))),
     h('tbody',{},...stores.map(f=>h('tr',{},h('td',{},f.brand,h('div',{class:'muted small'},f.slug)),h('td',{},f.enterprise_type),h('td',{},f.city+', '+f.state),h('td',{},f.active?'yes':'no'),
      h('td',{},f.card_payments?pill('on','st-live'):pill('off','st-plan')),h('td',{},h('button',{class:'linklike',type:'button',onclick:async()=>{try{await db.rpc('nrs_admin_set_card_payments',{p_workspace:f.workspace_id,p_on:!f.card_payments});render()}catch(e){msg(e.message,'error')}}},f.card_payments?'Turn off':'Turn on')))))))
    :h('p',{class:'empty'},'No service companies yet.')),
   ownerSection(offers,owners),
   h('section',{class:'panel'},h('h2',{},'Buyer requests (',String(buyers.length),')'),h('p',{class:'muted'},'Approve only real, specific purchasing requests. Approved requests are shown to operators without contact details.'),
    buyers.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Received','Company','Need','Budget','Status',''].map(t=>h('th',{},t)))),
     h('tbody',{},...buyers.map(b=>h('tr',{},h('td',{},fmt(b.created_at)),h('td',{},b.company,h('div',{class:'muted small'},b.contact_name+' · '+b.contact_email)),h('td',{class:'wrapcell'},b.category+': '+b.description),
      h('td',{},b.budget_text||'—'),h('td',{},pill(b.status,b.status==='approved'?'st-live':'st-dev')),
      h('td',{},...['approved','declined','matched','fulfilled'].filter(x=>x!==b.status).map(x=>h('button',{class:'linklike',type:'button',onclick:async()=>{try{await db.rpc('nrs_admin_review_buyer_request',{p_request:b.id,p_status:x});render()}catch(e){msg(e.message,'error')}}},x))))))))
    :h('p',{class:'empty'},'No buyer requests yet.')),
   h('section',{class:'panel'},h('h2',{},'AI executive tasks'),tasks.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Business','Task','Status','Attempts','Error'].map(t=>h('th',{},t)))),
    h('tbody',{},...tasks.map(t=>{const w=ws.find(x=>x.id===t.workspace_id);return h('tr',{},h('td',{},fmt(t.created_at)),h('td',{},w?w.name:'—'),h('td',{},t.title),h('td',{},pill(t.status,cls[t.status]||(t.status==='open'?'st-dev':'st-plan'))),h('td',{},t.attempts+'/'+t.max_attempts),h('td',{class:'wrapcell'},t.error||''))}))))
    :h('p',{class:'empty'},'No tasks yet.')),
   h('section',{class:'panel'},h('h2',{},'Payment events (Stripe webhook)'),pays.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Received','Event','Type','Mode','Outcome'].map(t=>h('th',{},t)))),
    h('tbody',{},...pays.map(p=>h('tr',{},h('td',{},fmt(p.received_at)),h('td',{},h('code',{},p.event_id)),h('td',{},p.type),h('td',{},p.livemode?pill('live','st-bad'):pill('test','st-plan')),h('td',{},p.outcome||'—'))))))
    :h('p',{class:'empty'},'No payment events received yet.')),
   h('section',{class:'panel'},h('h2',{},'Recent production orders'),orders.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Business','Item','Client','Status'].map(t=>h('th',{},t)))),
    h('tbody',{},...orders.map(o=>{const w=ws.find(x=>x.id===o.workspace_id);return h('tr',{},h('td',{},fmt(o.created_at)),h('td',{},w?w.name:'—'),h('td',{},o.item_id),h('td',{},o.client_name),h('td',{},pill(o.status,cls[o.status]||'st-plan')))})))):h('p',{class:'empty'},'No orders yet.')),
   h('section',{class:'panel'},h('h2',{},'Workspaces (',String(ws.length),')'),ws.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Name','Created','State',''].map(t=>h('th',{},t)))),
    h('tbody',{},...ws.map(w=>h('tr',{},h('td',{},w.name),h('td',{},fmt(w.created_at)),h('td',{},w.paused?pill('paused','st-dev'):pill('active','st-live')),h('td',{},pause(w))))))):h('p',{class:'empty'},'No workspaces yet.')),
   h('section',{class:'panel'},h('h2',{},'Recent runs'),h('p',{class:'muted'},Object.entries(counts).map(([k,v])=>k+': '+v).join(' · ')||'none'),
    runs.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Workspace','State','Attempts','Summary / error'].map(t=>h('th',{},t)))),
     h('tbody',{},...runs.map(r=>{const w=ws.find(x=>x.id===r.workspace_id);const sm=r.summary||{};return h('tr',{},h('td',{},fmt(r.created_at)),h('td',{},w?w.name:r.workspace_id.slice(0,8)),h('td',{},pill(r.state,cls[r.state]||'st-plan')),h('td',{},r.attempts+'/'+r.max_attempts),
      h('td',{class:'wrapcell'},r.state==='succeeded'?`${sm.kept??0} kept · ${sm.verified??0} verified · ${sm.approvals_created??0} drafts`:(r.error||'')))})))):h('p',{class:'empty'},'No runs yet.')),
   h('section',{class:'panel'},h('h2',{},'Audit log'),h('ol',{class:'timeline'},...audit.map(e=>{const w=ws.find(x=>x.id===e.workspace_id);return h('li',{},h('div',{class:'tl-head'},h('strong',{},e.event),h('time',{},fmt(e.created_at))),
    h('p',{class:'muted small'},(w?w.name:'platform')+' · '+e.actor_type+(e.reason?' · '+e.reason:'')))})))));
 }

 function ownerSection(offers,owners){
  const active=offers.find(o=>o.active);
  const v={version:'',attorney:'',cleared:new Date().toISOString().slice(0,10),initial:'',monthly:'',royalty:'0',wait:'14',summary:''};
  const i=(k,a={})=>{const el=h('input',a);el.value=v[k];el.addEventListener('input',()=>v[k]=el.value);return el};
  const pdf=h('input',{type:'file',accept:'application/pdf','aria-label':'Disclosure document PDF'});
  const st=h('div',{class:'form-status',role:'status','aria-live':'polite'});
  const save=h('button',{class:'btn btn-primary btn-sm',type:'button',onclick:async()=>{
   if(!pdf.files[0]){st.className='form-status error';st.textContent='Attach the attorney-cleared disclosure document (PDF).';return}
   if(v.version.trim().length<1||v.attorney.trim().length<2){st.className='form-status error';st.textContent='Enter the version and the attorney or firm that cleared it.';return}
   save.disabled=true;st.className='form-status pending';st.textContent='Saving…';
   try{const id=await db.rpc('nrs_admin_set_offer',{p_version:v.version,p_attorney:v.attorney,p_cleared_on:v.cleared,p_initial:Math.round(Number(v.initial||0)*100),p_monthly:Math.round(Number(v.monthly||0)*100),
     p_royalty:Number(v.royalty||0),p_wait_days:Number(v.wait||14),p_summary:v.summary,p_active:true});
    const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result));r.onerror=rej;r.readAsDataURL(pdf.files[0])});
    const s=await auth.session();const r=await fetch(window.NRS.config.ops,{method:'POST',headers:{'content-type':'application/json',apikey:window.NRS.config.key,authorization:'Bearer '+(s?s.access_token:'')},
     body:JSON.stringify({action:'owner_fdd_upload',offer_id:id,data})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Upload failed');render()}
   catch(e){save.disabled=false;st.className='form-status error';st.textContent=e.message}}},'Save offer and upload document');
  const appAct=(a,action)=>async()=>{try{const t=await db.rpc('nrs_admin_owner_app',{p_app:a.id,p_action:action});
   if(t){const url=location.origin+BASE+'own/disclosure/?t='+t;try{await navigator.clipboard.writeText(url)}catch{}prompt('Disclosure link for '+a.name+' (copied if your browser allows). Send it to them:',url)}render()}catch(e){msg(e.message,'error')}};
  return h('section',{class:'panel'},h('h2',{},'Owner buy-in (franchise)'),
   active?h('p',{},'Active offer: version ',h('b',{},active.version),' · cleared by ',active.attorney,' on ',active.cleared_on,' · document ',active.fdd_path?pill('uploaded','st-live'):pill('missing','st-bad'),
    ' · fees ',(active.initial_fee_cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'}),' + ',(active.monthly_fee_cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'}),'/mo · wait ',String(active.wait_days),' days')
    :h('p',{class:'muted'},'No active offer. Applications are collected; nobody can receive a disclosure document or pay until an offer with its document is saved here.'),
   h('details',{},h('summary',{class:'linklike'},active?'Replace the offer':'Set up the offer'),h('div',{class:'stack mt'},
    h('div',{class:'row'},h('label',{},'Version ',i('version',{maxlength:40,placeholder:'2026-12'})),h('label',{},'Cleared by ',i('attorney',{maxlength:160,placeholder:'Attorney or firm'})),h('label',{},'On ',i('cleared',{type:'date'}))),
    h('div',{class:'row'},h('label',{},'Initial fee $ ',i('initial',{type:'number',min:0})),h('label',{},'Monthly fee $ ',i('monthly',{type:'number',min:0})),h('label',{},'Royalty % ',i('royalty',{type:'number',min:0,max:50,step:'0.1'})),h('label',{},'Wait days ',i('wait',{type:'number',min:14}))),
    h('label',{},'Summary shown on /own/ ',i('summary',{maxlength:2000})),h('label',{},'Disclosure document (PDF) ',pdf),save,st)),
   owners.length?h('div',{class:'table-wrap mt'},h('table',{},h('thead',{},h('tr',{},...['Applied','Applicant','Market','Status','Receipt / eligible',''].map(t=>h('th',{},t)))),
    h('tbody',{},...owners.map(a=>h('tr',{},h('td',{},fmt(a.created_at)),h('td',{},a.name,h('div',{class:'muted small'},a.email+(a.phone?' · '+a.phone:''))),h('td',{},a.city+', '+a.state+' · '+a.enterprise_type,h('div',{class:'muted small'},a.capital_range||'')),
     h('td',{},pill(a.status.replace('_',' '),a.status==='signed'?'st-live':a.status==='declined'?'st-plan':'st-dev')),h('td',{class:'small'},a.fdd_received_at?fmt(a.fdd_received_at)+' → '+fmt(a.eligible_at):'—'),
     h('td',{},h('span',{class:'row-actions'},['applied','disclosure_sent'].includes(a.status)?h('button',{class:'linklike',type:'button',onclick:appAct(a,'send_disclosure')},a.status==='applied'?'Send disclosure':'New link'):null,
      a.status==='disclosure_received'?h('button',{class:'linklike',type:'button',onclick:appAct(a,'approve')},'Approve'):null,
      !['signed','declined'].includes(a.status)?h('button',{class:'linklike',type:'button',onclick:appAct(a,'decline')},'Decline'):null)))))))
   :h('p',{class:'empty'},'No owner applications yet.'))}
 render().catch(e=>root.replaceChildren(h('div',{class:'app-loading'},h('p',{},'Could not load: '+e.message))));
})();
