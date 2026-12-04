import test from 'node:test';
import assert from 'node:assert/strict';
import {readAuthenticatedWorkforce,assessAuthenticatedWorkforce} from '../assets/nrs-workforce.mjs';
const ws='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',uid='10000000-0000-4000-8000-000000000003',obj='10000000-0000-4000-8000-000000000004',inst='10000000-0000-4000-8000-000000000005',ev='10000000-0000-4000-8000-000000000006';
function fixture({member=true,role='owner',paused=false,session=true}={}){
 const calls=[];
 const tables={nrs_memberships:member?[{workspace_id:ws,user_id:uid,role}]:[],nrs_workspaces:[{id:ws,paused}],nrs_controls:[{global_execution_enabled:true}],nrs_objectives:[{id:obj,workspace_id:ws,instance_id:inst,title:'Real-account test fixture',status:'active'},{id:'foreign',workspace_id:other,status:'active'}],nrs_service_instances:[{id:inst,workspace_id:ws,service_id:'customer-acquisition',status:'active'}],nrs_workflow_runs:[],nrs_opportunities:[{workspace_id:other,objective_id:obj,website_verified:true,evidence_id:ev}],nrs_approvals:[]};
 const nrs={auth:{session:async()=>session?{user:{id:uid}}:null},db:{select:async(table,query)=>{calls.push({table,query});return tables[table]||[];},rpc:()=>{throw Error('no writes allowed')}},runWorker:()=>{throw Error('no execution allowed')}};
 return {nrs,calls,tables};
}
test('authenticated bridge queries scoped records and emits authorization-gated proposals',async()=>{
 const {nrs,calls}=fixture();
 const s=await readAuthenticatedWorkforce(nrs,ws);assert.equal(s.objectives.length,1);assert.equal(s.opportunities.length,0);
 const r=assessAuthenticatedWorkforce(s);assert.equal(r.proposals[0].kind,'research_next');assert.equal(r.proposals[0].available,true);assert.equal(r.realVerifiedRevenueCents,null);assert.equal(r.capabilities[1].autonomous,false);
 assert.ok(calls.filter(c=>!['nrs_controls','nrs_workspaces'].includes(c.table)).every(c=>c.query.includes('workspace_id=eq.'+ws)));
});
test('no session, foreign membership and paused/nonmanager workspaces fail closed',async()=>{
 await assert.rejects(()=>readAuthenticatedWorkforce(fixture({session:false}).nrs,ws),/session/);
 await assert.rejects(()=>readAuthenticatedWorkforce(fixture({member:false}).nrs,ws),/membership/);
 for(const options of [{role:'member'},{paused:true}]){const r=assessAuthenticatedWorkforce(await readAuthenticatedWorkforce(fixture(options).nrs,ws));assert.equal(r.proposals[0].available,false);}
});
test('website evidence is not demand or earnings and approvals are review-only',async()=>{
 const {nrs,tables}=fixture();tables.nrs_opportunities.push({workspace_id:ws,objective_id:obj,website_verified:true,evidence_id:ev});tables.nrs_workflow_runs.push({workspace_id:ws,objective_id:obj,state:'succeeded'});
 let r=assessAuthenticatedWorkforce(await readAuthenticatedWorkforce(nrs,ws));assert.equal(r.observations[0].documentedWebsiteChecks,1);assert.equal(r.proposals[0].kind,'validate_buyer_intent');assert.equal(r.realVerifiedRevenueCents,null);
 tables.nrs_approvals.push({workspace_id:ws,objective_id:obj,status:'pending'});r=assessAuthenticatedWorkforce(await readAuthenticatedWorkforce(nrs,ws));assert.equal(r.proposals[0].kind,'review_approvals');
});
