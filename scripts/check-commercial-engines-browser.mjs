// Optional isolated real-browser acceptance test. Run npm run build first, then:
// NRS_BROWSER=/path/to/chromium node scripts/check-growth-browser.mjs
// All auth, records and RPCs are local fixtures; no production requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
const browser=process.env.NRS_BROWSER;
if(!browser)throw new Error('Set NRS_BROWSER to the local Chromium or Edge executable.');

const mock="window.fixtureCalls=[];const params=new URLSearchParams(location.search),workspace='aaaaaaaa-aaaa-4aaa-8aaa-000000000011',ref='aaaaaaaa-aaaa-4aaa-8aaa-000000000041';\nconst measure={readiness:{current_gates:0,required_gates:6,held:true,paused:false,next_action:'Complete readiness evidence'},workforce:{reviewed_provider_daily_slots:0,reviewed_reviewer_daily_slots:0,provider_document_records:0,assigned_today:0},physical:{completed_records_30d:0,manual_collection_records_30d:0,recorded_card_gross_cents_30d:0,processor_available_net_cents_30d:0,available_records_with_provider_pay_30d:0,net_less_recorded_provider_pay_cents_30d:0,attributed_plans:0,next_7d_unassigned:0},remote:{queued:0,review_pending:0,delivered_30d:0,customer_accepted_30d:0,current_funded_net_cents:0,fresh_model_headroom_cents:0,frontier_cost_cents_30d:0,model_policy_qualified:false,frontier_route_eligible_for_review:false}};\nconst manager={measurement:measure,gates:[],subjects:[],workforce:[],work_plan:[],history:[]};\nconst data={workspaces:params.has('buyer')?[]:[{id:workspace,name:'Fixture enterprise'}],manager:null,admin:null,buyer_referrals:params.has('buyer')?[{referral_id:ref,brand:'Fixture Turnover',state:'accepted',linked:false}]:[]};\nwindow.NRS={auth:{consumeUrlSession:()=>null,user:async()=>params.has('signedout')?null:{id:'fixture-user'},signOut:async()=>{}},db:{rpc:async(n,a)=>{window.fixtureCalls.push([n,a]);if(n==='nrs_ce_snapshot')return structuredClone({...data,manager:a.p_workspace?manager:null});if(n==='nrs_ce_command'&&a.p_action==='propose_gate'){if(a.p_payload.consent!==true)throw Error('Consent');manager.gates=[{gate:a.p_payload.gate,evidence_ref:a.p_payload.note,review_state:'pending',current:false}];return {ok:true,commercial_release:false}}if(n==='nrs_ce_link'){data.buyer_referrals[0].linked=true;return true}throw Error('Unexpected RPC '+n)}}};";
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const {extname}=await import('node:path');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');
  if(path==='/assets/nrs-config.js'){res.setHeader('Content-Type',types['.js']);res.end('// fixture: no production config');return}
  if(path==='/assets/nrs-client.js'){res.setHeader('Content-Type',types['.js']);res.end(mock);return}
  if(path!=='/client/commercial/'&&!/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)){res.writeHead(404);res.end();return}
  const file=resolve('dist',path==='/client/commercial/'?'client/commercial/index.html':path.slice(1));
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
 
 const set=(name,value)=>evalJS('(()=>{const x=document.querySelector('+JSON.stringify('[name="'+name+'"]')+');if(!x)throw Error("Missing field");x.value='+JSON.stringify(value)+';x.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 const button=text=>evalJS('(()=>{const x=[...document.querySelectorAll("button")].find(x=>x.textContent.trim()==='+JSON.stringify(text)+');if(!x||x.disabled)throw Error("Missing button "+'+JSON.stringify(text)+');x.click();return true})()');
 const width=async w=>{await cmd('Emulation.setDeviceMetricsOverride',{width:w,height:920,deviceScaleFactor:1,mobile:false});await sleep(160);const m=await evalJS('({width:innerWidth,scroll:document.documentElement.scrollWidth})');assert.equal(m.width,w);assert.ok(m.scroll<=w+2,'page overflow at '+w+'px: '+m.scroll);return m;};
 await cmd('Runtime.enable');await cmd('Page.enable');
 await cmd('Emulation.setDeviceMetricsOverride',{width:1440,height:920,deviceScaleFactor:1,mobile:false});

 await cmd('Page.navigate',{url:origin+'/client/commercial/?signedout=1'});
 await until(()=>evalJS('document.body.textContent.includes("Create account")'),'signed-out');
 await cmd('Page.navigate',{url:origin+'/client/commercial/'});
 await until(()=>evalJS('document.body.textContent.includes("Commercial reconciliation")'),'manager workspace');
 await width(390);await width(1440);
 await evalJS('document.querySelector("textarea").value="Fixture scope evidence reviewed"');
 await button('Submit Business, licensing and insurance evidence');assert.equal((await evalJS('window.fixtureCalls.filter(x=>x[0]==="nrs_ce_command")')).length,0);
 await evalJS('document.querySelector("input[type=checkbox]").checked=true');await button('Submit Business, licensing and insurance evidence');
 await until(()=>evalJS('document.body.textContent.includes("pending")'),'evidence submitted');
 assert.equal((await evalJS('window.fixtureCalls.filter(x=>x[0]==="nrs_ce_command")')).length,1);
 assert.ok(await evalJS('document.body.textContent.includes("Private launch hold")'));
 await cmd('Page.navigate',{url:origin+'/client/commercial/?buyer=1'});
 await until(()=>evalJS('document.body.textContent.includes("Fixture Turnover")'),'buyer workspace');
 await width(390);await width(1440);
 await evalJS('document.querySelector("input[type=password]").value="fixture-private-management-token"');
 await button('Link my existing booking');assert.equal((await evalJS('window.fixtureCalls.filter(x=>x[0]==="nrs_ce_link")')).length,0);
 await evalJS('document.querySelector("input[type=checkbox]").checked=true');await button('Link my existing booking');
 await until(()=>evalJS('document.body.textContent.includes("Booking already linked")'),'booking linked');
 assert.equal(await evalJS('document.body.textContent.includes("fixture-private-management-token")'),false);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,mode:'isolated browser with mocked RPCs',viewports:[390,1440],signedOut:true,managerEvidence:true,consentRequired:true,privateLaunchHold:true,buyerAttribution:true,noTokenDisplayed:true,externalActions:0,runtimeErrors:errors.length}));
}finally{socket?.close();child.kill();await new Promise(r=>server.close(r));await sleep(250);await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});}
