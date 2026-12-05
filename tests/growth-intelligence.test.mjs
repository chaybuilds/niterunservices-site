import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRequest,sourceFromSearch,rankMarkets,marketDecision,CHANNEL_ACTIONS} from '../assets/growth-intelligence.mjs';
const key='11111111-1111-4111-8111-111111111111';
const request={category:'cleaning',city:' Wilmington ',state:'nc',zip:'28401',need:'Recurring cleaning every two weeks',name:'Test Person',email:'TEST@example.test',timing:'week',cadence:'recurring',source:'google_maps',consent:true,trap:''};
test('request validation and explicit consent',()=>{
 const p=normalizeRequest(request,key);assert.equal(p.p_city,'Wilmington');assert.equal(p.p_email,'test@example.test');assert.equal(p.p_state,'NC');assert.equal(p.p_source,'google_maps');
 for(const change of [{consent:false},{trap:'spam'},{state:'ZZ'},{zip:'123456'},{category:'fake'},{need:'short'}])assert.throws(()=>normalizeRequest({...request,...change},key));
});
test('source attribution accepts only known channels',()=>{
 assert.equal(sourceFromSearch('?src=google_search'),'google_search');assert.equal(sourceFromSearch('?src=javascript:bad'),'direct');assert.equal(sourceFromSearch(''),'direct');
 assert.equal(CHANNEL_ACTIONS.length,5);
});
test('market priority is evidence-first and never launch permission',()=>{
 const base={category:'cleaning',city:'wilmington',state:'NC',requests:10,qualified:6,uncovered_qualified:4,active_storefronts:1,providers_with_current_docs:0,card_enabled:0};
 assert.equal(marketDecision(base).phase,'supply');
 assert.equal(marketDecision({...base,providers_with_current_docs:3}).phase,'payments');
 assert.equal(marketDecision({...base,providers_with_current_docs:3,card_enabled:1}).phase,'proof');
 const d=marketDecision({...base,providers_with_current_docs:3,card_enabled:1,processor_paid_records:10});assert.equal(d.phase,'design');assert.equal(d.launchAuthorized,false);
 const rows=rankMarkets([base,{...base,category:'lawn',qualified:2,uncovered_qualified:2,active_storefronts:0},{...base,state:'ZZ'}]);assert.equal(rows.length,2);assert.equal(rows[0].category,'cleaning');
});
test('low evidence markets prompt validation and not expansion',()=>{
 assert.equal(marketDecision({requests:2,qualified:1}).phase,'validate');
 assert.equal(marketDecision({requests:2,qualified:0,unreviewed:2}).phase,'review');
 assert.equal(marketDecision({requests:0}).phase,'observe');
 assert.equal(marketDecision({requests:6,qualified:5}).phase,'design');
});
