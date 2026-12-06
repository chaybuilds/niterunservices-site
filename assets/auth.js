// Login / signup pages.
(function(){
 const card=document.querySelector('[data-auth]');if(!card)return;
 const mode=card.dataset.auth;const form=card.querySelector('[data-auth-form]');const status=card.querySelector('.form-status');
 const say=(kind,msg)=>{status.className='form-status '+kind;status.textContent=msg};
 const base=location.pathname.replace(/(login|signup)\/?$/,'');
 const next=()=>{const q=new URLSearchParams(location.search);const keep=new URLSearchParams();for(const k of ['type','apply'])if(q.get(k))keep.set(k,q.get(k));
  if(q.get('commercial')==='1'){location.href=base+'client/commercial/';return}
  if(q.get('demand')==='1'){location.href=base+'client/demand/';return}
  if(q.get('portfolio')==='1'){location.href=base+'enterprise/portfolio/';return}
  location.href=base+'app/'+(keep.toString()?'?'+keep:'')+(q.get('apply')==='partner'?'#network':'')};
 (async()=>{
  try{const t=NRS.auth.consumeUrlSession();if(t){say('success','Email confirmed. Opening your workspace…');return next()}}catch(e){say('error',e.message)}
  if(await NRS.auth.session())next();
 })();
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(form.dataset.pending)return;
  if(!form.checkValidity()){form.reportValidity();say('error',mode==='signup'?'Enter an email, a password of at least 10 characters and accept the terms.':'Enter your email and password.');return}
  const email=form.email.value.trim().toLowerCase();const password=form.password.value;
  form.dataset.pending='1';const btn=form.querySelector('button[type=submit]');btn.disabled=true;
  say('pending',mode==='signup'?'Creating your account…':'Logging in…');
  try{
   if(mode==='signup'){
    const r=await NRS.auth.signUp(email,password,location.origin+base+'login/'+(new URLSearchParams(location.search).get('commercial')==='1'?'?commercial=1':new URLSearchParams(location.search).get('demand')==='1'?'?demand=1':new URLSearchParams(location.search).get('portfolio')==='1'?'?portfolio=1':''));
    if(r.confirmed){say('success','Account created. Opening your workspace…');next()}
    else say('success','Check your inbox for a confirmation link from NiteRun Services (sent via Supabase), then log in here.');
   }else{await NRS.auth.signIn(email,password);say('success','Logged in. Opening your workspace…');next()}
  }catch(err){
   const m=/invalid login/i.test(err.message)?'Email or password is incorrect.':/not confirmed/i.test(err.message)?'Confirm your email first. Check your inbox for the link.':
    /already registered/i.test(err.message)?'That email already has an account. Log in instead.':err.message;
   say('error',m);
  }finally{delete form.dataset.pending;btn.disabled=false}
 });
 const forgot=card.querySelector('[data-forgot]');
 if(forgot)forgot.addEventListener('click',async()=>{
  const email=form.email.value.trim();if(!email){say('error','Enter your email above first.');form.email.focus();return}
  try{await NRS.auth.recover(email,location.origin+base+'login/');say('success','If that email has an account, a reset link is on its way.')}catch(e){say('error',e.message)}
 });
})();
