import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pilotActors as a,seedPilot} from '../commercial-network/pilot-seed.mjs';
const [major,minor]=process.versions.node.split('.').map(Number);
const sqliteAvailable=major>22||(major===22&&minor>=13);
test('SQLite restart, idempotency, isolation, atomic rollback and production persistence',{skip:!sqliteAvailable},async()=>{
  const {openPilotStore}=await import('../commercial-network/pilot-store.mjs');
  const dir=mkdtempSync(join(tmpdir(),'nrs-pilot-'));const path=join(dir,'pilot.sqlite');let s;
  try{
    s=openPilotStore(path);seedPilot(s,a.admin);seedPilot(s,a.admin);
    assert.equal(s.read(a.operator).offers.length,3);
    const c={key:'obj1',type:'objective.create',data:{id:'obj1',title:'Fixture',system:'production',targetCents:50000}};
    s.dispatch(a.operator,c);s.dispatch(a.operator,c);
    assert.equal(s.read(a.operator).objectives.length,1);assert.equal(s.read(a.operatorB).objectives.length,0);
    assert.throws(()=>s.dispatchMany(a.operator,[{...c,key:'obj2',data:{...c.data,id:'obj2'}},{...c,key:'bad',data:{...c.data,id:'obj2'}}]));
    assert.equal(s.read(a.operator).objectives.length,1);
    const request={key:'job1',template:'business-report',input:{source:'fixture',rows:[{period:'a',revenueCents:500,costCents:100}]}};
    assert.equal(s.runProduction(a.operator,request).result.contributionCents,400);s.runProduction(a.operator,request);
    assert.equal(s.read(a.operator).deliverables.length,1);assert.equal(s.read(a.operatorB).deliverables.length,0);
    assert.throws(()=>s.runProduction(a.operator,{...request,template:'catalog-cleanup'}));
    s.dispatch(a.admin,{key:'stop',type:'control.stop',data:{enabled:true,reason:'fixture stop'}});
    assert.throws(()=>s.runProduction(a.operator,{...request,key:'job2'}));
    const before=s.read(a.operator);s.close();s=openPilotStore(path);
    assert.deepEqual(s.read(a.operator),before);assert.equal(s.read(a.operator).metrics.realVerifiedRevenueCents,0);
  }finally{if(s)s.close();rmSync(dir,{recursive:true,force:true});}
});
