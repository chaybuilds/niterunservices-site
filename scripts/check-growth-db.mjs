// Isolated PostgreSQL-WASM test: no live customer records, network or paid calls.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
if(!process.env.NRS_PGLITE_MODULE)throw Error('Set NRS_PGLITE_MODULE to isolated pinned PGlite installation.');
const {PGlite}=await import(pathToFileURL(process.env.NRS_PGLITE_MODULE).href);
const db=new PGlite();
const q=(s,p=[])=>db.query(s,p);
const val=async(s,p=[])=>Object.values((await q(s,p)).rows[0])[0];
const admin='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',member='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const key=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
async function role(r,id=''){await db.exec('RESET ROLE; SET ROLE '+r);await q("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);}
async function submit(n,changes={}){
 const d={category:'cleaning',city:' Wilmington  ',state:'nc',zip:'28401',need:'Recurring home cleaning requested',name:'Fixture Customer',email:'fixture@example.test',timing:'week',cadence:'recurring',source:'google_search',consent:true,trap:'',...changes};
 return val('SELECT public.nrs_submit_service_demand($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[key(n),...Object.values(d)]);
}
try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO authenticated,anon;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
 CREATE FUNCTION public.nrs_is_admin() RETURNS bool LANGUAGE sql STABLE AS $$ SELECT auth.uid()='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid $$;
 CREATE TABLE public.nrs_workspaces(id uuid primary key,paused bool not null default false);
 CREATE TABLE public.nrs_storefronts(workspace_id uuid,enterprise_type text,city text,state text,service_zips text[],card_payments bool,active bool);
 CREATE TABLE public.nrs_providers(workspace_id uuid,status text,insurance_path text,insurance_expires date,id_path text,agreement_accepted_at timestamptz);
 CREATE TABLE public.nrs_plans(workspace_id uuid,status text,cadence text);
 CREATE TABLE public.nrs_visits(workspace_id uuid,scheduled_date date,status text,payment_intent text,charged_cents int,provider_id uuid);
 GRANT SELECT ON public.nrs_workspaces,public.nrs_storefronts,public.nrs_providers,public.nrs_plans,public.nrs_visits TO authenticated;
 INSERT INTO public.nrs_workspaces VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);
 INSERT INTO public.nrs_storefronts VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cleaning','Wilmington','NC',ARRAY['28401'],false,true),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cleaning','Wilmington','NC',ARRAY['99999'],true,false);
 INSERT INTO public.nrs_providers VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active','insurance',current_date+10,'id',now()),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active','insurance',current_date-1,'id',now()),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active','insurance',current_date+10,'id',now());
 INSERT INTO public.nrs_plans VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active','biweekly'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active','weekly');
 INSERT INTO public.nrs_visits VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',current_date,'paid','pi_fixture',12900,NULL),('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',current_date,'collected',NULL,12900,NULL),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',current_date,'paid','pi_qa',99999,NULL);
 `);
 await db.exec(await readFile('supabase/migrations/20261205231043_nrs_service_demand_density.sql','utf8'));
 await db.exec('REVOKE SELECT ON public.nrs_providers,public.nrs_plans,public.nrs_visits FROM authenticated');
 await db.exec(await readFile('supabase/migrations/20261205231601_nrs_growth_private_aggregate.sql','utf8'));
 await role('anon');assert.equal(await submit(1),true);assert.equal(await submit(1),true);assert.equal(await submit(2),true);
 await assert.rejects(()=>submit(1,{email:'different@example.test'}));await assert.rejects(()=>submit(3,{consent:false}));await assert.rejects(()=>submit(4,{trap:'bot'}));await assert.rejects(()=>submit(5,{category:'invalid'}));await assert.rejects(()=>submit(6,{zip:'123456'}));
 await assert.rejects(()=>q('select * from public.nrs_service_demand'));await assert.rejects(()=>q('select public.nrs_growth_density()'));
 assert.equal(await submit(7,{category:'lawn',zip:'28403',need:'Weekly lawn mowing at my home'}),true);
 assert.equal(await submit(8,{category:'cleaning',zip:'28403',need:'Deep cleaning requested outside coverage'}),true);
 await assert.rejects(()=>submit(9,{category:'other',need:'A different service is needed'}));
 await role('authenticated',member);assert.equal(Number(await val('select count(*) from public.nrs_service_demand')),0);await assert.rejects(()=>q('select public.nrs_growth_density()'));await assert.rejects(()=>q("select public.nrs_review_service_demand($1,'qualified','confirmed')",[key(1)]));
 await role('authenticated',admin);await assert.rejects(()=>q('select * from public.nrs_providers'));await assert.rejects(()=>q('select * from public.nrs_visits'));assert.equal(Number(await val('select count(*) from public.nrs_service_demand')),3);
 const id=await val("select id from public.nrs_service_demand where category='lawn'");
 await assert.rejects(()=>q("select public.nrs_review_service_demand($1,'qualified','x')",[id]));
 assert.equal(await val("select public.nrs_review_service_demand($1,'qualified','Confirmed interest manually')",[id]),true);
 const outside=await val("select id from public.nrs_service_demand where zip='28403' and category='cleaning'");
 assert.equal(await val("select public.nrs_review_service_demand($1,'qualified','Confirmed inquiry by reviewer')",[outside]),true);
 const result=await val('select public.nrs_growth_density()');
 assert.equal(result.markets.length,2);
 const cleaning=result.markets.find(x=>x.category==='cleaning'),lawn=result.markets.find(x=>x.category==='lawn');
 assert.equal(cleaning.requests,2);assert.equal(cleaning.qualified,1);assert.equal(cleaning.uncovered_requests,1);assert.equal(cleaning.uncovered_qualified,1);
 assert.equal(cleaning.active_storefronts,1);assert.equal(cleaning.active_providers,2);assert.equal(cleaning.providers_with_current_docs,1);
 assert.equal(cleaning.processor_paid_records,1);assert.equal(cleaning.manually_collected_records,1);assert.equal(cleaning.active_recurring_plans,1);
 assert.equal(lawn.requests,1);assert.equal(lawn.qualified,1);assert.equal(lawn.active_storefronts,0);assert.equal(lawn.uncovered_requests,1);
 assert.equal(result.zips.length,3);assert.equal(result.zips.find(z=>z.category==='cleaning'&&z.zip==='28401').configured_coverage,true);assert.equal(result.zips.find(z=>z.category==='cleaning'&&z.zip==='28403').configured_coverage,false);
 assert.equal(result.channels[0].requests,3);assert.equal(result.channels[0].qualified,2);
 assert.ok(!JSON.stringify(result).includes('fixture@example.test'));
 await assert.rejects(()=>q("update public.nrs_service_demand set request_text='changed'"));
 console.log(JSON.stringify({ok:true,fixture:'local PostgreSQL-WASM',requests:3,qualified:2,markets:2,anonymousReadDenied:true,memberDenied:true,consentRequired:true,rateLimit:true,duplicatesSuppressed:true,inactiveStoreExcluded:true,uncoveredZipCountCorrect:true,processorVersusManual:true,aggregateNoPII:true}));
}finally{await db.close();}
