// Private customer experience. All authorization is enforced by RPC, not by this UI.
(async function(){
 const root=document.querySelector('[data-bo-client]');if(!root)return;
 const {auth,db}=window.NRS,{KINDS}=await import('./business-operations.mjs');
 const h=(tag,attrs,...kids)=>{const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v)}for(const k of kids.flat()){if(k==null||k===false)continue;el.append(k instanceof Node?k:document.createTextNode(String(k)))}return el};
 const p=(t,c='muted')=>h('p',{class:c},t);
 const field=(label,el)=>h('label',{class:'field'},h('span',{},label),el);
 const panel=(title,...kids)=>h('section',{class:'panel'},h('h2',{},title),...kids);
 const select=(entries)=>h('select',{},...entries.map(([v,t])=>h('option',{value:v},t)));
 const input=(a)=>h('input',a),fmt=t=>t?new Date(t).toLocaleString():'—';
 let generation=0,busy=false;
 async function render(){
  const g=++generation;
  try{
   const user=await auth.user();if(g!==generation)return;
   if(!user){
    const email=input({type:'email',required:true,autocomplete:'email',maxlength:180}),password=input({type:'password',required:true,minlength:10,maxlength:128,autocomplete:'current-password'}),consent=input({type:'checkbox'});
    const status=h('div',{class:'form-status',role:'status','aria-live':'polite'});
    const submit=h('button',{class:'btn btn-primary btn-block',type:'submit'},'Sign in');
    const create=h('button',{class:'btn btn-outline-dark btn-block',type:'button',onclick:async()=>{
     if(busy||!consent.checked||!email.reportValidity()||!password.reportValidity()){status.textContent='Enter your email, a password of at least ten characters, and accept the terms.';return}
     busy=true;create.disabled=true;try{
      const r=await auth.signUp(email.value,password.value,location.origin+'/client/operations/');
      if(r.confirmed)await render();else status.textContent='If registration is available, check your email to confirm. An authorized operator must then grant your account access.';
     }catch{status.textContent='Could not create account. Check your details or contact your operator.'}finally{busy=false;create.disabled=false;}
    }},'Create customer account');
    const form=h('form',{onsubmit:async e=>{e.preventDefault();if(busy)return;busy=true;submit.disabled=true;try{const r=await auth.signIn(email.value,password.value);if(!r)throw Error('Sign in failed');await render()}catch{status.textContent='Could not sign in. Check your credentials and email confirmation.'}finally{busy=false;submit.disabled=false;}}},
      field('Email',email),field('Password',password),submit,
      h('label',{class:'consent'},consent,h('span',{},'For a new account, I agree to the ',h('a',{href:'../../legal/terms/'},'terms'),' and ',h('a',{href:'../../legal/privacy/'},'privacy policy'),'.')),
      create,status);
    root.replaceChildren(h('section',{class:'auth-wrap'},h('div',{class:'auth-card'},h('h1',{},'Your operations workspace'),p('Sign in with your confirmed customer account. Your operator must explicitly authorize access to a service contract.'),form)));return;
   }
   const snapshot=await db.rpc('nrs_bo_portal_snapshot',{});if(g!==generation)return;
   const contracts=snapshot.contracts||[],requests=snapshot.requests||[],deliveries=snapshot.deliveries||[];
   const logout=h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:async()=>{await auth.signOut();await render()}},'Sign out');
   const contract=select(contracts.map(c=>[c.id,c.client_label])),kind=select([]),title=input({required:true,minlength:3,maxlength:120}),data=h('textarea',{rows:8,required:true,maxlength:16000,'aria-label':'Structured task input'}),consent=input({type:'checkbox',required:true}),hint=p('');
   const updateKind=()=>{const k=KINDS[kind.value];data.value=k?JSON.stringify(k.example,null,2):'';hint.textContent=k?.hint||''};
   const update=()=>{const c=contracts.find(c=>c.id===contract.value);kind.replaceChildren(...(c?.scope||[]).map(k=>h('option',{value:k},KINDS[k]?.label||k)));updateKind()};
   contract.addEventListener('change',update);kind.addEventListener('change',updateKind);update();
   let key=null,fingerprint=null;
   const status=h('div',{class:'form-status',role:'status','aria-live':'polite'}),send=h('button',{type:'submit',class:'btn btn-primary btn-sm'},'Submit work request');
   const form=h('form',{onsubmit:async e=>{e.preventDefault();if(busy)return;if(!consent.checked)return;
    let payload;try{payload={kind:kind.value,title:title.value.trim(),input:JSON.parse(data.value),consent:true}}catch{status.textContent='Please supply valid structured JSON.';return}
    const f=JSON.stringify([contract.value,payload]);if(f!==fingerprint||!key){key=crypto.randomUUID();fingerprint=f}
    busy=true;send.disabled=true;try{await db.rpc('nrs_bo_portal_command',{p_contract:contract.value,p_action:'submit_work',p_payload:{...payload,request_key:key}});await render()}catch{status.textContent='Request not accepted. Check current scope, consent, capacity and input. You may retry the same request.'}finally{busy=false;send.disabled=false;}
   }},h('div',{class:'grid2'},field('Service contract',contract),field('Work type',kind)),field('Work title',title),field('Work details (structured JSON)',data),hint,
    p('Do not enter customer names, personal information, credentials, confidential documents or payment details. Early pilot work is limited to approved, non-sensitive tasks.'),
    h('label',{class:'consent'},consent,h('span',{},'I confirm this task is within my authorized service scope and contains only permitted non-sensitive information.')),send,status);
   const feedback=d=>{
    const rating=select([['5','5 — excellent'],['4','4 — good'],['3','3 — adequate'],['2','2 — poor'],['1','1 — unacceptable']]),outcome=select([['accepted','Accept result'],['rework_requested','Request rework']]),note=h('textarea',{rows:2,maxlength:500,'aria-label':'Optional feedback'});
    const msg=h('div',{class:'form-status',role:'status','aria-live':'polite'});
    const b=h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:async()=>{if(busy)return;busy=true;b.disabled=true;try{await db.rpc('nrs_bo_portal_command',{p_contract:d.contract_id,p_action:'feedback',p_payload:{delivery_id:d.id,rating:Number(rating.value),outcome:outcome.value,note:note.value.trim()}});await render()}catch{msg.textContent='Feedback could not be saved. Refresh and try again.'}finally{busy=false;b.disabled=false}}},'Submit feedback');
    return h('div',{class:'stack'},h('div',{class:'grid2'},field('Rating',rating),field('Outcome',outcome)),field('Feedback (optional, non-sensitive)',note),b,msg);
   };
   root.replaceChildren(h('div',{class:'admin-wrap wrap'},h('div',{class:'page-head'},h('div',{},h('h1',{},'Your operations workspace'),p('Signed in · '+(user.email||'verified account'))),logout),
    panel('Account and access',p('Provide this account ID to your verified service operator through your existing secure communication channel. It is an identifier, not a password or an access link.'),h('code',{},user.id),p('Your operator must grant access to a contract. Never share your password or authentication codes.')),
    panel('Service contracts',...(contracts.length?contracts.map(c=>h('article',{class:'obj'},h('h3',{},c.client_label),p(c.scope.map(k=>KINDS[k]?.label||k).join(' · ')),p(c.daily_task_cap+' tasks per 24 hours · access until '+fmt(c.access_until)))):[p('No active authorized service contracts. Contact your operator.')])),
    panel('Submit work',contracts.length?form:p('An active contract is required.')),
    panel('Request history',...(requests.length?requests.map(r=>h('article',{class:'obj'},h('div',{class:'row'},h('h3',{},r.title),h('span',{class:'st st-dev'},r.state.replaceAll('_',' '))),p((KINDS[r.kind]?.label||r.kind)+' · '+fmt(r.created_at)))):[p('No submissions yet.')])),
    panel('Released work',...(deliveries.length?deliveries.map(d=>h('article',{class:'obj'},h('h3',{},d.title),p('Released '+fmt(d.released_at)+' · '+d.evidence_mode.replaceAll('_',' ')),h('pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere'},JSON.stringify(d.result,null,2)),d.rating==null?feedback(d):p('Your feedback: '+d.rating+'/5 · '+d.outcome.replaceAll('_',' ')))):[p('No reviewed deliverables have been released.')])),
    p('Work is subject to review and the agreed service scope. Drafts are not messages sent on your behalf. No payment or client-system access is initiated from this page.')));
  }catch{if(g===generation)root.replaceChildren(h('section',{class:'auth-wrap'},h('div',{class:'auth-card'},h('h1',{},'Workspace unavailable'),p('Check your sign-in and contract access.'),h('button',{type:'button',class:'btn btn-outline-dark',onclick:render},'Retry'))))}
 }
 try{auth.consumeUrlSession()}catch{/* Do not display token or provider internals. */}
 await render();
})().catch(()=>{const el=document.querySelector('[data-bo-client]');if(el)el.textContent='Customer operations workspace unavailable.'});
