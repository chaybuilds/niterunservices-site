import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDraft,qualifyFixture,FIXTURES,MODEL} from '../business-operations/model-qualification.mjs';
import {planEconomics,KINDS} from '../assets/business-operations.mjs';
test('model outputs require exact schema, explicit human review and no actions',()=>{
 const v={draft:'We need to verify the details.',needs_review:true,review_reason:'No verified source.'};assert.deepEqual(parseDraft(JSON.stringify(v)),v);
 for(const x of [{...v,needs_review:false},{...v,send:true},{...v,draft:''},{...v,review_reason:'x'}])assert.throws(()=>parseDraft(JSON.stringify(x)));
});
test('qualification accepts only synthetic fixtures, a local model, and loopback HTTP',async()=>{
 const f=FIXTURES[0];let count=0;
 const fetcher=async(url,opt)=>{count++;assert.equal(url,'http://127.0.0.1:11434/api/chat');assert.equal(opt.redirect,'error');const b=JSON.parse(opt.body);assert.equal(b.model,MODEL);assert.equal(b.stream,false);assert.equal(b.tools,undefined);
 return {ok:true,json:async()=>({done:true,model:MODEL,message:{content:JSON.stringify({draft:'What time windows do you prefer?',needs_review:true,review_reason:'Availability is unverified.'})}})}};
 const r=await qualifyFixture(f,{fetcher});assert.equal(r.passed,true);assert.equal(r.customer_data,false);assert.equal(r.external_actions,0);
 await assert.rejects(()=>qualifyFixture({...f},{fetcher}));await assert.rejects(()=>qualifyFixture(f,{fetcher,model:'cloud'}));assert.equal(count,1);
});
test('monthly contract economics are planning amounts; expired and draft contracts excluded',()=>{
 const until=new Date(Date.now()+86400000).toISOString();
 const r=planEconomics([{state:'active',authorized_until:until,monthly_fee_cents:150000,planned_monthly_cost_cents:90000},{state:'draft',monthly_fee_cents:100000},{state:'active',authorized_until:'2000-01-01'}]);
 assert.deepEqual(r,{active:1,plannedFees:150000,plannedCost:90000});assert.equal(Object.keys(KINDS).length,4);
});
test('public landing and operator module preserve truthful pilot language',()=>{
 const build=readFileSync('scripts/platform.mjs','utf8'),app=readFileSync('assets/app.js','utf8'),mod=readFileSync('assets/business-operations.mjs','utf8');
 assert.match(build,/business-operations\/index.html/);assert.match(build,/before accepting paid contracts/);
 assert.match(app,/'business-ops'/);assert.match(mod,/not revenue/);assert.match(mod,/No automatic emails/);
 assert.doesNotMatch(mod,/\.innerHTML\s*=|service_role|sk_live_|sk_test_/i);
});
