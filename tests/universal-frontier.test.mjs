import test from 'node:test';import assert from 'node:assert/strict';
import {createUniversalGateway,reserveEstimate,parseCouncilResult,verifyEndpoint,makeRequest} from '../business-operations/universal-frontier.mjs';
const job='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',period='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',fence='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const draft={draft:'Please confirm the appointment time.',needs_review:true,review_reason:'Confirm the appointment with the customer.'},critic={verdict:'agree',reason:'Requests confirmation without asserting facts.'};
const c1={ok:true,job_id:job,leg:1,model:'openai/gpt-5',provider:'openai',input_limit:8192,output_limit:800,input_microusd:1.25,output_microusd:10,reserve_cents:2,brief:'Request a confirmed appointment time for review.',draft:null};
const c2={...c1,leg:2,model:'google/gemini-3-flash',provider:'vertex',input_microusd:0.5,output_microusd:3,reserve_cents:1,draft};
const env={NRS_UF_LIVE_ENABLED:'true',NRS_BO_PROVIDER_BUDGET_VERIFIED:'true',NRS_BO_SUPABASE_SERVICE_KEY:'fixture',NRS_BO_AI_GATEWAY_KEY:'fixture',NRS_BO_STRIPE_SECRET_KEY:'sk_live_fixture'};
function mock(mode='agree'){
 const requests=[],records=[],starts=[];let settled=false;
 const response=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
 const fetcher=async(url,opts)=>{
  const u=new URL(url),p=opts.body?JSON.parse(opts.body):null;requests.push({path:u.pathname,body:p,method:opts.method});
  if(u.pathname.endsWith('/nrs_uf_candidates'))return response([{job_id:job,period_id:period}]);
  if(u.pathname.endsWith('/nrs_uf_claim'))return response({ok:true,job_id:job,period_id:period,fence,reserved_cents:3});
  if(u.pathname.endsWith('/nrs_uf_start')){if(p.p_dispatch)starts.push(p.p_leg);return response(p.p_leg===1?c1:c2)}
  if(u.pathname.endsWith('/endpoints')){
   const c=u.pathname.includes('gpt-5')?c1:c2;
   return response({endpoints:[{provider_name:c.provider,status:0,context_length:400000,max_completion_tokens:128000,supported_parameters:['response_format'],has_zdr:mode!=='bad_endpoint',has_no_training:true,tags:['structured-output'],pricing:{prompt:String(c.input_microusd/1e6),completion:String(c.output_microusd/1e6)}}]})
  }
  if(u.pathname.endsWith('/chat/completions')){
   if(mode==='timeout')throw Error('timeout');
   const first=p.model===c1.model;return response({id:first?'generation_1':'generation_2',choices:[{finish_reason:'stop',message:{content:JSON.stringify(first?draft:mode==='disagree'?{...critic,verdict:'disagree'}:critic)}}]})
  }
  if(u.pathname.endsWith('/generation')){
   const id=u.searchParams.get('id'),c=id==='generation_1'?c1:c2;return response({data:{id,model:c.model,provider_name:c.provider,is_byok:false,tokens_prompt:100,tokens_completion:100,billable_web_search_calls:0,total_cost:mode==='overrun'?0.10:0.005}})
  }
  if(u.pathname.endsWith('/nrs_uf_record')){records.push(p);return response(true)}
  if(u.pathname.endsWith('/nrs_uf_settle')){settled=true;return response({state:starts.length!==records.length?'uncertain':records.length===2&&records[1].p_result?.verdict==='agree'?'review':'blocked'})}
  throw Error('Unexpected request '+u.pathname)
 };
 return {requests,records,starts,get settled(){return settled},fetcher}
}
test('reservation conservative, schema and endpoint reject unqualified routes',()=>{
 assert.equal(reserveEstimate({inputLimit:8192,outputLimit:800,inputMicrousd:1.25,outputMicrousd:10}),2);
 assert.throws(()=>parseCouncilResult(JSON.stringify({...draft,draft:'Payment was processed.'}),1));
 assert.throws(()=>parseCouncilResult(JSON.stringify({...critic,tool:'send'}),2));
 assert.equal(verifyEndpoint(c1,{provider:c1.provider,has_zdr:false,has_no_training:true,tags:['structured-output'],pricing:{prompt:'.00000125',completion:'.00001'}}),false);
 assert.throws(()=>makeRequest({...c1,brief:'Send a message to customer@example.com'}));
 assert.equal(makeRequest(c2).providerOptions.gateway.only[0],'vertex');
});
test('disabled default makes no network calls',async()=>{const m=mock(),r=await createUniversalGateway({env:{},fetcher:m.fetcher}).tick();assert.equal(r.state,'blocked');assert.equal(m.requests.length,0)});
test('two exact models, per-leg permits, independent cost receipts, review only',async()=>{const m=mock();let refreshed=0;const r=await createUniversalGateway({env,fetcher:m.fetcher,refreshFunding:async()=>{refreshed++;return {state:'funded'}}}).tick();assert.equal(r.state,'review');assert.equal(refreshed,4);assert.deepEqual(m.starts,[1,2]);assert.equal(m.records.length,2);assert.equal(m.records[0].p_cost,1);assert.equal(m.records[1].p_generation,'generation_2');assert.equal(m.requests.filter(x=>x.path.endsWith('/chat/completions')).length,2);assert.ok(m.settled)});
for(const mode of ['bad_endpoint','timeout','overrun','disagree'])test('fail closed: '+mode,async()=>{const m=mock(mode),r=await createUniversalGateway({env,fetcher:m.fetcher,refreshFunding:async()=>({state:'funded'})}).run(job,period);assert.equal(r.state,mode==='timeout'?'uncertain':'blocked');assert.equal(m.requests.filter(x=>x.path.endsWith('/chat/completions')).length,mode==='bad_endpoint'?0:mode==='disagree'?2:1);assert.ok(m.settled)});
