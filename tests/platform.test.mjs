import test,{before} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
const BASE=resolve('dist');
const read=p=>readFileSync(join(BASE,p),'utf8');
const DEFS=JSON.parse(readFileSync('platform/service-definitions.json','utf8'));
const STATUS={staging_pilot:'Free pilot · available now',in_development:'In development · not available yet',planned:'Planned · not in development yet'};
before(()=>execFileSync(process.execPath,['scripts/build.mjs'],{stdio:'pipe'}));

test('every public route required by the directive exists',()=>{
 for(const r of ['','services/','services/amazon-commerce/','services/b2b-brokerage/','services/customer-acquisition/','services/service-brokerage/',
  'services/affiliate-commerce/','how-it-works/','pricing/','security/','integrations/','about/','support/','legal/terms/','legal/privacy/','login/','signup/','app/','admin/'])
  assert.ok(existsSync(join(BASE,r+'index.html')),'missing /'+r);
});
test('homepage carries the directive headline and supporting copy',()=>{
 const home=read('index.html');
 assert.match(home,/AI that does the work of <em>building and operating<\/em> your business\./);
 assert.match(home,/Choose a commercial service, connect your tools, establish your objectives and let intelligent systems perform authorized work toward measurable outcomes\./);
 assert.match(home,/Not real activity/,'example console must be labeled as an illustration');
});
test('registry has five services and exactly one is usable',()=>{
 assert.equal(DEFS.length,5);
 assert.deepEqual(DEFS.filter(d=>d.availability==='staging_pilot').map(d=>d.id),['customer-acquisition']);
});
test('each service page explains the eight required topics and shows its exact status',()=>{
 for(const d of DEFS){
  const page=read('services/'+d.slug+'/index.html');
  for(const heading of ['What the system actually does','Who it is for','Required accounts','Supported outcomes','Costs and limitations','Current operational status'])
   assert.ok(page.includes(heading),d.id+' missing '+heading);
  assert.match(page,/Integrations required:/,d.id+' integration availability');
  assert.match(page,/Pricing experiment under evaluation/,d.id+' pricing');
  assert.ok(page.includes(STATUS[d.availability]),d.id+' status label');
  if(d.availability==='staging_pilot')assert.match(page,/signup\/\?service=customer-acquisition/);
  else assert.doesNotMatch(page,/signup\/\?service=/,d.id+' must not offer activation');
 }
});
test('pricing never sells unavailable services or promises returns',()=>{
 const p=read('pricing/index.html');
 assert.match(p,/Paid plans are|not offers/);
 assert.match(p,/Free pilot/);
 assert.match(p,/do not promise earnings, returns or results/);
 for(const f of ['index.html','pricing/index.html','services/index.html'])assert.doesNotMatch(read(f),/checkout\.stripe|js\.stripe\.com/);
});
test('app, admin and auth pages are not indexed; robots blocks the app',()=>{
 for(const f of ['app/index.html','admin/index.html'])assert.match(read(f),/content="noindex,nofollow"/);
 for(const f of ['login/index.html','signup/index.html'])assert.match(read(f),/content="noindex,follow"/);
 assert.match(read('robots.txt'),/Disallow: \/app\//);assert.match(read('robots.txt'),/Disallow: \/admin\//);
});
test('client code ships only the publishable key and never renders data with innerHTML',()=>{
 const cfg=read('assets/nrs-config.js');
 assert.match(cfg,/sb_publishable_/);
 for(const f of ['assets/nrs-config.js','assets/nrs-client.js','assets/app.js','assets/admin.js','assets/auth.js']){
  const js=read(f);
  assert.doesNotMatch(js,/service_role|sk_live_|sk_test_|whsec_|SERVICE_ROLE/i,f);
  assert.doesNotMatch(js,/\.innerHTML\s*=|insertAdjacentHTML|document\.write/,f);
 }
 assert.match(read('assets/app.js'),/rel:'noopener noreferrer nofollow'/);
});
test('dashboard labels unbuilt sections as planned instead of showing them live',()=>{
 const js=read('assets/app.js');
 for(const s of ['Products & suppliers','Campaigns','Conversations','Agreements','Transactions','Financial performance','Intelligence','Billing'])assert.ok(js.includes(s),s);
 assert.match(js,/COMING LATER/);
 assert.match(js,/does not send email yet/);
});
test('seed migration is generated from the same service definitions',()=>{
 const before=readFileSync('supabase/migrations/20261204220100_nrs_service_definitions_seed_v1.sql','utf8');
 execFileSync(process.execPath,['scripts/gen-service-seed.mjs'],{stdio:'pipe'});
 assert.equal(readFileSync('supabase/migrations/20261204220100_nrs_service_definitions_seed_v1.sql','utf8'),before);
});
test('platform schema migration is additive and isolated to nrs_ objects',()=>{
 const sql=readFileSync('supabase/migrations/20261204220000_nrs_platform_v1.sql','utf8');
 assert.doesNotMatch(sql,/DROP TABLE|TRUNCATE|DROP SCHEMA/i);
 const tables=[...sql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g)].map(m=>m[1]);
 assert.ok(tables.length>=13);for(const t of tables)assert.match(t,/^nrs_/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/is append-only/);
});
