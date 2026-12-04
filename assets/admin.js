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
 const cls={succeeded:'st-live',failed:'st-bad',running:'st-dev',queued:'st-dev',cancelled:'st-plan'};
 const msg=(t,kind)=>{const el=root.querySelector('.form-status');if(el){el.className='form-status '+kind;el.textContent=t}};
 async function render(){
  const user=await auth.user();if(!user){location.replace(BASE+'login/');return}
  const adm=await db.select('nrs_admins','user_id=eq.'+user.id+'&select=user_id');
  if(!adm.length){root.replaceChildren(h('div',{class:'app-loading'},h('h1',{},'Not authorized'),h('p',{},'The control center is for platform administrators.'),h('a',{class:'btn btn-primary',href:BASE+'app/'},'Go to your dashboard')));return}
  const [ctl,ws,runs,audit,defs]=await Promise.all([db.select('nrs_controls','id=eq.1&select=*'),db.select('nrs_workspaces','select=*&order=created_at.desc&limit=200'),
   db.select('nrs_workflow_runs','select=*&order=created_at.desc&limit=50'),db.select('nrs_audit_events','select=*&order=id.desc&limit=60'),db.select('nrs_service_definitions','select=id,name,availability,version')]);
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
   h('div',{class:'page-head'},h('h1',{},'Control center'),h('p',{class:'muted'},'Signed in as ',user.email||'',' · ',h('a',{href:BASE+'app/'},'Your dashboard'))),
   h('section',{class:'panel '+(on?'':'panel-bad')},h('h2',{},'Global execution'),h('p',{},'Status: ',on?pill('Running','st-live'):pill('STOPPED','st-bad'),c.reason?' · '+c.reason:'',' · updated ',fmt(c.updated_at)),
    h('div',{class:'row'},reason,sw),h('div',{class:'form-status',role:'status','aria-live':'polite'})),
   h('section',{class:'panel'},h('h2',{},'Service registry'),h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},h('th',{},'Service'),h('th',{},'Version'),h('th',{},'Availability'))),
    h('tbody',{},...defs.map(d=>h('tr',{},h('td',{},d.name),h('td',{},'v'+d.version),h('td',{},pill(d.availability.replace('_',' '),d.availability==='staging_pilot'?'st-live':d.availability==='planned'?'st-plan':'st-dev')))))))),
   h('section',{class:'panel'},h('h2',{},'Workspaces (',String(ws.length),')'),ws.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Name','Created','State',''].map(t=>h('th',{},t)))),
    h('tbody',{},...ws.map(w=>h('tr',{},h('td',{},w.name),h('td',{},fmt(w.created_at)),h('td',{},w.paused?pill('paused','st-dev'):pill('active','st-live')),h('td',{},pause(w))))))):h('p',{class:'empty'},'No workspaces yet.')),
   h('section',{class:'panel'},h('h2',{},'Recent runs'),h('p',{class:'muted'},Object.entries(counts).map(([k,v])=>k+': '+v).join(' · ')||'none'),
    runs.length?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...['Created','Workspace','State','Attempts','Summary / error'].map(t=>h('th',{},t)))),
     h('tbody',{},...runs.map(r=>{const w=ws.find(x=>x.id===r.workspace_id);const sm=r.summary||{};return h('tr',{},h('td',{},fmt(r.created_at)),h('td',{},w?w.name:r.workspace_id.slice(0,8)),h('td',{},pill(r.state,cls[r.state]||'st-plan')),h('td',{},r.attempts+'/'+r.max_attempts),
      h('td',{class:'wrapcell'},r.state==='succeeded'?`${sm.kept??0} kept · ${sm.verified??0} verified · ${sm.approvals_created??0} drafts`:(r.error||'')))})))):h('p',{class:'empty'},'No runs yet.')),
   h('section',{class:'panel'},h('h2',{},'Audit log'),h('ol',{class:'timeline'},...audit.map(e=>{const w=ws.find(x=>x.id===e.workspace_id);return h('li',{},h('div',{class:'tl-head'},h('strong',{},e.event),h('time',{},fmt(e.created_at))),
    h('p',{class:'muted small'},(w?w.name:'platform')+' · '+e.actor_type+(e.reason?' · '+e.reason:'')))})))));
 }
 render().catch(e=>root.replaceChildren(h('div',{class:'app-loading'},h('p',{},'Could not load: '+e.message))));
})();
