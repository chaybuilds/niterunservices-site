import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const [major,minor]=process.versions.node.split('.').map(Number);
const sqliteAvailable=major>22||(major===22&&minor>=13);
test('local HTTP pilot authenticates server-side, persists actual deliverables and rejects unauthorized commands',{skip:!sqliteAvailable},async()=>{
  const {openPilotStore}=await import('../commercial-network/pilot-store.mjs');
  const {createPilotServer}=await import('../commercial-network/pilot-server.mjs');
  const dir=mkdtempSync(join(tmpdir(),'nrs-http-'));const store=openPilotStore(join(dir,'pilot.sqlite'));
  const tokens={admin:'a'.repeat(40),operator:'b'.repeat(40),operatorB:'c'.repeat(40)};
  const server=createPilotServer({store,tokens});
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    const req=async(path,role,body,headers={})=>{
      const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(role?{Authorization:'Bearer '+tokens[role]}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
      return {status:res.status,body:await res.json()};
    };
    assert.equal((await req('/api/state')).status,401);
    assert.equal((await req('/api/seed','operator',{})).status,400);
    assert.equal((await req('/api/seed','admin',{})).status,200);
    assert.equal((await req('/api/state','operator',undefined,{Origin:'https://other.example'})).status,403);
    const own={key:'obj',type:'objective.create',data:{id:'obj',title:'Pilot',system:'production',targetCents:1000}};
    assert.equal((await req('/api/commands','operator',own)).status,200);
    assert.equal((await req('/api/state','operatorB')).body.objectives.length,0);
    assert.equal((await req('/api/commands','operator',{key:'forged',type:'control.stop',actor:{role:'admin'},data:{enabled:true,reason:'not authorized'}})).status,400);
    const job={key:'job',template:'catalog-cleanup',input:{source:'fixture',rows:[{sku:' x ',name:'Example',priceCents:500,currency:'USD'}]}};
    assert.equal((await req('/api/production','operator',job)).body.result.rows[0].sku,'X');
    assert.equal((await req('/api/state','operator')).body.deliverables.length,1);
    assert.equal((await req('/api/state','operatorB')).body.deliverables.length,0);
    assert.equal((await req('/api/state','operator')).body.metrics.realVerifiedRevenueCents,0);
    const html=await fetch(base+'/');assert.equal(html.status,200);assert.match(await html.text(),/LOCAL LAB/);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }finally{await new Promise(resolve=>server.close(resolve));store.close();rmSync(dir,{recursive:true,force:true});}
});
