// NiteRun Services: minimal dependency-free client for Supabase Auth, REST and RPC.
// Session is kept in localStorage (wrapped: storage can be unavailable). No tracking.
(function(){
 const C=window.NRS_CONFIG||{};
 const KEY='nrs_session_v1';
 const store={
  get(){try{return JSON.parse(localStorage.getItem(KEY)||'null')}catch{return null}},
  set(v){try{v?localStorage.setItem(KEY,JSON.stringify(v)):localStorage.removeItem(KEY)}catch{}}
 };
 class NrsError extends Error{constructor(msg,status,code){super(msg);this.status=status;this.code=code}}
 async function call(path,{method='GET',body,auth=true,headers={},timeout=20000}={}){
  const h={apikey:C.key,'content-type':'application/json',...headers};
  if(auth){const s=await session();if(s)h.authorization='Bearer '+s.access_token}
  const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),timeout);
  let res;
  try{res=await fetch(C.url+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),signal:ctl.signal})}
  catch(e){throw new NrsError(e.name==='AbortError'?'The request timed out. Check your connection and try again.':'Network error. Check your connection and try again.',0)}
  finally{clearTimeout(t)}
  const text=await res.text();let data=null;try{data=text?JSON.parse(text):null}catch{data=text}
  if(!res.ok){
   const msg=(data&&(data.message||data.msg||data.error_description||data.error))||('Request failed ('+res.status+')');
   throw new NrsError(String(msg),res.status,data&&data.code);
  }
  return data;
 }
 function save(d){
  if(!d||!d.access_token)return null;
  const s={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:d.expires_at||Math.floor(Date.now()/1000)+(d.expires_in||3600),
   user:{id:d.user&&d.user.id,email:d.user&&d.user.email}};
  store.set(s);return s;
 }
 let refreshing=null;
 async function session(){
  const s=store.get();if(!s)return null;
  if(s.expires_at-60>Date.now()/1000)return s;
  if(!refreshing)refreshing=call('/auth/v1/token?grant_type=refresh_token',{method:'POST',auth:false,body:{refresh_token:s.refresh_token}})
   .then(save).catch(()=>{store.set(null);return null}).finally(()=>{refreshing=null});
  return refreshing;
 }
 const auth={
  async signUp(email,password,redirect){
   const q=redirect?'?redirect_to='+encodeURIComponent(redirect):'';
   const d=await call('/auth/v1/signup'+q,{method:'POST',auth:false,body:{email,password}});
   if(d&&d.access_token)save(d);
   return {confirmed:Boolean(d&&d.access_token),data:d};
  },
  async signIn(email,password){return save(await call('/auth/v1/token?grant_type=password',{method:'POST',auth:false,body:{email,password}}))},
  async recover(email,redirect){return call('/auth/v1/recover'+(redirect?'?redirect_to='+encodeURIComponent(redirect):''),{method:'POST',auth:false,body:{email}})},
  updatePassword:(password)=>call('/auth/v1/user',{method:'PUT',body:{password}}),
  async signOut(){try{await call('/auth/v1/logout',{method:'POST'})}catch{}store.set(null)},
  session,
  consumeUrlSession(){ // email confirmation / recovery links return tokens in the URL fragment
   const h=new URLSearchParams(location.hash.slice(1));
   if(h.get('access_token')){
    save({access_token:h.get('access_token'),refresh_token:h.get('refresh_token'),expires_in:Number(h.get('expires_in')||3600),user:{}});
    history.replaceState(null,'',location.pathname+location.search);return h.get('type')||'login';
   }
   if(h.get('error_description')){const m=h.get('error_description');history.replaceState(null,'',location.pathname+location.search);throw new NrsError(m,400)}
   return null;
  },
  async user(){const s=await session();if(!s)return null;if(s.user&&s.user.email)return s.user;
   const u=await call('/auth/v1/user');s.user={id:u.id,email:u.email};store.set(s);return s.user}
 };
 const db={
  select:(table,query)=>call('/rest/v1/'+table+'?'+query),
  rpc:(fn,args)=>call('/rest/v1/rpc/'+fn,{method:'POST',body:args||{}})
 };
 async function runWorker(runId,token){
  const s=await session();
  const res=await fetch(C.worker,{method:'POST',headers:{'content-type':'application/json',apikey:C.key,authorization:'Bearer '+(s?s.access_token:C.key)},
   body:JSON.stringify({run_id:runId,claim_token:token})});
  let d=null;try{d=await res.json()}catch{}
  return {status:res.status,data:d};
 }
 async function runAudit(orderId){
  const s=await session();
  const res=await fetch(C.audit,{method:'POST',headers:{'content-type':'application/json',apikey:C.key,authorization:'Bearer '+(s?s.access_token:'')},body:JSON.stringify({order_id:orderId})});
  let d=null;try{d=await res.json()}catch{}
  return {status:res.status,data:d};
 }
 function newKey(){const a=new Uint8Array(16);crypto.getRandomValues(a);return 'k'+Array.from(a,x=>x.toString(16).padStart(2,'0')).join('')}
 window.NRS={auth,db,runWorker,runAudit,newKey,NrsError,config:C};
})();
