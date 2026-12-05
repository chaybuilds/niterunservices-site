import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntime,stripeSnapshot,sandboxCheckoutParams,parseResult,safeBrief} from '../business-operations/frontier-runtime.mjs';
import {cohortEconomics,rankProspects,taskRoute,RESEARCH_SIGNALS} from '../assets/bo-acquisition.mjs';
import {periodEconomics,serviceEvidence} from '../assets/bo-intelligence.mjs';
const id='11111111-1111-4111-8111-111111111111',cid='22222222-2222-4222-8222-222222222222',ws='33333333-3333-4333-8333-333333333333',job='44444444-4444-4444-8444-444444444444',fence='55555555-5555-4555-8555-555555555555';
const period={id,contract_id:cid,workspace_id:ws,session_id:'cs_live_fixture',agreed_cents:150000,frozen:false};
const metadata={nrs_bo_period:id,nrs_bo_contract:cid,nrs_bo_workspace:ws};
const paid={id:period.session_id,livemode:true,metadata,payment_status:'paid',status:'complete',mode:'payment',currency:'usd',amount_total:150000,amount_subtotal:150000,
 payment_intent:{id:'pi_fixture',metadata,status:'succeeded',currency:'usd',amount_received:150000,amount:150000,livemode:true,
 latest_charge:{id:'ch_fixture',paid:true,captured:true,currency:'usd',amount:150000,amount_captured:150000,livemode:true,payment_intent:'pi_fixture',refunded:false,amount_refunded:0,disputed:false,
 balance_transaction:{status:'available',currency:'usd',source:'ch_fixture',amount:150000,fee:4500,net:145500,type:'charge'}}}};
const result={draft:'We need to check availability before confirming.',needs_review:true,review_reason:'No verified calendar source.'};
const env={NRS_BO_SUPABASE_SERVICE_KEY:'fixture',NRS_BO_STRIPE_SECRET_KEY:'sk_live_fixture',NRS_BO_AI_GATEWAY_KEY:'fixture',NRS_BO_LIVE_FRONTIER_ENABLED:'true',NRS_BO_PROVIDER_BUDGET_VERIFIED:'true',NRS_BO_APPROVED_MODEL:'fixture/frontier',NRS_BO_APPROVED_PROVIDER:'fixture'};
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
function harness({funding='funded',failCost=false,brief='Draft an acknowledgement asking for availability.',claim=true,output=result}={}){
 const calls=[];let settled=null;
 const fetcher=async(url,opt)=>{const u=new URL(url),body=opt.body?JSON.parse(opt.body):null;calls.push({url,body,method:opt.method});assert.equal(opt.redirect,'error');
  if(u.hostname.endsWith('supabase.co')){
   if(u.pathname.endsWith('nrs_bo_processor_context'))return json(period);
   if(u.pathname.endsWith('nrs_bo_observe_funding')){assert.equal(body.p_snapshot.processor_confirmed,true);return json({state:funding})}
   if(u.pathname.endsWith('nrs_bo_worker_candidates'))return json([{job_id:job,period_id:id}]);
   if(u.pathname.endsWith('nrs_bo_claim_frontier'))return json(claim?{ok:true,job_id:job,fence,model_id:'fixture/frontier',max_completion_tokens:800,reserved_cents:50,brief}:{ok:false,reason:'budget'});
   if(u.pathname.endsWith('nrs_bo_finish_frontier')){settled=body;return json({state:body.p_cost_cents==null?'uncertain':body.p_result?'review':'blocked',charged_cents:body.p_cost_cents})}
  }
  if(u.hostname==='api.stripe.com'){assert.match(u.searchParams.get('expand[]'),/balance_transaction/);return json(paid)}
  if(u.pathname==='/v1/models')return json({data:[{id:'fixture/frontier'}]});
  if(u.pathname==='/v1/chat/completions'){assert.equal(body.tools,undefined);assert.equal(body.max_completion_tokens,800);assert.equal(body.providerOptions.gateway.zeroDataRetention,true);assert.deepEqual(body.providerOptions.gateway.only,['fixture']);return json({id:'gen_fixture',choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]})}
  if(u.pathname==='/v1/generation')return failCost?new Response('{}',{status:404}):json({data:{id:'gen_fixture',model:'fixture/frontier',provider_name:'fixture',is_byok:false,total_cost:0.00123}});
  throw Error('Unexpected fixture route');
 };
 return {calls,fetcher,get settled(){return settled}};
}
test('Stripe requires exact bound, available, captured, undisputed processor funds',()=>{
 assert.equal(stripeSnapshot(period,paid).processor_confirmed,true);
 for(const modify of [s=>s.metadata.nrs_bo_contract=ws,s=>s.payment_status='unpaid',s=>s.payment_intent.latest_charge.amount_refunded=100,s=>s.payment_intent.latest_charge.disputed=true,s=>s.payment_intent.latest_charge.balance_transaction.status='pending',s=>s.payment_intent.amount_received=1,s=>s.livemode=false]){const s=structuredClone(paid);modify(s);assert.equal(stripeSnapshot(period,s).processor_confirmed,false)}
 const params=sandboxCheckoutParams({...period,session_id:null});assert.equal(params.get('metadata[nrs_bo_period]'),id);assert.equal(params.get('payment_intent_data[metadata][nrs_bo_contract]'),cid);
});
test('disabled and unfunded runtime makes zero model calls',async()=>{
 let h=harness();assert.equal((await createRuntime({env:{},fetcher:h.fetcher}).runFrontierJob(job,id)).state,'blocked');assert.equal(h.calls.length,0);
 h=harness({funding:'sandbox'});assert.equal((await createRuntime({env,fetcher:h.fetcher}).runFrontierJob(job,id)).state,'blocked');assert.ok(!h.calls.some(c=>c.url.includes('ai-gateway')));
 h=harness({claim:false});assert.equal((await createRuntime({env,fetcher:h.fetcher}).runFrontierJob(job,id)).state,'blocked');assert.ok(!h.calls.some(c=>c.url.endsWith('/chat/completions')));
});
test('funded synthetic dispatch uses one model call and independently reconciles cost',async()=>{
 const h=harness();const r=await createRuntime({env,fetcher:h.fetcher,wait:async()=>{}}).runFrontierJob(job,id);
 assert.equal(r.state,'review');assert.equal(h.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1);assert.equal(h.settled.p_fence,fence);assert.equal(h.settled.p_cost_cents,1);assert.deepEqual(h.settled.p_result,result);
});
test('unreconciled cost holds reservation, malformed draft is blocked, no retry',async()=>{
 let h=harness({failCost:true});let r=await createRuntime({env,fetcher:h.fetcher,wait:async()=>{}}).runFrontierJob(job,id);assert.equal(r.state,'uncertain');assert.equal(h.settled.p_cost_cents,null);assert.equal(h.settled.p_generation,'gen_fixture');assert.equal(h.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1);
 h=harness({output:{...result,draft:'Your refund has been issued.'}});r=await createRuntime({env,fetcher:h.fetcher}).runFrontierJob(job,id);assert.equal(r.state,'blocked');assert.equal(h.settled.p_cost_cents,1);assert.equal(h.settled.p_result,null);
 h=harness({brief:'Process this task password: abc123xyz'});r=await createRuntime({env,fetcher:h.fetcher}).runFrontierJob(job,id);assert.equal(r.state,'uncertain');assert.ok(!h.calls.some(c=>c.url.endsWith('/chat/completions')));
 assert.equal(safeBrief('Email john@example.test to confirm'),false);assert.throws(()=>parseResult(JSON.stringify({...result,send:true})));
});
test('cohort intelligence reports unknown rather than inventing conversion probabilities',()=>{
 const p={estimated_fee_cents:150000,estimated_cost_cents:90000,acquisition_cost_cents:5000,downside_cents:10000};assert.equal(cohortEconomics(p,{}).ev_cents,null);
 const e=cohortEconomics(p,{live_funded:2,closed_lost:8});assert.equal(e.resolved,10);assert.equal(e.probability,.2);assert.equal(e.ev_cents,-1000);assert.ok(e.low<.2&&e.high>.2);assert.equal(RESEARCH_SIGNALS.length,6);
 assert.equal(rankProspects(RESEARCH_SIGNALS,[],new Date('2026-12-06')).length,6);
 assert.equal(taskRoute('response_draft',{authorized:true,funded:false,qualifiedModel:true}).route,'human');assert.equal(taskRoute('response_draft',{authorized:true,funded:true,qualifiedModel:true}).route,'frontier_review');assert.equal(taskRoute('workload_report',{authorized:true}).route,'deterministic');
});
test('planning metrics distinguish confirmed net, reserved costs and customer outcomes',()=>{
 const e=periodEconomics({id,verified_live:true,funding_state:'funded',net_cents:1000,other_reserve_cents:500,model_cap_cents:300},[{period_id:id,state:'review',charged_cents:50},{period_id:id,state:'uncertain',reserved_cents:100,charged_cents:0}]);assert.equal(e.available,150);
 assert.equal(serviceEvidence([],[],[{id}],[]).meanRating,null);assert.equal(serviceEvidence([],[],[{id}],[{rating:2,outcome:'rework_requested'}]).rework,1);
});
