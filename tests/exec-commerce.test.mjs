import test from 'node:test';
import assert from 'node:assert/strict';
import {modelConfig,costCents,withinBudget,personalizePrompt,parseDraft,backoffMinutes} from '../supabase/functions/nrs-executive/exec-logic.ts';
import {verifyStripeSignature,hmacHex,stripeMode,checkoutParams} from '../supabase/functions/nrs-commerce/stripe-logic.ts';
const env=(o)=>(k)=>o[k];
test('model is not configured without a key (honest skip)',()=>{
 assert.equal(modelConfig(env({})),null);
 const c=modelConfig(env({ANTHROPIC_API_KEY:'x',NRS_MODEL_IN_CENTS_PER_MTOK:'300'}));
 assert.equal(c.inCentsPerMTok,300);assert.equal(c.outCentsPerMTok,500);
});
test('cost and budget guard',()=>{
 const c=modelConfig(env({ANTHROPIC_API_KEY:'x'}));
 assert.equal(costCents(c,1_000_000,0),100);assert.equal(costCents(c,1000,200),1);
 assert.equal(withinBudget(c,0,0),false);assert.equal(withinBudget(c,500,0),true);assert.equal(withinBudget(c,500,500),false);
});
const ctx={business:'Ex Dental',website:'https://ex.com',brand:'Cape Fear Web',audit_score:41,findings:[{severity:'critical',title:'No HTTPS',impact:'Browsers warn visitors.',fix:'Install TLS.'},{severity:'pass',title:'Fast'}],lessons:['Refund issued once'],draft:{subject:'s',body:'b'}};
test('prompt carries only verified findings and rules',()=>{
 const p=personalizePrompt(ctx);
 assert.match(p,/No HTTPS/);assert.doesNotMatch(p,/Fast/);assert.match(p,/no prices, guarantees/);assert.match(p,/Refund issued once/);
 assert.match(personalizePrompt({...ctx,audit_score:null,findings:[]}),/Do not claim any specific website problems/);
});
test('model output validation blocks prices, guarantees and invented scores',()=>{
 const body='Hi Ex Dental team, I ran a check of your website and found that it does not load over HTTPS, so browsers warn visitors. Want the full report? [Your name]';
 assert.deepEqual(parseDraft(JSON.stringify({subject:'Ex Dental: one quick website fix',body}),ctx),{subject:'Ex Dental: one quick website fix',body});
 assert.equal(parseDraft('no json',ctx),null);
 assert.equal(parseDraft(JSON.stringify({subject:'We guarantee results',body}),ctx),null);
 assert.equal(parseDraft(JSON.stringify({subject:'Only $99 this week',body}),ctx),null);
 assert.equal(parseDraft(JSON.stringify({subject:'Your site check',body:body+' It scored 40/100.'}),{...ctx,audit_score:null}),null);
 assert.equal(backoffMinutes(1),10);assert.equal(backoffMinutes(2),20);
});
test('stripe signatures: valid, tampered, stale, missing',async()=>{
 const raw='{"id":"evt_1"}';const t=1_800_000_000;const sig=await hmacHex('whsec_x',`${t}.${raw}`);
 assert.equal(await verifyStripeSignature(raw,`t=${t},v1=${sig}`,'whsec_x',t),true);
 assert.equal(await verifyStripeSignature(raw+' ',`t=${t},v1=${sig}`,'whsec_x',t),false);
 assert.equal(await verifyStripeSignature(raw,`t=${t},v1=${sig}`,'whsec_x',t+301),false);
 assert.equal(await verifyStripeSignature(raw,null,'whsec_x',t),false);
 assert.equal(await verifyStripeSignature(raw,`t=${t},v1=${sig}`,'',t),false);
});
test('live keys refused unless explicitly enabled',()=>{
 assert.equal(stripeMode(undefined,undefined).reason,'payments_not_configured');
 assert.equal(stripeMode('sk_live_abc',undefined).ok,false);
 assert.equal(stripeMode('sk_live_abc','true').ok,true);
 assert.deepEqual(stripeMode('sk_test_abc',undefined),{ok:true,live:false});
 assert.equal(stripeMode('pk_test_abc',undefined).ok,false);
});
test('checkout carries exact amount and quote id',()=>{
 const p=checkoutParams({id:'q1',total_cents:12900,client_name:'Ex',client_email:'a@b.co',brand:'Cape Fear Web'},'ab'.repeat(24));
 assert.equal(p.get('line_items[0][price_data][unit_amount]'),'12900');assert.equal(p.get('metadata[nrs_quote_id]'),'q1');
 assert.equal(p.get('payment_intent_data[metadata][nrs_quote_id]'),'q1');assert.match(p.get('success_url'),/^https:\/\/niterunservices\.com\/q\/\?t=/);
});
