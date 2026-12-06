// Platform-only market density board. No public customer data, automatic advertising or launch actions.
(async function(){
 const root=document.querySelector('[data-growth-admin]');if(!root)return;
 const {auth,db}=window.NRS;
 const {SERVICE_LABELS,SOURCE_LABELS,CHANNEL_ACTIONS,rankMarkets,operatingBlueprint}=await import('./growth-intelligence.mjs');
 const h=(tag,attrs,...kids)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v)}for(const x of kids.flat()){if(x==null||x===false)continue;el.append(x instanceof Node?x:document.createTextNode(String(x)))}return el};
 const fmt=t=>t?new Date(t).toLocaleString():'—';
 const label=(city,state)=>city.replace(/\b\w/g,c=>c.toUpperCase())+', '+state;
 const p=(t,c='muted')=>h('p',{class:c},t);
 const panel=(title,...kids)=>h('section',{class:'panel'},h('h2',{},title),...kids);
 const table=(headers,rows)=>h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},...headers.map(t=>h('th',{},t)))),h('tbody',{},...rows)));
 const cell=(v)=>h('td',{},v??'—');
 let generation=0;
 async function render(){
  const g=++generation;root.replaceChildren(p('Loading demand and coverage…'));
  try{
   const user=await auth.user();if(!user){location.replace('../../login/');return}
   const adm=await db.select('nrs_admins','user_id=eq.'+encodeURIComponent(user.id)+'&select=user_id');
   if(!adm.length){root.replaceChildren(h('h1',{},'Not authorized'),h('a',{class:'btn btn-primary',href:'../../app/'},'Your business'));return}
   const [snapshot,queue]=await Promise.all([db.rpc('nrs_growth_density',{}),db.select('nrs_service_demand','select=id,category,city,state,zip,request_text,contact_name,contact_email,timing,cadence,source,status,created_at,review_note&status=in.(submitted,qualified)&order=created_at.desc&limit=100')]);
   if(g!==generation)return;
   const markets=rankMarkets(snapshot.markets),channels=Array.isArray(snapshot.channels)?snapshot.channels:[];
   const zips=Array.isArray(snapshot.zips)?snapshot.zips:[];
   const blueprints=markets.map(r=>operatingBlueprint(r,zips));
   const total=k=>markets.reduce((sum,r)=>sum+Number(r[k]||0),0);
   const stat=(v,t)=>h('div',{class:'obj'},h('h2',{},v),p(t,'muted small'));
   const sourceRows=channels.map(c=>h('tr',{},cell(SOURCE_LABELS[c.source]||'Other'),cell(c.requests),cell(c.qualified)));
   const marketRows=markets.map(r=>h('tr',{},cell(h('strong',{},label(r.city,r.state)),),cell(SERVICE_LABELS[r.category]),cell(r.requests+' / '+r.qualified),cell(r.uncovered_requests+' / '+r.uncovered_qualified),cell(r.active_storefronts),cell(r.providers_with_current_docs+' / '+r.active_providers),cell(r.active_recurring_plans),cell(r.processor_paid_records+' / '+r.manually_collected_records),cell(h('div',{class:'wrapcell'},h('strong',{},r.recommendation),h('details',{},h('summary',{},'Evidence and blockers'),h('ul',{},...r.blockers.map(b=>h('li',{},b))))))));
   const reviewRow=r=>{
    const note=h('input',{type:'text',maxlength:500,placeholder:'Review evidence or reason (5+ characters)','aria-label':'Review reason for '+r.id});
    const state=h('select',{'aria-label':'Review disposition for '+r.id},...['qualified','closed','rejected'].map(s=>h('option',{value:s},s)));
    const save=h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:async()=>{
     if(note.value.trim().length<5){note.focus();return}
     save.disabled=true;try{const ok=await db.rpc('nrs_review_service_demand',{p_id:r.id,p_status:state.value,p_note:note.value.trim()});if(!ok)throw Error('Request has already been closed or changed.');await render()}catch(e){save.disabled=false;status.textContent='Review not saved. Refresh and try again.';}
    }},'Save review');
    const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
    return h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},SERVICE_LABELS[r.category]||r.category),p(label(r.city,r.state)+' · ZIP '+r.zip+' · '+fmt(r.created_at),'muted small')),h('span',{class:'st st-dev'},r.status)),
     p(r.request_text,''),p('Contact: '+r.contact_name+' · '+r.contact_email,'small'),p('Timing: '+r.timing+' · Cadence: '+r.cadence+' · Source: '+(SOURCE_LABELS[r.source]||'Other'),'small muted'),r.review_note?p('Review: '+r.review_note,'small'):null,
     h('div',{class:'grid2'},state,note),save,status);
   };
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},
    h('div',{class:'page-head'},h('h1',{},'Growth & market density'),p('30-day request and operating records · observed '+fmt(snapshot.observed_at)),h('a',{class:'btn btn-outline-dark btn-sm',href:'../'},'Control center'),' ',h('a',{class:'btn btn-outline-dark btn-sm',href:'../../client/demand/'},'Demand allocation'),' ',h('a',{class:'btn btn-outline-dark btn-sm',href:'../../client/commercial/'},'Commercial engines'),' ',h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:render},'Refresh')),
    h('div',{class:'grid2'},stat(total('requests'),'Customer-reported requests (not bookings)'),stat(total('qualified'),'Admin-reviewed qualified requests'),stat(total('uncovered_requests'),'Requests outside recorded ZIP coverage'),stat(total('providers_with_current_docs'),'Active providers with current recorded documents')),
    panel('City × service density',p('All recent request aggregates plus active, unpaused storefronts. ZIP coverage is configured, not proven availability. Inactive QA storefronts are excluded. Paid-status records are not an independent bank reconciliation.'),
     markets.length?table(['Market','Service','Requests / qualified','Uncovered / qualified','Storefronts','Document-ready / active providers','Recurring plans','Processor-paid / manual collection records','Recommended next action'],marketRows):p('No market observations yet.')),
    panel('ZIP demand concentration',p('Reported location and configured coverage only; validate actual addresses and provider availability before offering service.'),
     zips.length?table(['Market','Service','ZIP','Requests','Qualified','Recurring qualified','Configured coverage'],zips.map(z=>h('tr',{},cell(label(z.city,z.state)),cell(SERVICE_LABELS[z.category]),cell(z.zip),cell(z.requests),cell(z.qualified),cell(z.qualified_recurring),cell(z.configured_coverage?'Configured — verify':'Not configured')))):p('No ZIP-level requests yet.')),
    panel('Operating model investigations',p('Generated planning drafts, not live enterprises or offers. Five reviewed inquiries is an initial investigation threshold; no automatic launch.'),
     blueprints.length?h('div',{class:'stack'},...blueprints.map(b=>h('article',{class:'obj'},h('h3',{},b.title),h('span',{class:'st st-plan'},b.status),p(b.observations),h('details',{},h('summary',{},'Operating model blueprint'),h('dl',{},...Object.entries({'Target uncovered ZIPs':b.targetZips.join(', ')||'None supported by reviewed demand','Service scope':b.offer,'Provider model':b.supply,'Quality standard':b.quality,'Pilot experiment':b.experiment,'Unit economics':b.economics,'Acceptance gates':b.acceptance}).flatMap(([k,v])=>[h('dt',{},k),h('dd',{},v)])))))):p('No observed markets to investigate yet.')),
    panel('Demand acquisition channels',p('Self-reported or tagged-link attribution, not independently verified. Do not use these counts as conversion rates without session and booking linkage.'),
     channels.length?table(['Channel','Requests','Qualified'],sourceRows):p('No intake attribution yet.'),
     h('div',{class:'stack'},...CHANNEL_ACTIONS.map(c=>h('article',{class:'obj'},h('h3',{},c.label),p(c.action),p('Measure: '+c.metric,'small muted'),h('a',{href:'../../'+c.route+'#request',target:'_blank',rel:'noopener noreferrer'},'Tagged request link'))))),
    panel('Review requests',p('Up to 100 recent submitted or qualified requests. Confirm genuine interest before qualifying. A request is not a paid job, supplier commitment or permission to publish the contact.'),
     queue.length?h('div',{class:'stack'},...queue.map(reviewRow)):p('No requests awaiting review.')),
    panel('Enterprise expansion gate',p('A threshold of five reviewed qualified inquiries is an initial investigation trigger, not authorization to launch. Require local provider availability, coverage, insurance, licensing, a written operating model, tested payment/refund handling and reconciled real contribution before expanding. No automated launch, ads, messages, bookings or profile creation.'))));
  }catch(e){if(g===generation)root.replaceChildren(h('h1',{},'Growth dashboard unavailable'),p('The current session or data is unavailable. No customer information was published.'),h('button',{class:'btn btn-outline-dark',type:'button',onclick:render},'Retry'),h('a',{href:'../'},'Control center'))}
 }
 await render();
})().catch(()=>{const el=document.querySelector('[data-growth-admin]');if(el)el.textContent='Growth dashboard could not load.'});
