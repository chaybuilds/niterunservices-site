import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const [major,minor]=process.versions.node.split('.').map(Number);
test('authenticated mission API schedules an automatic durable discovery job',{skip:major<22||(major===22&&minor<13)},async()=>{
 const {openPilotStore}=await import('../commercial-network/pilot-store.mjs');
 const {createPilotServer}=await import('../commercial-network/pilot-server.mjs');
 const {startWorkforceLoop}=await import('../commercial-network/workforce.mjs');
 const dir=mkdtempSync(join(tmpdir(),'nrs-loop-'));const store=openPilotStore(join(dir,'pilot.sqlite'));
 const tokens={admin:'a'.repeat(40),operator:'b'.repeat(40),operatorB:'c'.repeat(40)};
 const server=createPilotServer({store,tokens});let stop=()=>{};
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
  const req=async(path,role,payload)=>{const r=await fetch(base+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+tokens[role],...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:r.status,body:await r.json()};};
  assert.equal((await req('/api/seed','admin',{})).status,200);
  assert.equal((await req('/api/commands','operator',{key:'obj',type:'objective.create',data:{id:'obj',title:'Fixture',system:'intelligence',targetCents:10000}})).status,200);
  const d={id:'discover',objectiveId:'obj',capability:'intelligence.discovery',intervalSeconds:60,maxRuns:1,durationSeconds:3600,input:{probabilityLow:.1,probabilityBase:.5,probabilityHigh:.8,acquisitionCents:1000,downsideCents:2000,discountBps:1000,coordinationCents:1000}};
  assert.equal((await req('/api/workforce/schedule','operatorB',d)).status,400);
  assert.equal((await req('/api/workforce/schedule','operator',d)).status,200);
  assert.equal((await req('/api/workforce/tick','operator',{})).status,403);
  assert.equal((await req('/api/workforce/control','operatorB',{operatorId:'pilot-a',id:'discover',action:'cancel'})).status,400);
  stop=startWorkforceLoop(store.workforce,{pollMs:100});
  let result;
  for(let i=0;i<40;i++){result=(await req('/api/workforce','operator')).body;if(result.receipts.length)break;await wait(50);}
  assert.equal(result.missions[0].state,'completed');assert.equal(result.receipts.length,1);
  assert.equal(result.receipts[0].result.candidates.length,1);assert.equal(result.receipts[0].result.publication,'disabled');
  assert.equal((await req('/api/workforce','operatorB')).body.receipts.length,0);
  assert.equal((await req('/api/state','operator')).body.metrics.realVerifiedRevenueCents,0);
 }finally{stop();await new Promise(resolve=>server.close(resolve));store.close();rmSync(dir,{recursive:true,force:true});}
});
