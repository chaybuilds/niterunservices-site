import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceInsights,summarizeLedger,latestRequest} from '../assets/workspace-insights.js';
const ws='business-a';
const row=(v)=>({workspace_id:ws,...v});
const base=()=>({ws:{id:ws,role:'owner',paused:false},ctl:{global_execution_enabled:true},profile:row({brand_name:'Test Agency'}),inst:[row({id:'service',status:'active'})],obj:[row({id:'objective',instance_id:'service',status:'active'})],runs:[],opps:[],aps:[],orders:[],offerings:[],props:[],fin:[],catalog:[{id:'website-audit',open:true},{id:'website',open:false}],dist:[]});
test('next actions use available offers and runnable objectives',()=>{
 const s=base();s.offerings=[row({source:'wholesale',item_id:'website',active:true})];
 let result=workspaceInsights(s);
 assert.equal(result.counts.readyOffers,0);
 assert.ok(result.actions.some(a=>a.key==='offerings'));
 assert.ok(result.actions.some(a=>a.key==='research'));
 s.offerings.push(row({source:'wholesale',item_id:'website-audit',active:true}));
 result=workspaceInsights(s);
 assert.equal(result.counts.readyOffers,1);
 assert.ok(!result.actions.some(a=>a.key==='offerings'));
});
test('execution suggestions fail closed when paused, unknown or read-only',()=>{
 for(const change of [{ctl:null},{ctl:{global_execution_enabled:false}},{ws:{id:ws,role:'member'}},{ws:{id:ws,role:'owner',paused:true}}]){
  const s={...base(),...change};s.runs=[row({state:'failed',attempts:1,max_attempts:3})];s.orders=[row({status:'failed',attempts:1,max_attempts:3})];
  const keys=workspaceInsights(s).actions.map(a=>a.key);
  assert.ok(!keys.some(k=>['retry','research','orders'].includes(k)));
 }
});
test('priority and evidence use only the selected workspace',()=>{
 const s=base();
 s.aps=[row({status:'pending'}),{workspace_id:'business-b',status:'pending'}];
 s.orders=[row({id:'order1',status:'delivered',deliverable_id:'doc1',retail_cents:10000})];
 s.fin=[{workspace_id:'business-b',order_id:'order1',kind:'revenue',verification:'verified',amount_cents:10000}];
 s.props=[row({status:'proposed'})];
 const result=workspaceInsights(s);
 assert.equal(result.counts.pendingApprovals,1);
 assert.ok(result.actions.some(a=>a.key==='payment'));
 assert.equal(result.finance.verified.revenue,0);
 assert.ok(result.actions.findIndex(a=>a.key==='approvals')<result.actions.findIndex(a=>a.key==='proposals'));
 s.fin.push(row({order_id:'order1',kind:'revenue',verification:'reported',amount_cents:10000}));
 assert.ok(!workspaceInsights(s).actions.some(a=>a.key==='payment'));
});
test('financial arithmetic separates reported and verified, includes costs/refunds and excludes foreign rows',()=>{
 const data=[row({kind:'revenue',amount_cents:10000,verification:'reported'}),row({kind:'revenue',amount_cents:20000,verification:'verified'}),row({kind:'refund',amount_cents:2000,verification:'verified'}),row({kind:'wholesale_cost',amount_cents:7000,verification:'verified'}),row({kind:'expense',amount_cents:1000,verification:'reported'}),row({kind:'commission_income',amount_cents:3000,verification:'reported'}),row({kind:'revenue',amount_cents:1,verification:'unknown'}),{workspace_id:'business-b',kind:'revenue',amount_cents:100000,verification:'verified'}];
 const f=summarizeLedger(data,ws);
 assert.equal(f.reported.net,12000);assert.equal(f.verified.net,11000);assert.equal(f.combined.net,23000);assert.equal(f.excluded,1);assert.equal(f.count,7);
 assert.equal(summarizeLedger(Array.from({length:500},()=>row({kind:'revenue',amount_cents:0,verification:'reported'})),ws).mayBeTruncated,true);
});
test('running tasks do not trigger another research suggestion',()=>{
 const s=base();s.runs=[row({state:'running',objective_id:'objective'})];
 assert.equal(workspaceInsights(s).counts.working,1);
 assert.ok(!workspaceInsights(s).actions.some(a=>a.key==='research'));
});
test('request generations prevent stale responses',()=>{
 const r=latestRequest(),first=r.begin(),second=r.begin();
 assert.equal(r.isCurrent(first),false);assert.equal(r.isCurrent(second),true);
});
