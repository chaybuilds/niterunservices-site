import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.NRS_PGLITE_MODULE).href);const db=new PGlite();
const id=n=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0');
const a=id(1),b=id(2),admin=id(3),buyer=id(4),buyer2=id(5),unconfirmed=id(6),w=id(11),w2=id(12),held=id(13),d=id(21),d2=id(22),d3=id(23),d4=id(24),k=id(31),k2=id(32),k3=id(33),k4=id(34);
const q=(s,p=[])=>db.query(s,p),val=async(s,p=[])=>Object.values((await q(s,p)).rows[0])[0];
async function role(u){await db.exec('RESET ROLE; SET ROLE authenticated');await q("select set_config('request.jwt.claim.sub',$1,false)",[u])}
const cmd=(action,payload,ws=null)=>val('select public.nrs_da_command($1,$2,$3::jsonb)',[ws,action,JSON.stringify(payload)]);
const snap=(ws=null)=>val('select public.nrs_da_snapshot($1)',[ws]);
const claim=k=>val('select public.nrs_da_claim($1)',[k]);
const proposal={slots:1,note:'Synthetic availability evidence only',consent:true},approval={slots:1,days:2,note:'Independent fixture capacity evidence only',consent:true};
try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE SCHEMA nrs_bo_private;REVOKE ALL ON SCHEMA nrs_bo_private FROM PUBLIC;GRANT USAGE ON SCHEMA nrs_bo_private TO authenticated;
 CREATE TABLE auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 INSERT INTO auth.users VALUES ('${a}','owner-a@example.test',now()),('${b}','owner-b@example.test',now()),('${admin}','admin@example.test',now()),('${buyer}','buyer@example.test',now()),('${buyer2}','second@example.test',now()),('${unconfirmed}','buyer@example.test',NULL);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO authenticated;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
 CREATE TABLE public.nrs_workspaces(id uuid primary key,name text,paused bool default false);
 INSERT INTO public.nrs_workspaces VALUES ('${w}','Turnover A',false),('${w2}','Turnover B',false),('${held}','Private unit',false);
 CREATE TABLE public.nrs_memberships(workspace_id uuid,user_id uuid,role text,primary key(workspace_id,user_id));
 INSERT INTO public.nrs_memberships VALUES ('${w}','${a}','owner'),('${w2}','${b}','owner'),('${held}','${b}','owner');
 CREATE TABLE public.nrs_admins(user_id uuid primary key);INSERT INTO public.nrs_admins VALUES ('${admin}');
 CREATE TABLE public.nrs_controls(id int primary key,global_execution_enabled bool);INSERT INTO public.nrs_controls VALUES(1,true);
 CREATE TABLE public.nrs_ep_units(workspace_id uuid primary key);INSERT INTO public.nrs_ep_units VALUES ('${held}');
 CREATE TABLE public.nrs_ep_packages(id text,version int,name text,market_scope text,description text,planned_price_cents int,planned_cost_cents int,planned_volume int,workflow_manifest jsonb,qualification_note text,primary key(id,version));
 CREATE TABLE public.nrs_storefronts(workspace_id uuid primary key,slug text,brand text,enterprise_type text,city text,state text,service_zips text[],active bool);
 INSERT INTO public.nrs_storefronts VALUES ('${w}','turnover-a','Turnover A','turnover','Wilmington','NC',ARRAY['28401'],true),('${w2}','turnover-b','Turnover B','turnover','Wilmington','NC',ARRAY['28401'],true),('${held}','private-unit','Private unit','turnover','Wilmington','NC',ARRAY['28401'],true);
 CREATE TABLE public.nrs_services(workspace_id uuid,active bool);INSERT INTO public.nrs_services VALUES ('${w}',true),('${w2}',true),('${held}',true);
 CREATE TABLE public.nrs_providers(workspace_id uuid,status text,has_insurance bool,has_transport bool,insurance_path text,insurance_expires date,id_path text,agreement_accepted_at timestamptz,background_status text);
 INSERT INTO public.nrs_providers VALUES ('${w}','active',true,true,'fixture',current_date+30,'fixture',now(),'clear'),('${w2}','active',true,true,'fixture',current_date+30,'fixture',now(),'clear'),('${held}','active',true,true,'fixture',current_date+30,'fixture',now(),'clear');
 CREATE TABLE public.nrs_service_demand(id uuid primary key,request_key uuid unique,category text,city text,state text,zip text,status text,created_at timestamptz default now(),consent_at timestamptz,contact_email text,contact_name text,request_text text,timing text,cadence text);
 INSERT INTO public.nrs_service_demand(id,request_key,category,city,state,zip,status,consent_at,contact_email,contact_name,request_text,timing,cadence) VALUES
 ('${d}','${k}','turnover','wilmington','NC','28401','qualified',now(),'buyer@example.test','Private customer','Private request text','week','recurring'),
 ('${d2}','${k2}','turnover','wilmington','NC','28401','qualified',now(),'second@example.test','Another private person','Private request two','week','once'),
 ('${d3}','${k3}','business_ops','wilmington','NC','28401','qualified',now(),'buyer@example.test','Private customer','Remote operations request','month','recurring'),
 ('${d4}','${k4}','turnover','wilmington','NC','28499','qualified',now(),'buyer@example.test','Private customer','Other ZIP request','week','once');
 CREATE FUNCTION public.nrs_is_admin() RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.nrs_admins WHERE user_id=auth.uid()) $$;
 CREATE FUNCTION public.nrs_require_manager(p_workspace uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.nrs_memberships WHERE workspace_id=p_workspace AND user_id=auth.uid() AND role IN ('owner','admin')) THEN RAISE EXCEPTION 'forbidden';END IF;RETURN auth.uid();END $$;
 CREATE FUNCTION public.nrs_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable';END $$;`);
 await db.exec(await readFile('supabase/migrations/20261206003501_nrs_demand_allocation.sql','utf8'));
 await db.exec('SET ROLE anon');await assert.rejects(()=>claim(k));await assert.rejects(()=>snap());
 await role(unconfirmed);await assert.rejects(()=>claim(k));
 await role(buyer2);await assert.rejects(()=>claim(k));assert.equal(await claim(k2),d2);await assert.rejects(()=>snap(w));
 await role(a);await cmd('propose_capacity',proposal,w);await assert.rejects(()=>cmd('approve_capacity',approval,w));await assert.rejects(()=>cmd('propose_capacity',proposal,w2));await assert.rejects(()=>q('select * from public.nrs_da_claims'));
 await role(b);await cmd('propose_capacity',proposal,w2);await cmd('propose_capacity',proposal,held);
 await role(admin);await assert.rejects(()=>cmd('approve_capacity',approval,held));
 // Real preflight must see qualifying provider records; approval fails when those records are absent.
 await db.exec('RESET ROLE');await q("update public.nrs_providers set background_status='pending' where workspace_id=$1",[w2]);await role(admin);await assert.rejects(()=>cmd('approve_capacity',approval,w2));await cmd('approve_capacity',approval,w);
 await role(buyer);assert.equal(await claim(k),d);assert.equal(await claim(k),d);await claim(k3);await claim(k4);
 let s=await snap();const match=s.buyer_requests.find(x=>x.id===d);assert.deepEqual(match.candidates,[{brand:'Turnover A',workspace_id:w}]);assert.equal(s.buyer_requests.find(x=>x.id===d3).candidates.length,0);assert.equal(s.buyer_requests.find(x=>x.id===d4).candidates.length,0);assert.ok(!JSON.stringify(s).includes('Private request'));assert.ok(!JSON.stringify(s).includes('buyer@example.test'));
 await assert.rejects(()=>cmd('choose_enterprise',{request_id:d,workspace_id:w,consent:false}));await assert.rejects(()=>cmd('choose_enterprise',{request_id:d,workspace_id:held,consent:true}));
 const r=(await cmd('choose_enterprise',{request_id:d,workspace_id:w,consent:true})).referral_id;
 await assert.rejects(()=>cmd('choose_enterprise',{request_id:d,workspace_id:w,consent:true}));
 await role(buyer2);assert.equal((await snap()).buyer_requests[0].candidates.length,0);await assert.rejects(()=>cmd('choose_enterprise',{request_id:d2,workspace_id:w,consent:true}));await assert.rejects(()=>cmd('withdraw_referral',{referral_id:r}));
 await role(b);await assert.rejects(()=>cmd('accept_referral',{referral_id:r},w2));assert.equal((await snap(w2)).manager.referrals.length,0);
 await role(a);s=await snap(w);assert.equal(s.manager.referrals.length,1);assert.equal(s.manager.referrals[0].category,'turnover');assert.ok(!JSON.stringify(s).includes('Private customer'));assert.ok(!JSON.stringify(s).includes('buyer@example.test'));assert.ok(!Object.hasOwn(s.manager.referrals[0],'request_id'));
 await cmd('accept_referral',{referral_id:r},w);
 await role(buyer);assert.equal((await snap()).buyer_requests.find(x=>x.id===d).referrals[0].slug,'turnover-a');
 // Global stop hides active contact path, stops worker, and prevents new referral choices.
 await db.exec('RESET ROLE');await q('update public.nrs_controls set global_execution_enabled=false');assert.equal((await val('select nrs_bo_private.da_tick()')).stopped,true);
 await role(buyer);assert.equal((await snap()).buyer_requests.find(x=>x.id===d).referrals[0].slug,null);
 await db.exec('RESET ROLE');await q('update public.nrs_controls set global_execution_enabled=true');
 await role(buyer);await cmd('close_referral',{referral_id:r,outcome:'contacted'});
 await role(a);assert.equal((await snap(w)).manager.outcomes.customer_reported_contacted,1);
 await role(buyer2);const r2=(await cmd('choose_enterprise',{request_id:d2,workspace_id:w,consent:true})).referral_id;
 await role(a);await cmd('pause_capacity',{},w);assert.equal((await snap(w)).manager.referrals.length,0);await assert.rejects(()=>cmd('accept_referral',{referral_id:r2},w));
 await role(buyer2);await cmd('withdraw_referral',{referral_id:r2});
 // Another eligible enterprise permits a distinct, explicitly selected referral.
 await db.exec('RESET ROLE');await q("update public.nrs_providers set background_status='clear' where workspace_id=$1",[w2]);
 await role(admin);await cmd('approve_capacity',approval,w2);
 await role(buyer2);const r3=(await cmd('choose_enterprise',{request_id:d2,workspace_id:w2,consent:true})).referral_id;
 await db.exec('RESET ROLE');await q("update public.nrs_da_referrals set expires_at=now()-interval '1 minute' where id=$1",[r3]);
 const tick=await val('select nrs_bo_private.da_tick()');assert.equal(tick.expired,1);assert.equal(tick.processed,4);assert.equal(tick.external_actions,0);assert.equal(tick.spend_cents,0);assert.equal((await val('select nrs_bo_private.da_tick()')).processed,0);
 assert.equal(await val('select state from public.nrs_da_referrals where id=$1',[r3]),'expired');
 await assert.rejects(()=>q('update public.nrs_da_events set kind=kind'));
 await role(admin);s=await snap();assert.equal(s.admin.decisions.length,4);assert.equal(s.admin.totals.qualified_30d,4);assert.equal(s.admin.open_referrals,0);
 assert.equal(s.admin.decisions.find(x=>x.category==='business_ops').reason,'Remote operations commercial qualification pending');
 await db.exec('RESET ROLE');assert.equal(Number(await val("select count(*) from public.nrs_ep_packages where id='turnover' and version=2")),1);
 console.log(JSON.stringify({ok:true,fixture:'isolated PostgreSQL-WASM',verifiedRequestOwnership:true,consent:true,independentCapacity:true,providerGate:true,zipGate:true,launchHold:true,atomicSlots:true,duplicateReferralsDenied:true,recipientIsolation:true,noCustomerPII:true,globalStop:true,pause:true,expiry:true,outcomes:true,immutableReceipts:true,turnoverV2:true,externalActions:0,spendCents:0}));
}finally{await db.close()}
