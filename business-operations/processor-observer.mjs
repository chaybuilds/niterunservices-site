// Read-only processor observation. Never create, capture, refund, transfer or pay out.
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9]+$').test(x);
const uid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const money=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function processorObservation(visit,pi){
 if(!uid(visit.visit_id)||!id(visit.payment_intent,'pi')||!money(visit.price_cents)||visit.price_cents===0||visit.charged_cents!==visit.price_cents)throw Error('Invalid recorded visit');
 const fallback={payment_intent:visit.payment_intent,charge_id:null,state:'unverified',gross_cents:0,fee_cents:0,net_cents:0,refund_cents:0,live_processor_verified:false};
 if(!object(pi)||pi.id!==visit.payment_intent||pi.livemode!==true||pi.metadata?.nrs_visit_id!==visit.visit_id||pi.currency!=='usd'||pi.amount!==visit.price_cents||pi.amount_received!==visit.price_cents||pi.status!=='succeeded')return fallback;
 const c=pi.latest_charge;
 if(!object(c)||!id(c.id,'ch')||c.livemode!==true||c.payment_intent!==pi.id||c.currency!=='usd'||c.paid!==true||c.captured!==true||c.amount!==visit.price_cents||c.amount_captured!==visit.price_cents||!money(c.amount_refunded)||typeof c.refunded!=='boolean'||typeof c.disputed!=='boolean')return fallback;
 const result={...fallback,charge_id:c.id,gross_cents:c.amount,refund_cents:c.amount_refunded,live_processor_verified:true};
 if(c.disputed)return {...result,state:'disputed'};
 if(c.refunded||c.amount_refunded>0)return {...result,state:'refunded'};
 const b=c.balance_transaction;
 if(!object(b)||b.currency!=='usd'||b.source!==c.id||b.type!=='charge'||b.amount!==c.amount||!money(b.fee)||!money(b.net)||b.amount!==b.fee+b.net)return {...result,state:'unverified',live_processor_verified:false};
 if(b.status==='pending')return {...result,state:'pending',fee_cents:b.fee};
 if(b.status!=='available')return {...result,state:'unverified',live_processor_verified:false};
 return {...result,state:'available',fee_cents:b.fee,net_cents:b.net};
}
async function readJSON(fetcher,url,options){
 const r=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Processor observation request failed');
 const body=await r.text();if(body.length>1000000)throw Error('Oversized response');
 return JSON.parse(body);
}
export function createProcessorReader({env=process.env,fetcher=fetch}={}){
 const service=env.NRS_CE_SUPABASE_SERVICE_KEY,stripe=env.NRS_CE_STRIPE_READ_KEY,url=env.NRS_CE_SUPABASE_URL;
 const enabled=env.NRS_CE_READ_ONLY_RECONCILIATION==='true';
 async function tick(limit=5){
  if(!enabled)return {state:'disabled',observed:0,charges:0,external_commercial_actions:0};
  if(!service||!stripe?.startsWith('rk_live_')||typeof url!=='string'||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))throw Error('Use a restricted live read-only Stripe key and explicit server-side Supabase configuration');
  const rpc=(name,args)=>readJSON(fetcher,url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:service,...(service.startsWith('sb_secret_')?{}:{authorization:'Bearer '+service}),'content-type':'application/json'},body:JSON.stringify(args)});
  const rows=await rpc('nrs_ce_processor_candidates',{p_limit:Math.max(1,Math.min(20,Number.isInteger(limit)?limit:5))});
  if(!Array.isArray(rows)||rows.length>20)throw Error('Invalid candidate response');
  let observed=0,unavailable=0;
  for(const v of rows){
   if(!uid(v.visit_id)||!id(v.payment_intent,'pi'))throw Error('Invalid candidate identity');
   let snapshot;
   try{const data=await readJSON(fetcher,'https://api.stripe.com/v1/payment_intents/'+encodeURIComponent(v.payment_intent)+'?expand%5B%5D=latest_charge.balance_transaction',{method:'GET',headers:{authorization:'Bearer '+stripe,accept:'application/json'}});
    snapshot=processorObservation(v,data);
   }catch{snapshot=processorObservation(v,null);unavailable++}
   await rpc('nrs_ce_observe_payment',{p_visit:v.visit_id,p_snapshot:snapshot});observed++;
  }
  return {state:'complete',observed,unavailable,charges:0,external_commercial_actions:0};
 }
 return {tick};
}
