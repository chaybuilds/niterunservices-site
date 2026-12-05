// Local Postgres-WASM fixture. No hosted database, auth credentials or payment provider.
// Set NRS_PGLITE_MODULE to the installed @electric-sql/pglite dist/index.js path.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const modulePath=process.env.NRS_PGLITE_MODULE;
if(!modulePath)throw Error('Set NRS_PGLITE_MODULE to an isolated @electric-sql/pglite installation.');
const {PGlite}=await import(pathToFileURL(modulePath).href);
const db=new PGlite();
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',member='33333333-3333-4333-8333-333333333333';
const w='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',w2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',i='cccccccc-cccc-4ccc-8ccc-cccccccccccc',i2='dddddddd-dddd-4ddd-8ddd-dddddddddddd',o='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',o2='ffffffff-ffff-4fff-8fff-ffffffffffff';
const q=async(s,p=[])=>db.query(s,p);
const val=async(s,p=[])=>Object.values((await q(s,p)).rows[0])[0];
async function user(id){await db.exec('SET ROLE authenticated');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
async function owner(){await db.exec('RESET ROLE');}
async function tick(){await owner();return val('select nrs_runtime.review_tick()');}
async function schedule(kind,objective=o,workspace=w,max=2){return val('select public.nrs_schedule_review($1,$2,$3,15,$4)',[workspace,objective,kind,max]);}
try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid primary key);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
 CREATE TABLE public.nrs_workspaces(id uuid primary key,paused bool not null default false);
 CREATE TABLE public.nrs_memberships(workspace_id uuid,user_id uuid,role text,primary key(workspace_id,user_id));
 CREATE TABLE public.nrs_controls(id int primary key,global_execution_enabled bool);
 CREATE TABLE public.nrs_service_instances(id uuid primary key,workspace_id uuid,status text);
 CREATE TABLE public.nrs_objectives(id uuid primary key,workspace_id uuid,instance_id uuid,status text);
 CREATE TABLE public.nrs_opportunities(workspace_id uuid,status text);
 CREATE TABLE public.nrs_approvals(workspace_id uuid,status text);
 CREATE TABLE public.nrs_orders(workspace_id uuid,status text,deliverable_id uuid);
 CREATE TABLE public.nrs_financial_entries(workspace_id uuid,verification text,kind text,amount_cents int);
 CREATE TABLE public.nrs_offerings(workspace_id uuid,active bool);
 CREATE TABLE public.nrs_proposals(workspace_id uuid,status text);
 CREATE TABLE public.nrs_workflow_runs(workspace_id uuid,state text);
 CREATE FUNCTION public.nrs_role(p_workspace uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT role FROM public.nrs_memberships WHERE workspace_id=p_workspace AND user_id=auth.uid() $$;
 CREATE FUNCTION public.nrs_can_read(p_workspace uuid) RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT public.nrs_role(p_workspace) IS NOT NULL $$;
 CREATE FUNCTION public.nrs_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'append only'; END $$;
 GRANT SELECT ON public.nrs_workspaces,public.nrs_controls,public.nrs_objectives,public.nrs_service_instances TO authenticated;
 INSERT INTO auth.users VALUES ('${a}'),('${b}'),('${member}');
 INSERT INTO public.nrs_workspaces VALUES ('${w}',false),('${w2}',false);
 INSERT INTO public.nrs_memberships VALUES ('${w}','${a}','owner'),('${w2}','${b}','owner'),('${w}','${member}','member');
 INSERT INTO public.nrs_controls VALUES (1,true);
 INSERT INTO public.nrs_service_instances VALUES ('${i}','${w}','active'),('${i2}','${w2}','active');
 INSERT INTO public.nrs_objectives VALUES ('${o}','${w}','${i}','active'),('${o2}','${w2}','${i2}','active');
 INSERT INTO public.nrs_opportunities VALUES ('${w}','new'),('${w2}','qualified');
 INSERT INTO public.nrs_approvals VALUES ('${w}','pending');
 INSERT INTO public.nrs_orders VALUES ('${w}','failed',NULL);
 INSERT INTO public.nrs_financial_entries VALUES ('${w}','reported','revenue',12900),('${w}','verified','revenue',10000),('${w}','verified','refund',2000),('${w2}','verified','revenue',999999);
 INSERT INTO public.nrs_proposals VALUES ('${w}','proposed');
 `);
 const migration=await readFile('supabase/migrations/20261205193042_nrs_persistent_review_workforce.sql','utf8');
 await db.exec(migration);
 await user(member);await assert.rejects(()=>schedule('sales.review'));
 await user(a);await assert.rejects(()=>schedule('sales.review',o2,w));await assert.rejects(()=>schedule('sales.review',o2,w2));
 await assert.rejects(()=>schedule('sales.review',o,w,25));
 const sales=await schedule('sales.review'),fulfill=await schedule('fulfillment.review'),finance=await schedule('finance.review'),intel=await schedule('intelligence.review');
 await assert.rejects(()=>schedule('sales.review'));await assert.rejects(()=>q("update public.nrs_review_missions set completed_runs=1 where id=$1",[sales]));
 await assert.rejects(()=>q('select nrs_runtime.review_tick()'));
 await user(b);assert.equal(Number(await val('select count(*) from public.nrs_review_missions')),0);await assert.rejects(()=>q("select public.nrs_control_review($1,'cancelled')",[sales]));
 await owner();await db.exec("update public.nrs_controls set global_execution_enabled=false");
 assert.equal((await tick()).stopped,true);
 await db.exec("update public.nrs_controls set global_execution_enabled=true");
 const result=await tick();assert.equal(result.processed,4);assert.equal(result.external_actions,0);assert.equal(result.spend_cents,0);
 assert.equal((await tick()).processed,0);
 const receipts=(await q('select kind,observations,recommendation from public.nrs_review_receipts order by kind')).rows;
 assert.equal(receipts.length,4);
 const salesReceipt=receipts.find(r=>r.kind==='sales.review');assert.equal(salesReceipt.observations.prospect_records,1);assert.match(salesReceipt.recommendation,/approval is not sending/);
 const fin=receipts.find(r=>r.kind==='finance.review').observations;assert.equal(fin.verified_revenue_cents,10000);assert.equal(fin.reported_revenue_cents,12900);assert.equal(fin.verified_refunds_cents,2000);
 await assert.rejects(()=>q("update public.nrs_review_receipts set recommendation='changed'"));
 await user(b);assert.equal(Number(await val('select count(*) from public.nrs_review_receipts')),0);
 await user(a);assert.equal(Number(await val('select count(*) from public.nrs_review_receipts')),4);
 await q("select public.nrs_control_review($1,'paused')",[fulfill]);await q("select public.nrs_control_review($1,'cancelled')",[intel]);
 await owner();await q("update public.nrs_review_missions set next_due_at=now()-interval '1 minute'");
 await q("update public.nrs_workspaces set paused=true where id=$1",[w]);assert.equal((await tick()).processed,0);
 await q("update public.nrs_workspaces set paused=false where id=$1",[w]);
 const second=await tick();assert.equal(second.processed,2);
 assert.equal(await val('select state from public.nrs_review_missions where id=$1',[sales]),'completed');
 assert.equal(await val('select state from public.nrs_review_missions where id=$1',[finance]),'completed');
 await user(a);await q("select public.nrs_control_review($1,'active')",[fulfill]);await assert.rejects(()=>q("select public.nrs_control_review($1,'active')",[intel]));
 await owner();await q("update public.nrs_memberships set role='member' where workspace_id=$1 and user_id=$2",[w,a]);
 const revoked=await tick();assert.equal(revoked.revoked,1);assert.equal(await val('select state from public.nrs_review_missions where id=$1',[fulfill]),'revoked');
 assert.equal(Number(await val('select count(*) from public.nrs_review_receipts')),6);
 console.log(JSON.stringify({ok:true,fixture:'local Postgres-WASM',reviewKinds:4,receipts:6,foreignTenantDenied:true,unauthorizedMemberDenied:true,globalStop:true,workspacePause:true,revocation:true,immutableReceipts:true,duplicateTickPrevented:true,externalActions:0,spendCents:0}));
}finally{await db.close();}
