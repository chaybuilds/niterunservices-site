import test,{before} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
const BASE=resolve('dist');
const read=p=>readFileSync(join(BASE,p),'utf8');
const J=f=>JSON.parse(readFileSync('platform/'+f,'utf8'));
const DEFS=J('service-definitions.json'),CAT=J('catalog.json'),CAPS=J('capabilities.json');
before(()=>execFileSync(process.execPath,['scripts/build.mjs'],{stdio:'pipe'}));

test('every public route exists',()=>{
 for(const r of ['','enterprise/','admin/growth/','businesses/','workforce/','capabilities/','wholesale/','distribution/','pricing/','how-it-works/','security/','integrations/','about/','support/','services/',
  'legal/terms/','legal/privacy/','login/','signup/','app/','admin/','local/',...DEFS.map(d=>'businesses/'+d.slug+'/')])
  assert.ok(existsSync(join(BASE,r+'index.html')),'missing /'+r);
});
test('enterprise page preserves the original platform and independent business tools',()=>{
 const home=read('enterprise/index.html');
 assert.match(home,/AI that does the work of <em>building and operating<\/em> your business\./);
 assert.match(home,/persistent AI workforce, wholesale production network and commercial distribution network/);
 assert.match(home,/You own the business\. We provide the infrastructure\./);
 for(const d of DEFS)assert.ok(home.includes(d.name.replaceAll('&','&amp;')),d.name);
 assert.doesNotMatch(home,/website audit(ing)? business/i);
 for(const step of ['Launch','Identity','Offerings','Workforce','Discover','Coordinate','Track','Improve'])assert.ok(home.includes('<h3>'+step+'</h3>'),step);
});
test('six business models; only the digital agency can launch; A and B are initial priorities',()=>{
 assert.equal(DEFS.length,6);
 assert.deepEqual(DEFS.filter(d=>d.availability==='staging_pilot').map(d=>d.id),['digital-agency']);
 for(const d of DEFS){const pg=read('businesses/'+d.slug+'/index.html');
  if(d.availability==='staging_pilot')assert.match(pg,/signup\/\?type=digital-agency/);else assert.doesNotMatch(pg,/signup\/\?type=/,d.id);
  for(const hd of ['What it does','Who it is for','The AI workforce handles','You handle','What you need','First verified milestone','Limitations today'])assert.ok(pg.includes(hd),d.id+' '+hd);}
 const idx=read('businesses/index.html');assert.equal((idx.match(/Initial commercial priority/g)||[]).length,2);
});
test('wholesale catalog shows all 13 items; only open items say open',()=>{
 assert.equal(CAT.length,13);
 const w=read('wholesale/index.html');
 for(const i of CAT)assert.ok(w.includes(i.name),i.name);
 assert.equal((w.match(/Open for orders<\/span>/g)||[]).length,CAT.filter(i=>i.open).length);
 assert.match(w,/proposed and being validated/);
});
test('capability board uses the four maturity distinctions and never overclaims',()=>{
 const c=read('capabilities/index.html');
 for(const l of ['Implemented','Tested','Commercially available','Independently verified'])assert.ok(c.includes(l),l);
 assert.equal(CAPS.filter(x=>['commercially_available','independently_verified'].includes(x.maturity)).length,0,'nothing is sold or verified yet');
 for(const x of CAPS.filter(x=>x.maturity==='tested'))assert.ok(x.evidence.length>10,x.id+' needs evidence');
});
test('pricing: Starter available, paid tiers proposed, no income promises or checkout',()=>{
 const p=read('pricing/index.html');
 assert.match(p,/Available in pilot/);assert.equal((p.match(/Proposed · not on sale/g)||[]).length,2);
 assert.match(p,/We make no promises about earnings/);
 for(const f of ['index.html','pricing/index.html','wholesale/index.html'])assert.doesNotMatch(read(f),/checkout\.stripe|js\.stripe\.com/);
 for(const f of ['index.html','pricing/index.html','businesses/digital-agency/index.html'])assert.doesNotMatch(read(f),/\$\d[\d,]*\s*(per month|\/mo)?\s*(profit|income|earnings) (guaranteed|for you)/i);
});
test('terms disclaim business-opportunity promises',()=>{
 const t=read('legal/terms/index.html');
 assert.match(t,/do not sell a business opportunity/);assert.match(t,/do not charge recruitment fees/);
});
test('app, admin and auth pages are not indexed; robots blocks the app',()=>{
 for(const f of ['app/index.html','admin/index.html'])assert.match(read(f),/content="noindex,nofollow"/);
 for(const f of ['login/index.html','signup/index.html'])assert.match(read(f),/content="noindex,follow"/);
 assert.match(read('robots.txt'),/Disallow: \/app\//);assert.match(read('robots.txt'),/Disallow: \/admin\//);
});
test('client code ships only the publishable key and never renders data with innerHTML',()=>{
 const cfg=read('assets/nrs-config.js');
 assert.match(cfg,/sb_publishable_/);assert.match(cfg,/nrs-audit-worker/);
 for(const f of ['assets/nrs-config.js','assets/nrs-client.js','assets/app.js','assets/admin.js','assets/auth.js']){
  const js=read(f);
  assert.doesNotMatch(js,/service_role|sk_live_|sk_test_|whsec_|SERVICE_ROLE/i,f);
  assert.doesNotMatch(js,/\.innerHTML\s*=|insertAdjacentHTML|document\.write/,f);
 }
});
test('workspace implements the 8-step journey and labels unverified money as reported',()=>{
 const js=read('assets/app.js');
 for(const s of ['Identity & objectives','Catalog & offerings','AI workforce','Opportunities','Sales pipeline','Orders & fulfillment','Performance','Intelligence'])assert.ok(js.includes(s),s);
 assert.match(js,/nrs_upsert_business_profile/);assert.match(js,/nrs_set_offering/);assert.match(js,/nrs_create_order/);assert.match(js,/nrs_record_entry/);assert.match(js,/nrs_generate_proposals/);
 assert.match(js,/Illustrative estimate, not revenue/);
 assert.match(js,/reported by you until a payment processor verifies/);
 assert.match(js,/Prepared by/);
});
test('seed migrations are generated from the same JSON',()=>{
 const files=['20261205010100_nrs_business_types_seed_v2.sql','20261205010200_nrs_catalog_seed_v2.sql','20261205020100_nrs_capabilities_seed_v3.sql'].map(f=>'supabase/migrations/'+f);
 const before=files.map(f=>readFileSync(f,'utf8'));
 execFileSync(process.execPath,['scripts/gen-service-seed.mjs'],{stdio:'pipe'});
 files.forEach((f,i)=>assert.equal(readFileSync(f,'utf8'),before[i],f));
});
test('platform migrations stay inside nrs_ objects and protect records',()=>{
 for(const f of ['20261204220000_nrs_platform_v1.sql','20261205010000_nrs_business_model_v2.sql','20261205020000_nrs_operating_environment_v3.sql']){
  const sql=readFileSync('supabase/migrations/'+f,'utf8');
  assert.doesNotMatch(sql,/DROP TABLE|TRUNCATE|DROP SCHEMA/i,f);
  for(const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+)/g))assert.match(m[1],/^nrs_/,f);
 }
 const v3=readFileSync('supabase/migrations/20261205020000_nrs_operating_environment_v3.sql','utf8');
 assert.match(v3,/nrs_fin_append_only/);assert.match(v3,/requires written evidence/);
});
test('v4 client pages: quote, deliverable and buyer request exist with correct indexing',async()=>{
 const {readFile}=await import('node:fs/promises');
 const q=await readFile('dist/q/index.html','utf8'),r=await readFile('dist/r/index.html','utf8'),b=await readFile('dist/buy/index.html','utf8'),rb=await readFile('dist/robots.txt','utf8');
 assert.match(q,/noindex,nofollow/);assert.match(r,/noindex,nofollow/);assert.match(q,/data-commerce="quote"/);assert.match(b,/data-buy-form/);
 assert.match(rb,/Disallow: \/q\//);assert.match(rb,/Disallow: \/r\//);
 const cfg=await readFile('dist/assets/nrs-config.js','utf8');assert.match(cfg,/nrs-commerce/);
 for(const f of ['commerce.js','app.js','admin.js']){const js=await readFile('dist/assets/'+f,'utf8');assert.doesNotMatch(js,/\.innerHTML\s*=|insertAdjacentHTML/,f)}
 const app=await readFile('dist/assets/app.js','utf8');for(const v of ['executive','quotes','buyers','nrs_readiness','nrs_opportunity_ev','nrs_create_delivery_link'])assert.match(app,new RegExp(v));
});
test('v5 operations pages exist, private pages are not indexed, no innerHTML',async()=>{
 const {readFile}=await import('node:fs/promises');
 for(const [p,mode] of [['clean','book'],['clean/apply','apply'],['clean/job','job'],['clean/manage','manage'],['own','own'],['own/disclosure','disclosure'],['book','book']]){
  const html=await readFile('dist/'+p+'/index.html','utf8');assert.match(html,new RegExp('data-ops="'+mode+'"'),p);assert.match(html,/ops-public\.js/,p)}
 assert.match(await readFile('dist/clean/index.html','utf8'),/data-slug="coastal-cleaning"/);
 for(const p of ['clean/job','clean/manage','own/disclosure'])assert.match(await readFile('dist/'+p+'/index.html','utf8'),/noindex,nofollow/,p);
 const rb=await readFile('dist/robots.txt','utf8');for(const p of ['/clean/job/','/clean/manage/','/own/disclosure/'])assert.ok(rb.includes('Disallow: '+p),p);
 const own=await readFile('dist/own/index.html','utf8');assert.match(own,/do not publish income or earnings figures/);assert.doesNotMatch(own,/\$16,000|\$36,000/);
 const js=await readFile('dist/assets/ops-public.js','utf8');assert.doesNotMatch(js,/\.innerHTML\s*=|insertAdjacentHTML/);
 assert.match(await readFile('dist/assets/nrs-config.js','utf8'),/nrs-ops/);
});

test('consumer home is a truthful universal request front door, not a booking promise',()=>{
 const home=read('index.html');
 for(const fragment of ['What do you','need done?','data-demand-form','name="consent"','name="trap"','name="category"','name="zip"','No automatic charge','Other categories are requests for review','enterprise/','own/','clean/'])assert.ok(home.includes(fragment),fragment);
 assert.match(home,/service-demand\.js/);
 assert.match(read('legal/privacy/index.html'),/Universal service requests/);
 assert.match(read('admin/growth/index.html'),/noindex,nofollow/);
 assert.match(read('admin/growth/index.html'),/data-growth-admin/);
 assert.doesNotMatch(read('sitemap.xml'),/admin\/growth/);
 assert.match(read('sitemap.xml'),/enterprise\//);
 for(const f of ['assets/service-demand.js','assets/growth-admin.js','assets/growth-intelligence.mjs']){
   assert.doesNotMatch(read(f),/\.innerHTML\s*=|insertAdjacentHTML|service_role|sk_live_|sk_test_/i,f);
 }
});
