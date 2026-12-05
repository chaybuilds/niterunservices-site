// Optional isolated real-browser acceptance test. Run npm run build first, then:
// NRS_BROWSER=/path/to/chromium node scripts/check-entrepreneurship-browser.mjs
// All auth, records and RPCs are local fixtures; no production requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
const browser=process.env.NRS_BROWSER;
if(!browser)throw new Error('Set NRS_BROWSER to the local Chromium or Edge executable.');
const user='fixture-user',ws='fixture-business',row=v=>({workspace_id:ws,...v});
const catalog=JSON.parse(await readFile('platform/catalog.json','utf8'));
const defs=JSON.parse(await readFile('platform/service-definitions.json','utf8'));
const data={
 nrs_service_definitions:defs.map(d=>({id:d.id,name:d.name,definition:d,availability:d.availability})),
 nrs_catalog_items:catalog,nrs_capabilities:[{id:'production.website_audit',maturity:'tested'}],nrs_distribution_offers:[],nrs_memberships:[{workspace_id:ws,role:'owner'}],nrs_admins:[],nrs_partner_applications:[],
 nrs_workspaces:[{id:ws,name:'Fixture Agency',paused:false,created_at:'2026-01-01'}],
 nrs_business_profiles:[row({brand_name:'Fixture Agency',business_type:'digital-agency',target_markets:[]})],
 nrs_service_instances:[row({id:'fixture-inst',status:'active',service_id:'digital-agency',automation_mode:'supervised',service_version:1})],
 nrs_objectives:[row({id:'fixture-obj',instance_id:'fixture-inst',title:'Discover customers',metric:'qualified_opportunities',target_value:3,status:'active',icp:{industry:'dentists',city:'Wilmington',state:'NC',radius_km:10},offer:'Website audit for local businesses'})],
 nrs_workflow_runs:[],nrs_opportunities:[row({id:'opp-one',name:'Fixture Dental',status:'qualified',score:88,website:'https://example.com',website_verified:true,evidence_id:'ev1'}),row({id:'opp-two',name:'Fixture Bakery',status:'new',score:60})],
 nrs_approvals:[row({opportunity_id:'opp-one',status:'approved'})],nrs_audit_events:[],nrs_controls:[{global_execution_enabled:true}],
 nrs_offerings:[row({source:'wholesale',item_id:'website-audit',active:true,retail_cents:12900})],nrs_orders:[row({id:'order-one',opportunity_id:'opp-one',status:'delivered',deliverable_id:'fixture-doc'})],
 nrs_financial_entries:[row({order_id:'order-one',kind:'revenue',verification:'reported',amount_cents:12900})],nrs_proposals:[],nrs_review_missions:[],nrs_review_receipts:[]
};
const mock='const data='+JSON.stringify(data)+'; const params=new URLSearchParams(location.search);if(params.has("new-account")){data.nrs_memberships=[];data.nrs_workspaces=[];}if(params.has("market-inactive"))data.nrs_offerings=[];window.fixtureCalls=[]; window.NRS={auth:{user:async()=>({id:'+JSON.stringify(user)+',email:"fixture@example.test"})},db:{select:async(t,q)=>structuredClone(data[t]||[]),rpc:async(n,a)=>{window.fixtureCalls.push([n,a]);if(n==="nrs_schedule_review"){if(a.p_workspace!=="fixture-business"||a.p_objective!=="fixture-obj"||a.p_kind!=="sales.review"||a.p_interval!==15||a.p_max_runs!==4)throw Error("Unexpected schedule request");data.nrs_review_missions.push({id:"fixture-review",workspace_id:a.p_workspace,objective_id:a.p_objective,kind:a.p_kind,state:"active",completed_runs:0,max_runs:a.p_max_runs,interval_minutes:a.p_interval,created_at:"2026-12-05T00:00:00Z",next_due_at:"2026-12-05T00:00:00Z",expires_at:"2026-12-12T00:00:00Z"});return "fixture-review";}if(n==="nrs_control_review"){if(a.p_mission!=="fixture-review"||a.p_state!=="paused")throw Error("Unexpected control request");data.nrs_review_missions[0].state=a.p_state;return null;}if(n==="nrs_set_offering"){if(a.p_workspace!=="fixture-business"||a.p_item!=="website-audit"||a.p_source!=="wholesale"||a.p_active!==true)throw Error("Unexpected offering mutation");data.nrs_offerings=[{workspace_id:a.p_workspace,source:a.p_source,item_id:a.p_item,retail_cents:a.p_retail_cents,active:true}];return null;}if(n!=="nrs_set_opportunity_status")throw Error("Unexpected fixture mutation "+n);const o=data.nrs_opportunities.find(x=>x.id===a.p_opportunity);if(!o||a.p_status!=="qualified")throw Error("Unexpected qualification");o.status=a.p_status;return null;}},newKey:()=>"fixture-key",runWorker:()=>{throw Error("Unexpected worker")},runAudit:()=>{throw Error("Unexpected audit")}};';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const {extname}=await import('node:path');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');
  if(path==='/assets/nrs-config.js'){res.setHeader('Content-Type',types['.js']);res.end('// fixture: no production config');return}
  if(path==='/assets/nrs-client.js'){res.setHeader('Content-Type',types['.js']);res.end(mock);return}
  if(path!=='/app/'&&!/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)){res.writeHead(404);res.end();return}
  const file=resolve('dist',path==='/app/'?'app/index.html':path.slice(1));
  res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');
  res.end(await readFile(file));
 }catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const dir=await mkdtemp(join(tmpdir(),'nrs-fixture-browser-'));
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore',windowsHide:true});
let spawnError;child.on('error',e=>spawnError=e);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=10000){const start=Date.now();while(Date.now()-start<timeout){if(spawnError)throw spawnError;const value=await fn();if(value)return value;await sleep(120)}throw new Error('Timed out: '+label);}
let socket;
try{
 const port=await until(async()=>{try{return Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0])||null}catch{return null}},'browser debugging port');
 const target=await until(async()=>{try{return (await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page')?.webSocketDebuggerUrl}catch{return null}},'page target');
 socket=new WebSocket(target);
 await new Promise((res,rej)=>{socket.addEventListener('open',res,{once:true});socket.addEventListener('error',rej,{once:true})});
 let serial=0;const waiting=new Map(),errors=[];
 socket.addEventListener('message',e=>{const v=JSON.parse(e.data);if(v.method==='Runtime.exceptionThrown')errors.push(v.params.exceptionDetails?.exception?.description||v.params.exceptionDetails?.text);if(v.id&&waiting.has(v.id)){const p=waiting.get(v.id);waiting.delete(v.id);v.error?p.reject(new Error(v.error.message)):p.resolve(v.result)}});
 const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;waiting.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(waiting.delete(id))reject(new Error('CDP timeout '+method))},12000).unref()});
 const evalJS=async expression=>{const r=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 const ready=label=>until(()=>evalJS('document.querySelector(".app-main h1")?.textContent === '+JSON.stringify(label)),label);
 const type=(label,value)=>evalJS('(()=>{const x=document.querySelector('+JSON.stringify('[aria-label="'+label+'"]')+');if(!x)throw Error("Missing input");x.value='+JSON.stringify(value)+';x.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const clickButton=text=>evalJS('(()=>{const x=[...document.querySelectorAll("button")].find(x=>x.textContent.trim()==='+JSON.stringify(text)+');if(!x||x.disabled)throw Error("Missing or disabled button");x.click();return true})()');
 const width=async w=>{await cmd('Emulation.setDeviceMetricsOverride',{width:w,height:920,deviceScaleFactor:1,mobile:false});await sleep(160);const m=await evalJS('({width:innerWidth,scroll:document.documentElement.scrollWidth})');assert.equal(m.width,w);assert.ok(m.scroll<=w+2,'page overflow at '+w+'px: '+m.scroll);return m;};
 await cmd('Runtime.enable');await cmd('Page.enable');
 await cmd('Emulation.setDeviceMetricsOverride',{width:1440,height:920,deviceScaleFactor:1,mobile:false});
 await cmd('Page.navigate',{url:origin+'/app/#offer-studio'});await ready('Offer studio');
 await type('Package name','Fixture Growth Package');
 await evalJS('document.querySelector('+JSON.stringify('[aria-label="Select Website maintenance"]')+').click()');
 await clickButton('Use suggested prices');
 await type('Other one-time costs','10.00');
 assert.ok(await evalJS('document.body.textContent.includes("Monthly economics")&&document.body.textContent.includes("not open for fulfillment")&&document.body.textContent.includes("$65.96")'));
 await clickButton('Save draft on this device');
 assert.ok(await evalJS('document.body.textContent.includes("Draft saved on this browser")'));
 await width(390);await width(1440);
 await cmd('Page.reload',{ignoreCache:true});await ready('Offer studio');
 assert.equal(await evalJS('document.querySelector('+JSON.stringify('[aria-label="Package name"]')+').value'),'Fixture Growth Package');
 await evalJS('location.hash="acquisition"');await ready('Customer acquisition');
 assert.ok(await evalJS('document.body.textContent.includes("Payment needs reconciliation")&&document.body.textContent.includes("Fixture Dental")'));
 await type('Search prospects','Bakery');
 assert.equal(await evalJS('document.querySelectorAll(".opps tbody tr").length'),1);
 await clickButton('Qualify');
 await until(()=>evalJS('window.fixtureCalls?.length===1&&document.querySelector(".app-main")?.textContent.includes("Qualified")'),'qualification');
 assert.deepEqual(await evalJS('window.fixtureCalls'),[['nrs_set_opportunity_status',{p_opportunity:'opp-two',p_status:'qualified'}]]);
 await evalJS('(()=>{const s=document.querySelector('+JSON.stringify('[aria-label="Acquisition stage"]')+');s.value="qualified";s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
 assert.equal(await evalJS('document.querySelectorAll(".opps tbody tr").length'),1);
 await width(390);await width(1440);
 await cmd('Page.navigate',{url:origin+'/app/?market-inactive=1#marketplace'});await ready('Opportunity marketplace');
 assert.ok(await evalJS('document.body.textContent.includes("Pilot workflow")&&document.body.textContent.includes("No buyer request exchange is enabled")'));
 await type('Search opportunities','website quality audit');
 await until(()=>evalJS('document.querySelectorAll("[data-market-card]").length===1'),'marketplace filter');
 const auditSelector='[data-market-card="service:website-audit"]';
 await evalJS('document.querySelector('+JSON.stringify(auditSelector+' summary.linklike:last-of-type')+')?.click()');
 await evalJS('(()=>{const e=document.querySelector('+JSON.stringify(auditSelector)+');const d=[...e.querySelectorAll("details")].find(x=>x.textContent.includes("Save offering"));d.open=true;return true;})()');
 await type('Proposed retail price for Website quality audit','149.00');
 await clickButton('Save offering');
 await until(()=>evalJS('window.fixtureCalls?.some(x=>x[0]==="nrs_set_offering")&&document.body.textContent.includes("Selected for your business")'),'offering activation');
 assert.deepEqual(await evalJS('window.fixtureCalls'),[['nrs_set_offering',{p_workspace:ws,p_source:'wholesale',p_item:'website-audit',p_retail_cents:14900,p_active:true}]]);
 await width(390);await width(1440);
 await cmd('Page.navigate',{url:origin+'/app/?review-test=1#review-workforce'});await ready('Recurring missions');
 assert.ok(await evalJS('document.body.textContent.includes("No recurring reviews authorized yet")'));
 assert.ok(await evalJS('[...document.querySelectorAll("button")].find(x=>x.textContent.trim()==="Authorize recurring review").disabled'));
 await evalJS('document.querySelector('+JSON.stringify('[aria-label="Authorize recurring review"]')+').click()');
 await clickButton('Authorize recurring review');
 await until(()=>evalJS('window.fixtureCalls?.some(x=>x[0]==="nrs_schedule_review")&&document.body.textContent.includes("0 / 4 completed")'),'schedule recurring review');
 await clickButton('Pause');
 await until(()=>evalJS('window.fixtureCalls?.some(x=>x[0]==="nrs_control_review")&&document.body.textContent.includes("paused")'),'pause recurring review');
 assert.deepEqual(await evalJS('window.fixtureCalls'),[['nrs_schedule_review',{p_workspace:ws,p_objective:'fixture-obj',p_kind:'sales.review',p_interval:15,p_max_runs:4}],['nrs_control_review',{p_mission:'fixture-review',p_state:'paused'}]]);
 await width(390);await width(1440);
 await cmd('Page.navigate',{url:origin+'/app/?new-account=1'});
 await until(()=>evalJS('document.body.textContent.includes("Choose your starting point")&&document.body.textContent.includes("Start with this service")'),'browse-first onboarding');
 assert.equal(await evalJS('window.fixtureCalls.length'),0);
 await width(390);await width(1440);
 await clickButton('Start with this service');
 await until(()=>evalJS('document.body.textContent.includes("Establish your business identity")'),'guided pilot setup');
 assert.equal(await evalJS('window.fixtureCalls.length'),0);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,mode:'isolated fixture',pages:['Offer studio','Customer acquisition','Opportunity marketplace','Recurring missions','Browse-first onboarding'],viewports:[390,1440],draftPersistence:true,qualificationRPCFixture:true,marketplaceSelectionRPCFixture:true,recurringReviewRPCFixture:true,setupNoMutation:true,externalActions:0,runtimeErrors:errors.length}));
}finally{
 socket?.close();child.kill();await new Promise(r=>server.close(r));
 await sleep(250);await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});
}
