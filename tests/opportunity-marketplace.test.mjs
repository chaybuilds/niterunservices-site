import test from 'node:test';
import assert from 'node:assert/strict';
import {marketplace,filterMarket,selectionCommand} from '../assets/opportunity-marketplace.js';
const ws='fixture-a',row=v=>({workspace_id:ws,...v});
const base=()=>({
 ws:{id:ws,role:'owner',paused:false},ctl:{global_execution_enabled:true},profile:row({business_type:'digital-agency'}),
 inst:[row({id:'inst',status:'active'})],obj:[row({id:'obj',instance_id:'inst',status:'active'})],
 defs:[{id:'digital-agency',name:'Digital agency',availability:'staging_pilot',definition:{tagline:'Agency'}},{id:'brokerage',name:'Brokerage',availability:'in_development',definition:{tagline:'Brokerage'}}],
 catalog:[{id:'website-audit',name:'Website audit',open:true,billing:'one_time',wholesale_cents:4900,retail_cents:12900},{id:'business-website',name:'Website production',open:false,billing:'one_time',wholesale_cents:49900,retail_cents:129900}],
 caps:[{id:'production.website_audit',maturity:'tested'}],dist:[],offerings:[],opps:[],aps:[],orders:[],fin:[],props:[]
});
const find=(m,id)=>m.cards.find(c=>c.id===id);
test('new accounts can browse and choose a real pilot starting point without a workspace',()=>{
 const s=base();delete s.ws;
 s.opps=[row({id:'private',name:'Private prospect',status:'new'})];
 const m=marketplace(s);
 assert.equal(m.hasWorkspace,false);assert.equal(m.counts.pilot,2);assert.equal(m.counts.prospect,0);
 assert.equal(m.next.id,'service:website-audit');
 assert.deepEqual(m.next.action,{kind:'setup',label:'Start with this service',model:'digital-agency',itemId:'website-audit'});
 assert.equal(find(m,'model:brokerage').action,null);
 assert.equal(m.buyerRequestsEnabled,false);
 assert.throws(()=>selectionCommand(s,'service:website-audit',12900));
});
test('catalog availability never creates a worker or permits a planned offering to start',()=>{
 const s=base();s.catalog[1].open=true;
 assert.equal(find(marketplace(s),'service:business-website').status,'planned');
 s.caps[0].maturity='planned';assert.equal(find(marketplace(s),'service:website-audit').status,'planned');
 assert.throws(()=>selectionCommand(s,'service:website-audit',12900));
 s.caps[0].maturity='tested';s.catalog[0].open=false;
 assert.equal(marketplace(s).counts.pilot,0);
});
test('selection is scoped, explicit, idempotent at the existing upsert boundary, and rechecked against current state',()=>{
 const s=base();
 assert.deepEqual(selectionCommand(s,'service:website-audit',14900),{p_workspace:ws,p_source:'wholesale',p_item:'website-audit',p_retail_cents:14900,p_active:true});
 for(const price of [-1,1.25,NaN,10000001])assert.throws(()=>selectionCommand(s,'service:website-audit',price));
 assert.throws(()=>selectionCommand(s,'service:business-website',500));
 s.offerings=[row({source:'wholesale',item_id:'website-audit',active:true,retail_cents:14900})];
 const c=find(marketplace(s),'service:website-audit');
 assert.equal(c.active,true);assert.equal(c.retail,14900);assert.equal(c.action.href,'#workforce');
 assert.throws(()=>selectionCommand(s,'service:website-audit',14900));
});
test('manager, pause, model, completeness and capability guards fail closed',()=>{
 for(const change of [{ws:{id:ws,role:'member',paused:false}},{ws:{id:ws,role:'owner',paused:true}},{ctl:null},{ctl:{global_execution_enabled:false}},{profile:row({business_type:'brokerage'})},{obj:[]},{caps:[]}]){
  assert.throws(()=>selectionCommand({...base(),...change},'service:website-audit',12900));
 }
 const s=base();s.profile={workspace_id:'other',business_type:'digital-agency'};assert.equal(marketplace(s).ready,false);
});
test('distribution feed only includes authorized listings with agreement references; no operator entitlement or checkout',()=>{
 const s=base();s.dist=[{id:'valid',product_name:'Partner product',partner_name:'Partner',status:'authorized',agreement_ref:'signed-ref',commission_description:'Contract terms'},{id:'missing',product_name:'Missing',status:'authorized',agreement_ref:''},{id:'paused',product_name:'Paused',status:'paused',agreement_ref:'ref'}];
 const m=marketplace(s);assert.equal(m.counts.authorized,1);const c=find(m,'partner:valid');assert.equal(c.action.href,'#network');assert.match(c.detail,/not operator-specific sales authority/);
 assert.throws(()=>selectionCommand(s,c.id,0));
});
test('urgent scoped prospect work precedes catalog selection; no fabricated demand or foreign records',()=>{
 const s=base();s.opps=[row({id:'a',name:'Dental',status:'qualified',score:88,website_verified:true,evidence_id:'e'}),row({id:'r',name:'Rejected',status:'rejected'}),{workspace_id:'other',id:'b',name:'Foreign',status:'new'}];
 s.aps=[row({opportunity_id:'a',status:'pending'})];s.props=[row({id:'p',title:'Test a niche',rationale:'Hypothesis',status:'proposed'}),{workspace_id:'other',id:'q',title:'Foreign proposal',status:'proposed'}];
 const m=marketplace(s);
 assert.equal(m.next.id,'prospect:a');assert.equal(m.next.action.href,'#pipeline');assert.match(m.next.detail,/not a buyer request/);
 assert.equal(m.counts.prospect,1);assert.equal(m.counts.proposal,1);assert.equal(find(m,'prospect:b'),undefined);assert.equal(find(m,'proposal:q'),undefined);
 assert.equal(filterMarket(m,'dental','prospects','prospect').length,1);
 assert.equal(filterMarket(m,'','services','planned').length,1);assert.deepEqual(filterMarket(m,'','fake','all'),[]);
});
