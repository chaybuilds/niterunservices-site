// NiteRun Services public operations pages: storefront booking, contractor applications, provider job portal,
// customer plan management, owner buy-in and disclosure receipt. All data is rendered with textContent.
(function(){
 const box=document.querySelector('[data-ops]');if(!box)return;
 const C=window.NRS_CONFIG||{};const mode=box.getAttribute('data-ops');const slug=box.getAttribute('data-slug')||new URLSearchParams(location.search).get('b')||'';
 function h(tag,attrs,...kids){const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v)}
  for(const k of kids.flat()){if(k==null||k===false)continue;el.append(k instanceof Node?k:document.createTextNode(String(k)))}return el}
 const usd=c=>'$'+((c||0)/100).toLocaleString('en-US',{minimumFractionDigits:c%100?2:0,maximumFractionDigits:2});
 const day=d=>d?new Date(d+'T12:00:00').toLocaleDateString([], {weekday:'short',month:'short',day:'numeric'}):'';
 const q=new URLSearchParams(location.search);const token=q.get('t')||'';
 const WIN={morning:'Morning (8–11)',midday:'Midday (11–2)',afternoon:'Afternoon (2–5)'};
 const CAD={once:'One time',weekly:'Every week',biweekly:'Every 2 weeks',monthly:'Every 4 weeks'};
 const ST={scheduled:'Scheduled',assigned:'Cleaner assigned',in_progress:'In progress',completed:'Done',charge_pending:'Done · payment processing',paid:'Done · paid',
  charge_failed:'Done · payment issue',collected:'Done · paid',missed:'Missed',cancelled:'Cancelled',skipped:'Skipped'};
 async function api(action,extra={}){
  const ctl=new AbortController();const tm=setTimeout(()=>ctl.abort(),45000);
  try{const r=await fetch(C.ops,{method:'POST',signal:ctl.signal,headers:{'content-type':'application/json',apikey:C.key},body:JSON.stringify({action,slug,token,...extra})});
   let d={};try{d=await r.json()}catch{}return {status:r.status,data:d}}
  catch{return {status:0,data:{error:'Network error. Check your connection and try again.'}}}finally{clearTimeout(tm)}}
 const status=()=>h('div',{class:'form-status',role:'status','aria-live':'polite'});
 const say=(el,kind,msg)=>{el.className='form-status '+kind;el.textContent=msg};
 const field=(label,input,hint)=>h('label',{class:'field'},h('span',{},label),input,hint?h('small',{class:'muted'},hint):null);
 const fail=(m)=>box.replaceChildren(h('h1',{},'Not available'),h('p',{class:'muted'},m));
 const toB64=f=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result));r.onerror=rej;r.readAsDataURL(f)});
 async function shrink(file){ // phones produce large photos: downscale to 1600px JPEG before upload
  if(!/^image\//.test(file.type))return toB64(file);
  try{const bmp=await createImageBitmap(file);const k=Math.min(1,1600/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');
   c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);return c.toDataURL('image/jpeg',0.82)}
  catch{return toB64(file)}}

 // ---------------------------------------------------------------- storefront: book a plan
 async function book(){
  const r=await api('menu');if(r.status!==200)return fail('This business is not taking bookings online right now.');
  const M=r.data.menu;const svc=M.services;if(!svc.length)return fail('No services are listed yet.');
  const f={service:svc[0].id,size:'m',cadence:svc[0].recurring_ok?'biweekly':'once',window:'morning',date:'',name:'',email:'',phone:'',address:'',city:M.city,zip:'',notes:'',sms_ok:false};
  const price=()=>{const s=svc.find(x=>x.id===f.service);const base=s.prices[f.size];const pct=f.cadence==='weekly'?M.discounts.weekly:f.cadence==='biweekly'?M.discounts.biweekly:f.cadence==='monthly'?M.discounts.monthly:0;
   return Math.round(base*(100-pct)/100/100)*100};
  const out=h('div',{class:'ops-price',role:'status','aria-live':'polite'});
  const cadWrap=h('div',{class:'chips'});
  const drawPrice=()=>{const s=svc.find(x=>x.id===f.service);if(!s.recurring_ok&&f.cadence!=='once'){f.cadence='once'}
   cadWrap.replaceChildren(...Object.entries(CAD).map(([k,t])=>{const dis=!s.recurring_ok&&k!=='once';const pct=k==='weekly'?M.discounts.weekly:k==='biweekly'?M.discounts.biweekly:k==='monthly'?M.discounts.monthly:0;
    return h('label',{class:'chip'+(f.cadence===k?' on':'')+(dis?' disabled':'')},h('input',{type:'radio',name:'cad',value:k,checked:f.cadence===k,disabled:dis,onchange:()=>{f.cadence=k;drawPrice()}}),t,pct?h('small',{},' save '+pct+'%'):null)}));
   out.replaceChildren(h('strong',{},usd(price())),h('span',{},f.cadence==='once'?' for this visit':' per visit · '+CAD[f.cadence].toLowerCase()),
    h('small',{class:'muted'},'Charged after each visit passes our checklist and photo review. Cancel or skip anytime from your plan link.'))};
  const radios=(name,opts,key,onc)=>h('div',{class:'chips'},...opts.map(([v,t,sub])=>h('label',{class:'chip'+(f[key]===v?' on':'')},h('input',{type:'radio',name,value:v,checked:f[key]===v,
   onchange:e=>{f[key]=v;e.target.closest('.chips').querySelectorAll('.chip').forEach(c=>c.classList.toggle('on',c.contains(e.target)));onc&&onc()}}),t,sub?h('small',{},' '+sub):null)));
  const inp=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=f[k];el.addEventListener('input',()=>f[k]=el.value);return el};
  const tomorrow=new Date(Date.now()+864e5).toISOString().slice(0,10),max=new Date(Date.now()+90*864e5).toISOString().slice(0,10);
  const st=status();const btn=h('button',{class:'btn btn-primary btn-block',type:'submit'},'Book my cleaning');
  const sms=h('input',{type:'checkbox'});sms.addEventListener('change',()=>f.sms_ok=sms.checked);
  const form=h('form',{class:'stack',novalidate:true},
   h('h2',{},'1. What do you need?'),radios('svc',svc.map(s=>[s.id,s.name,'from '+usd(s.prices.s)]),'service',drawPrice),
   h('p',{class:'muted small'},...svc.map(s=>[h('b',{},s.name+': '),s.description,' '])),
   h('h2',{},'2. Home size'),radios('size',Object.entries(M.type.sizes).map(([k,t])=>[k,t]),'size',drawPrice),
   h('h2',{},'3. How often'),cadWrap,out,
   h('h2',{},'4. First visit'),h('div',{class:'grid2'},field('Date',inp('date',{type:'date',min:tomorrow,max,required:true})),field('Arrival window',(()=>{const s=h('select',{},...Object.entries(WIN).map(([k,t])=>h('option',{value:k},t)));s.addEventListener('change',()=>f.window=s.value);return s})())),
   h('h2',{},'5. Where and who'),field('Street address',inp('address',{autocomplete:'street-address',maxlength:200,required:true})),
   h('div',{class:'grid3'},field('City',inp('city',{autocomplete:'address-level2',maxlength:80})),field('ZIP',inp('zip',{inputmode:'numeric',autocomplete:'postal-code',maxlength:5,required:true}),M.zips.length?'We serve '+M.zips.join(', '):null),field('Phone',inp('phone',{type:'tel',autocomplete:'tel',maxlength:30}))),
   h('div',{class:'grid2'},field('Your name',inp('name',{autocomplete:'name',maxlength:120,required:true})),field('Email',inp('email',{type:'email',autocomplete:'email',maxlength:180,required:true}))),
   field('Anything we should know? (pets, parking, access)',inp('notes',{tag:'textarea',rows:3,maxlength:1000})),
   h('label',{class:'consent'},sms,h('span',{},'Text me visit reminders (optional).')),
   btn,st,h('p',{class:'muted small'},M.card_payments?'Next you will save a card securely with Stripe. Nothing is charged until after your visit.':'We will confirm your booking by email and collect payment after the visit.'));
  form.addEventListener('submit',async e=>{e.preventDefault();
   if(!f.date){say(st,'error','Choose a date for your first visit.');return}
   btn.disabled=true;say(st,'pending','Booking…');
   const x=await api('book',{booking:f});
   if(x.status===200&&x.data.ok){
    if(x.data.checkout_url&&/^https:\/\/checkout\.stripe\.com\//.test(x.data.checkout_url)){say(st,'pending','Opening secure card setup…');location.assign(x.data.checkout_url);return}
    box.replaceChildren(h('div',{class:'ops-done'},h('h1',{},'You are booked.'),h('p',{},'First visit: ',h('b',{},day(f.date)+', '+WIN[f.window].toLowerCase()),'. ',usd(x.data.price_cents),f.cadence==='once'?'':' per visit, '+CAD[f.cadence].toLowerCase(),'.'),
     h('p',{},x.data.note||'We will confirm your cleaner by email.'),h('p',{},h('a',{class:'btn btn-primary',href:x.data.manage_url.replace('https://niterunservices.com',location.origin)},'Manage my plan')),
     h('p',{class:'muted small'},'Bookmark that link: it is how you skip, pause, cancel or rate visits.')))}
   else{btn.disabled=false;say(st,'error',x.data.error||'Could not book. Try again.')}});
  drawPrice();
  box.querySelector('[data-book]').replaceChildren(form);
  if(r.data.test_mode)box.querySelector('[data-book]').prepend(h('p',{class:'alert'},'Test mode: card payments are not live yet.'));
 }

 // ---------------------------------------------------------------- hiring: contractor application
 function apply(){
  const f={name:'',email:'',phone:'',zip:'',experience:'',availability:'',has_insurance:false,has_transport:false,agree:false};
  const inp=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.addEventListener('input',()=>f[k]=el.value);return el};
  const cb=(k,label)=>{const c=h('input',{type:'checkbox'});c.addEventListener('change',()=>f[k]=c.checked);return h('label',{class:'consent'},c,h('span',{},label))};
  const st=status();const btn=h('button',{class:'btn btn-primary btn-block',type:'submit'},'Apply');
  const form=h('form',{class:'stack',novalidate:true},h('div',{class:'grid2'},field('Full name',inp('name',{autocomplete:'name',maxlength:120})),field('Email',inp('email',{type:'email',autocomplete:'email',maxlength:180}))),
   h('div',{class:'grid2'},field('Mobile phone',inp('phone',{type:'tel',autocomplete:'tel',maxlength:30})),field('Home ZIP',inp('zip',{inputmode:'numeric',maxlength:5}))),
   field('Your cleaning experience',inp('experience',{tag:'textarea',rows:4,maxlength:1500}),'Homes, rentals, offices; how long; references available?'),
   field('When can you work?',inp('availability',{maxlength:300,placeholder:'e.g. weekdays 8–3, some Saturdays'})),
   cb('has_insurance','I have (or will get) my own general liability insurance.'),cb('has_transport','I have reliable transportation and my own supplies.'),
   cb('agree','I am applying as an independent contractor. I understand I set my availability, accept jobs I choose, and must upload proof of insurance and ID before my first job.'),
   btn,st);
  form.addEventListener('submit',async e=>{e.preventDefault();btn.disabled=true;say(st,'pending','Sending…');
   const x=await api('apply',{application:f});
   if(x.status===200&&x.data.ok)form.replaceChildren(h('h2',{},'Application received.'),h('p',{},'The owner reviews every application. If approved you will get a private link to your jobs page by email or text.'));
   else{btn.disabled=false;say(st,'error',x.data.error||'Could not send. Try again.')}});
  box.querySelector('[data-apply]').replaceChildren(form);
 }

 // ---------------------------------------------------------------- provider portal
 async function job(){
  if(!/^[0-9a-f]{48}$/.test(token))return fail('This link is incomplete. Ask the owner to send it again.');
  const r=await api('portal');if(r.status!==200)return fail(r.data.error||'This link is no longer active.');
  const P=r.data.portal;const keys=P.checklist.flatMap(a=>a.items.map(i=>a.area+' / '+i));
  const act=async(visit,op,extra={},btn)=>{if(btn)btn.disabled=true;const x=await api('act',{visit_id:visit,op,...extra});
   if(x.status===200&&x.data.ok){await job();return true}
   const why={upload_insurance_first:'Upload your insurance certificate first.',already_taken:'Someone already took this job.',not_today:'You can check in on the day of the job.',
    check_in_first:'Check in first.',qa_failed:'Finish every checklist item and add at least one before and one after photo.',business_paused:'The business is paused right now.'}[x.data.reason];
   alert(why||x.data.error||'That did not work. Try again.');if(btn)btn.disabled=false;return false};
  const docForm=(kind,label)=>{const file=h('input',{type:'file',accept:kind==='insurance'?'application/pdf,image/*':'image/*,application/pdf','aria-label':label});
   const exp=kind==='insurance'?h('input',{type:'date','aria-label':'Policy expiration date'}):null;const st=status();
   const b=h('button',{class:'btn btn-outline-dark btn-sm',type:'button',onclick:async()=>{if(!file.files[0]){say(st,'error','Choose a file.');return}
    if(exp&&!exp.value){say(st,'error','Enter the policy expiration date.');return}b.disabled=true;say(st,'pending','Uploading…');
    const x=await api('doc',{kind,expires:exp?exp.value:null,data:await shrink(file.files[0])});if(x.status===200){await job()}else{b.disabled=false;say(st,'error',x.data.error||'Upload failed.')}}},'Upload');
   return h('div',{class:'stack'},h('span',{},label),file,exp?h('label',{class:'muted small'},'Expires ',exp):null,b,st)};
  const visitCard=v=>{
   const done=['completed','charge_pending','paid','collected'].includes(v.status);
   const head=h('div',{class:'obj-head'},h('div',{},h('h3',{},day(v.date)+' · '+WIN[v.window]),h('p',{class:'muted'},v.service+' · '+v.address)),h('span',{class:'st '+(done?'st-live':'st-dev')},ST[v.status]||v.status));
   const body=[h('p',{},'Pay for this job: ',h('b',{},usd(v.pay_cents)),v.customer?' · Customer: '+v.customer:''),v.notes?h('p',{class:'muted small'},'Notes: '+v.notes):null];
   if(v.status==='assigned')body.push(h('div',{class:'row'},h('button',{class:'btn btn-primary btn-sm',onclick:e=>act(v.id,'checkin',{},e.target)},'Check in'),
    h('button',{class:'linklike',onclick:e=>{if(confirm('Give this job back?'))act(v.id,'release',{},e.target)}},'Give back')));
   if(v.status==='in_progress'){const checks={};
    const list=h('div',{class:'stack'},...P.checklist.map(a=>h('fieldset',{class:'cl'},h('legend',{},a.area),...a.items.map(i=>{const k=a.area+' / '+i;const c=h('input',{type:'checkbox',checked:!!(v.checklist||{})[k]});checks[k]=c.checked;
     c.addEventListener('change',()=>checks[k]=c.checked);return h('label',{class:'consent'},c,h('span',{},i))}))));
    const ph=(phase)=>{const fi=h('input',{type:'file',accept:'image/*',capture:'environment',multiple:true,'aria-label':phase+' photos'});const st=status();
     fi.addEventListener('change',async()=>{for(const file of fi.files){say(st,'pending','Uploading '+file.name+'…');const x=await api('photo',{visit_id:v.id,phase,area:'',data:await shrink(file)});
      if(x.status!==200){say(st,'error',x.data.error||'Upload failed.');return}}say(st,'success','Uploaded.');setTimeout(job,600)});
     return h('label',{class:'field'},h('span',{},(phase==='before'?'Before':'After')+' photos'),fi,st)};
    body.push(h('p',{class:'muted small'},'Photos so far: '+v.photos),h('div',{class:'grid2'},ph('before'),ph('after')),list,
     h('button',{class:'btn btn-primary btn-block',onclick:e=>{if(keys.some(k=>!checks[k])){alert('Finish every checklist item first.');return}act(v.id,'complete',{checklist:checks},e.target)}},'Finish job'))}
   return h('article',{class:'obj'},head,...body)};
  const prov=P.provider;
  box.replaceChildren(...[h('span',{class:'eyebrow eyebrow-dark'},'JOBS · '+String(P.brand).toUpperCase()),h('h1',{},'Hi '+prov.name.split(' ')[0]),
   prov.status!=='active'?h('p',{class:'alert warn'},'Your account is paused. Contact the owner.'):null,
   h('section',{class:'panel'},h('h2',{},'Your documents'),
    h('p',{},'Insurance: ',prov.has_insurance_doc?h('b',{},'on file, expires '+day(prov.insurance_expires)):h('b',{},'needed before your first job')),
    docForm('insurance','Insurance certificate'),h('p',{},'Photo ID: ',prov.has_id_doc?h('b',{},'on file'):h('b',{},'needed')),docForm('id','Photo ID')),
   h('section',{class:'panel'},h('h2',{},'Your jobs'),P.mine.length?h('div',{class:'stack'},...P.mine.map(visitCard)):h('p',{class:'empty'},'No jobs yet.')),
   h('section',{class:'panel'},h('h2',{},'Open jobs near you'),P.open.length?h('div',{class:'stack'},...P.open.map(o=>h('article',{class:'obj'},h('div',{class:'obj-head'},h('div',{},h('h3',{},day(o.date)+' · '+WIN[o.window]),
    h('p',{class:'muted'},o.service+' · ZIP '+o.zip)),h('b',{},usd(o.pay_cents))),h('button',{class:'btn btn-outline-dark btn-sm',onclick:e=>act(o.id,'claim',{},e.target)},'Take this job')))):h('p',{class:'empty'},prov.has_insurance_doc?'No open jobs right now.':'Upload your insurance to see open jobs.')),
   h('p',{class:'muted small'},'Questions? Call or text '+(P.phone||'the owner')+'. Keep this link private: it is your login.')].filter(Boolean));
 }

 // ---------------------------------------------------------------- customer plan management
 async function manage(){
  if(!/^[0-9a-f]{48}$/.test(token))return fail('This link is incomplete.');
  const r=await api('manage');if(r.status!==200)return fail(r.data.error||'This link is no longer active.');
  const M=r.data.manage,P=M.plan;
  const go=async(op,extra={},btn)=>{if(btn)btn.disabled=true;const x=await api('manage_act',{op,...extra});if(x.status===200&&x.data.ok)return manage();alert(x.data.error||String(x.data.reason||'That did not work').replace(/_/g,' '));if(btn)btn.disabled=false};
  const rate=v=>{const sel=h('select',{'aria-label':'Rating'},...[5,4,3,2,1].map(n=>h('option',{value:n},n+' / 5')));const c=h('input',{maxlength:1000,placeholder:'Comment (optional)','aria-label':'Comment'});
   return h('div',{class:'row'},sel,c,h('button',{class:'btn btn-outline-dark btn-sm',onclick:e=>go('rate',{visit_id:v.id,rating:Number(sel.value),comment:c.value},e.target)},'Rate'))};
  box.replaceChildren(...[h('span',{class:'eyebrow eyebrow-dark'},String(M.brand).toUpperCase()),h('h1',{},'Your plan'),
   q.get('saved')==='1'?h('p',{class:'alert'},'Card saved. Nothing is charged until after each visit.'):null,
   h('section',{class:'panel'},h('p',{},h('b',{},P.service),' · '+CAD[P.cadence]+' · ',h('b',{},usd(P.price_cents)),' per visit'),h('p',{class:'muted'},P.address+' · '+WIN[P.window]),
    h('p',{},'Status: ',h('b',{},{requested:'Requested: we will confirm shortly',active:'Active',paused:'Paused',cancelled:'Cancelled',completed:'Completed'}[P.status]||P.status)),
    h('div',{class:'row'},P.status==='active'&&P.cadence!=='once'?h('button',{class:'btn btn-outline-dark btn-sm',onclick:e=>go('pause',{},e.target)},'Pause plan'):null,
     P.status==='paused'?h('button',{class:'btn btn-primary btn-sm',onclick:e=>go('resume',{},e.target)},'Resume plan'):null,
     ['requested','active','paused'].includes(P.status)?h('button',{class:'linklike',onclick:e=>{if(confirm('Cancel your plan? Future visits will be cancelled.'))go('cancel',{},e.target)}},'Cancel plan'):null)),
   h('section',{class:'panel'},h('h2',{},'Visits'),M.visits.length?h('div',{class:'stack'},...M.visits.map(v=>h('div',{class:'svc-row'},h('div',{},h('b',{},day(v.date)),' · ',ST[v.status]||v.status,' · '+usd(v.price_cents),v.rating?' · rated '+v.rating+'/5':''),
    v.can_skip?h('button',{class:'linklike',onclick:e=>go('skip',{visit_id:v.id},e.target)},'Skip'):null,v.can_rate?rate(v):null))):h('p',{class:'empty'},P.status==='requested'?'Visits appear once your booking is confirmed.':'No visits yet.')),
   h('p',{class:'muted small'},'Questions? '+(M.phone?'Call '+M.phone+' or ':'')+(M.email?'email '+M.email:'contact us')+'.')].filter(Boolean));
 }

 // ---------------------------------------------------------------- owner buy-in
 async function own(){
  const r=await api('own_offer');const O=(r.data&&r.data.offer)||{open:false};
  const info=document.querySelector('[data-own-offer]');
  if(O.open)info.replaceChildren(h('h2',{},'Fees'),h('ul',{class:'ticks plain'},O.initial_fee_cents?h('li',{},'Initial fee: '+usd(O.initial_fee_cents)):null,O.monthly_fee_cents?h('li',{},'Platform fee: '+usd(O.monthly_fee_cents)+' per month'):null,
   Number(O.royalty_pct)?h('li',{},'Royalty: '+O.royalty_pct+'% of revenue'):null),h('p',{class:'muted small'},'Full terms are in the disclosure document (version '+O.version+'), which you receive and sign for at least '+O.wait_days+' days before any agreement or payment.'),O.summary?h('p',{},O.summary):null);
  else info.replaceChildren(h('p',{class:'alert'},'Applications are open. Fees and terms are shared in the disclosure document before any agreement or payment.'));
  const f={name:'',email:'',phone:'',city:'',state:'NC',type:'cleaning',capital:'',background:''};
  const inp=(k,a={})=>{const el=h(a.tag||'input',{...a,tag:null});el.value=f[k];el.addEventListener('input',()=>f[k]=el.value);return el};
  const types=h('select',{},...((O.types)||[{id:'cleaning',name:'Residential cleaning'},{id:'turnover',name:'Rental turnover'},{id:'detailing',name:'Mobile detailing'},{id:'lawn',name:'Lawn care'},{id:'cleanout',name:'Property cleanout'},{id:'facilities',name:'Commercial facilities'}]).map(t=>h('option',{value:t.id},t.name)));
  types.addEventListener('change',()=>f.type=types.value);
  const st=status();const btn=h('button',{class:'btn btn-primary btn-block',type:'submit'},'Apply to own a company');
  const form=h('form',{class:'stack',novalidate:true},h('div',{class:'grid2'},field('Full name',inp('name',{autocomplete:'name',maxlength:120})),field('Email',inp('email',{type:'email',autocomplete:'email',maxlength:180}))),
   h('div',{class:'grid3'},field('Phone',inp('phone',{type:'tel',maxlength:30})),field('City',inp('city',{maxlength:80})),field('State',inp('state',{maxlength:2}))),
   h('div',{class:'grid2'},field('Company type',types),field('Capital available (optional)',inp('capital',{maxlength:60,placeholder:'e.g. $5k–$15k'}))),
   field('Your background',inp('background',{tag:'textarea',rows:4,maxlength:2000})),btn,st,
   h('p',{class:'muted small'},'Applying is free and commits you to nothing. No one can pay or sign until they have received the disclosure document and the waiting period has passed.'));
  form.addEventListener('submit',async e=>{e.preventDefault();btn.disabled=true;say(st,'pending','Sending…');const x=await api('own_apply',{application:f});
   if(x.status===200&&x.data.ok)form.replaceChildren(h('h2',{},'Application received.'),h('p',{},'We review every application and reply by email. If we move forward, you receive the disclosure document first.'));
   else{btn.disabled=false;say(st,'error',x.data.error||'Could not send.')}});
  document.querySelector('[data-own-form]').replaceChildren(form);
 }
 async function disclosure(){
  if(!/^[0-9a-f]{48}$/.test(token))return fail('This link is incomplete.');
  const r=await api('own_disclosure');if(r.status!==200)return fail(r.data.error||'This link is no longer active.');
  const D=r.data.disclosure;const st=status();
  const parts=[h('span',{class:'eyebrow eyebrow-dark'},'FRANCHISE DISCLOSURE · VERSION '+D.version),h('h1',{},'For '+D.name),
   q.get('paid')==='1'?h('p',{class:'alert'},'Payment submitted. We will confirm by email.'):null,
   h('p',{},D.document_url?h('a',{class:'btn btn-primary',href:D.document_url,target:'_blank',rel:'noopener noreferrer'},'Open the disclosure document (PDF)'):'The document is being prepared.'),
   h('p',{class:'muted small'},'Read it fully. You may share it with an attorney or accountant. The link expires in 10 minutes; reload this page for a new one.')];
  if(!D.received_at){const nm=h('input',{maxlength:120,autocomplete:'name','aria-label':'Full name'});const b=h('button',{class:'btn btn-primary',type:'button',onclick:async()=>{
    if(nm.value.trim().length<2){say(st,'error','Type your full name.');return}b.disabled=true;const x=await api('own_ack',{name:nm.value.trim()});if(x.status===200)disclosure();else{b.disabled=false;say(st,'error','Could not record receipt.')}}},'I received the disclosure document');
   parts.push(h('section',{class:'panel'},h('h2',{},'Confirm receipt'),h('p',{},'Signing confirms you received the document today. It does not commit you to anything.'),field('Full name',nm),b,st))}
  else{parts.push(h('section',{class:'panel'},h('p',{},'Receipt confirmed on ',h('b',{},new Date(D.received_at).toLocaleDateString()),'. The earliest date you can sign or pay is ',h('b',{},new Date(D.eligible_at).toLocaleDateString()),'.'),
    D.can_pay?h('button',{class:'btn btn-primary',type:'button',onclick:async e=>{e.target.disabled=true;const x=await api('own_checkout');if(x.status===200&&/^https:\/\/checkout\.stripe\.com\//.test(x.data.url))location.assign(x.data.url);else{e.target.disabled=false;say(st,'error',x.data.error||'Unavailable.')}}},'Continue to payment')
    :h('p',{class:'muted'},D.status==='approved'?'Payment opens on the date above.':'Payment opens after the waiting period and our approval.'),st))}
  box.replaceChildren(...parts.filter(Boolean));
 }
 ({book,apply,job,manage,own,disclosure})[mode]?.();
})();
