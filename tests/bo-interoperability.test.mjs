import test from 'node:test';
import assert from 'node:assert/strict';
import {ADAPTERS,PACKET_SCHEMA,normalizePacket,packetFromDiscovery,createResearchAdapter,importReviewedPacket} from '../assets/bo-interoperability.mjs';
import {BOARDS,discoverPublicBoards,extractBoardSignal} from '../business-operations/public-board-discovery.mjs';
const now=new Date('2026-12-05T12:00:00Z');
const estimates={estimated_fee_cents:150000,estimated_cost_cents:90000,acquisition_cost_cents:5000,downside_cents:10000};
const row={company:'Fixture Company',segment:'home_services',signal_type:'manual_research',source_url:'https://example.test/about',observed_on:'2026-12-05',signal_summary:'Observed public company information for review.',possible_scope:['workload_report'],...estimates};
const packet={schema:PACKET_SCHEMA,adapter_id:'public.research.v1',records:[row]};
test('strict versioned evidence packet denies authority, stale sources and contact data',()=>{
 assert.deepEqual(normalizePacket(packet,now),packet);
 for(const r of [{...row,authorization:'send'},{...row,source_url:'http://example.test'},{...row,source_url:'https://localhost/path'},{...row,source_url:'https://name:secret@example.test'},{...row,observed_on:'2026-10-01'},{...row,observed_on:'2026-12-06'},{...row,signal_summary:'Contact fixture@example.test'},{...row,possible_scope:['send_email']},{...row,estimated_fee_cents:1.2}])assert.throws(()=>normalizePacket({...packet,records:[r]},now));
 assert.throws(()=>normalizePacket({...packet,records:Array(51).fill(row)},now));
 assert.throws(()=>normalizePacket({...packet,adapter_id:'nrs.discovery.v1',records:[{...row,signal_type:'hiring_signal'}]},now));
});
test('existing verified discovery becomes a research hypothesis, never a buyer or hiring claim',()=>{
 const src={name:row.company,website:row.source_url,website_verified:true,website_status:200,updated_at:'2026-12-05T10:00:00Z'};
 const p=packetFromDiscovery([src,src,{...src,name:'Unverified',website_verified:false},{...src,name:'Stale',updated_at:'2026-08-01T00:00:00Z'}],{segment:'home_services',possible_scope:['workload_report'],estimates,now});
 assert.equal(p.records.length,1);assert.equal(p.records[0].signal_type,'manual_research');assert.match(p.records[0].signal_summary,/No hiring or purchasing intent/);
 assert.equal(packetFromDiscovery([{...src,website_verified:false}],{segment:'home_services',possible_scope:['workload_report'],estimates,now}),null);
});
test('interchangeable adapters use exact protocol and authenticated scoped RPC',async()=>{
 const a=createResearchAdapter({id:'public.research.v1',read:async()=>packet});assert.deepEqual(await a.prepare({now}),packet);
 const bad=createResearchAdapter({id:'shared.network.v1',read:async()=>packet});await assert.rejects(()=>bad.prepare({now}));
 const calls=[];const db={rpc:async(name,args)=>{calls.push({name,args});return {added:1,external_actions:0}}};
 const out=await importReviewedPacket({db,workspaceId:'ws-fixture',batchKey:'batch-fixture',packet,review:'Reviewed public source',now});
 assert.equal(out.added,1);assert.equal(calls[0].name,'nrs_bo_import_research');assert.equal(calls[0].args.p_workspace,'ws-fixture');
 assert.ok(ADAPTERS.filter(x=>x.status==='not_connected').length>=2);
});
test('bounded official public-board reader returns only eligible company-level signals',async()=>{
 const j=(b,id,title)=>({id,internal_job_id:id,title,absolute_url:'https://job-boards.greenhouse.io/'+b.token+'/jobs/'+id,updated_at:'2026-12-05T10:00:00Z'});
 const bad={...j(BOARDS[0],9,'Dispatcher'),absolute_url:'https://example.test/jobs/9'};
 const calls=[];
 const res=await discoverPublicBoards({now,fetcher:async(url,opts)=>{
  calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.ok(!opts.headers.authorization);
  if(url.includes(BOARDS[0].token))return new Response(JSON.stringify({jobs:[bad,j(BOARDS[0],2,'Dispatcher'),j(BOARDS[0],3,'Licensed Technician')]}));
  return new Response(JSON.stringify({jobs:[j(BOARDS[1],8,'Office Manager')]}));
 }});
 assert.equal(calls.length,2);assert.equal(res.packet.records.length,2);assert.equal(res.external_commercial_actions,0);assert.equal(res.automatic_import,false);assert.equal(res.packet.records[0].signal_type,'hiring_signal');assert.match(res.packet.records[0].signal_summary,/No outsourcing demand/);
 assert.equal(extractBoardSignal(BOARDS[0],{jobs:[bad]},now),null);
});
