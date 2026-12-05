// NiteRun Services public client pages: quote acceptance and payment, deliverable receipt, buyer requests.
// Link tokens stay in the page; only their SHA-256 fingerprints exist server-side. Data is rendered with textContent.
(function(){
 const box=document.querySelector('[data-commerce]');if(!box)return;
 const C=window.NRS_CONFIG||{};const mode=box.getAttribute('data-commerce');
 function h(tag,attrs,...kids){const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v)}
  for(const k of kids.flat()){if(k==null||k===false)continue;el.append(k instanceof Node?k:document.createTextNode(String(k)))}return el}
 const usd=c=>'$'+((c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const date=t=>t?new Date(t).toLocaleDateString([], {year:'numeric',month:'long',day:'numeric'}):'';
 const q=new URLSearchParams(location.search);const token=q.get('t')||'';
 async function api(action,extra={}){
  const ctl=new AbortController();const tm=setTimeout(()=>ctl.abort(),30000);
  try{const r=await fetch(C.commerce,{method:'POST',signal:ctl.signal,headers:{'content-type':'application/json',apikey:C.key},body:JSON.stringify({action,token,...extra})});
   let d={};try{d=await r.json()}catch{}return {status:r.status,data:d}}
  catch{return {status:0,data:{error:'Network error. Check your connection and try again.'}}}finally{clearTimeout(tm)}}
 const out=box.querySelector('[data-out]');
 const fail=m=>out.replaceChildren(h('h1',{},'Link not available'),h('p',{class:'muted'},m));

 async function quote(){
  if(!/^[0-9a-f]{48}$/.test(token))return fail('This link is incomplete. Ask the business to send it again.');
  const r=await api('quote');if(r.status!==200)return fail(r.status===404?'This quote link is no longer valid. The business may have replaced it with a new link.':(r.data.error||'Could not load the quote.'));
  const Q=r.data.quote;const card=r.data.card_payments;const test=r.data.test_mode;
  const st=h('div',{class:'form-status',role:'status','aria-live':'polite'});
  const items=h('table',{class:'q-items'},h('thead',{},h('tr',{},h('th',{},'Item'),h('th',{},'Qty'),h('th',{},'Price'),h('th',{},'Amount'))),
   h('tbody',{},...(Q.items||[]).map(i=>h('tr',{},h('td',{},i.description),h('td',{},String(i.qty)),h('td',{},usd(i.unit_cents)),h('td',{},usd(i.qty*i.unit_cents))))),
   h('tfoot',{},h('tr',{},h('td',{colspan:'3'},'Total'),h('td',{},h('b',{},usd(Q.total_cents))))));
  const action=h('div',{class:'stack'});
  const paidBack=q.get('paid')==='1';
  if(Q.status==='paid')action.append(h('p',{class:'alert'},'Paid on '+date(Q.paid_at)+'. Thank you. '+(Q.brand||'The business')+' will deliver as described.'));
  else if(Q.status==='refunded')action.append(h('p',{class:'alert'},'This payment was refunded.'));
  else if(['expired','cancelled','declined'].includes(Q.status))action.append(h('p',{class:'alert warn'},'This quote is '+Q.status+'. Contact the business for a new one.'));
  else if(Q.status==='accepted'){
   action.append(h('p',{},'Accepted on '+date(Q.accepted_at)+'.'));
   if(paidBack){action.append(h('p',{class:'alert'},'Payment submitted. Confirming with the card processor… this page updates in a few seconds.'));setTimeout(()=>location.replace(location.pathname+'?t='+token),6000)}
   else if(Q.collect_via==='stripe'&&card){const b=h('button',{class:'btn btn-primary btn-block'},'Pay '+usd(Q.total_cents)+' by card');
    b.onclick=async()=>{b.disabled=true;st.className='form-status pending';st.textContent='Opening secure checkout…';const x=await api('checkout');
     if(x.status===200&&x.data.url&&/^https:\/\/checkout\.stripe\.com\//.test(x.data.url)){location.assign(x.data.url)}else{b.disabled=false;st.className='form-status error';st.textContent=x.data.error||'Checkout is unavailable.'}};
    action.append(b,test?h('p',{class:'muted small'},'Test mode: no real card is charged. Use Stripe test card 4242 4242 4242 4242.'):null)}
   else action.append(h('p',{},'Pay ',h('b',{},Q.brand||'the business'),' directly as agreed',Q.contact_email?[' (',h('a',{href:'mailto:'+Q.contact_email},Q.contact_email),')']:'','. Card payment is not available on this quote.'))}
  else{
   const nm=h('input',{maxlength:120,autocomplete:'name','aria-label':'Your full name',required:true});
   const ok=h('input',{type:'checkbox',required:true});
   const b=h('button',{class:'btn btn-primary btn-block'},'Accept quote');
   b.onclick=async()=>{if(nm.value.trim().length<2){st.className='form-status error';st.textContent='Type your full name to accept.';return}
    if(!ok.checked){st.className='form-status error';st.textContent='Confirm that you accept the scope and price.';return}
    b.disabled=true;st.className='form-status pending';st.textContent='Recording your acceptance…';const x=await api('accept',{name:nm.value.trim()});
    if(x.status===200&&x.data.ok)location.reload();else{b.disabled=false;st.className='form-status error';st.textContent='Could not accept: '+String(x.data.reason||x.data.error||'try again').replace(/_/g,' ')}};
   action.append(h('label',{class:'field'},h('span',{},'Your full name'),nm),h('label',{class:'consent'},ok,h('span',{},'I accept the scope and price above on behalf of '+Q.client_name+'.')),b)}
  out.replaceChildren(h('span',{class:'eyebrow eyebrow-dark'},'QUOTE FROM '+String(Q.brand||'').toUpperCase()),h('h1',{},'For '+Q.client_name),
   h('p',{class:'muted small'},'Valid until '+date(Q.expires_at)),h('h2',{},'Scope'),h('p',{class:'pre'},Q.scope),items,action,st,
   h('p',{class:'muted small mt'},(Q.brand||'This business')+' is an independent business using NiteRun Services infrastructure. Questions about this quote go to the business'+(Q.contact_email?' at '+Q.contact_email:'')+'.'));
 }

 async function deliverable(){
  if(!/^[0-9a-f]{48}$/.test(token))return fail('This link is incomplete. Ask the business to send it again.');
  const r=await api('deliverable');if(r.status!==200)return fail('This link is no longer valid. The business may have sent a newer one.');
  const D=r.data.deliverable,R=D.report||{},F=R.findings||[];
  box.classList.add('wide');
  const sev=g=>F.filter(f=>f.severity===g).map(f=>h('div',{class:'finding '+g},h('h4',{},f.title),f.detail?h('p',{},f.detail):null,h('p',{},h('b',{},'Why it matters: '),f.impact),h('p',{},h('b',{},'How to fix it: '),f.fix)));
  out.replaceChildren(h('div',{class:'no-print row'},h('button',{class:'btn btn-primary btn-sm',onclick:()=>window.print()},'Print / save as PDF')),
   h('article',{class:'report'},h('div',{class:'report-head'},h('div',{},h('span',{class:'eyebrow eyebrow-dark'},'WEBSITE AUDIT'),h('h1',{},R.client_name||D.client_name),h('p',{class:'muted'},R.url||''),
     h('p',{class:'small'},'Prepared by ',h('b',{},D.brand||R.prepared_by||''),D.contact_email?' · '+D.contact_email:'',' · ',date(R.audited_at||D.delivered_at))),
    h('div',{class:'gauge'},h('div',{},String(D.score),h('small',{},'out of 100')))),
    h('h2',{},'What we found'),...['critical','high','medium','low'].flatMap(sev),
    F.some(f=>f.severity==='pass')?[h('h2',{class:'mt'},'What is working'),h('ul',{},...F.filter(f=>f.severity==='pass').map(f=>h('li',{},f.title)))]:null,
    R.qa&&R.qa.passed?h('p',{class:'muted small'},'Quality checks passed ('+R.qa.checks.length+' of '+R.qa.checks.length+').'):null,
    h('div',{class:'report-foot'},R.method||'')));
 }

 function buy(){
  const f=box.querySelector('[data-buy-form]');const st=f.querySelector('.form-status');
  f.addEventListener('submit',async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));
   const bad=d.company.trim().length<2?'Enter your company.':d.contact.trim().length<2?'Enter your name.':!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)?'Enter a valid email.':d.description.trim().length<20?'Describe what you need (20+ characters).':!d.ok?'Please confirm the consent box.':null;
   if(bad){st.className='form-status error';st.textContent=bad;return}
   const b=f.querySelector('button');b.disabled=true;st.className='form-status pending';st.textContent='Submitting…';
   try{await window.NRS.db.rpc('nrs_submit_buyer_request',{p_company:d.company,p_contact:d.contact,p_email:d.email,p_category:d.category,p_description:d.description,p_budget:d.budget||'',p_location:d.location||''});
    f.replaceChildren(h('h2',{},'Request received.'),h('p',{},'We review every request, usually within two business days. If an operator can fulfill it, we email you an introduction. Nothing is shared with operators except the request itself.'))}
   catch(err){b.disabled=false;st.className='form-status error';st.textContent=(err&&err.message)||'Could not submit. Try again.'}});
 }
 if(mode==='quote')quote();else if(mode==='deliverable')deliverable();else if(mode==='buy')buy();
})();
