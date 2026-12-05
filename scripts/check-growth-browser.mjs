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

const mock=`window.fixtureCalls=[]; const params=new URLSearchParams(location.search);
const snapshot={observed_at:'2026-12-05T19:00:00Z',markets:[{category:'lawn',city:'wilmington',state:'NC',requests:8,qualified:5,unreviewed:3,uncovered_requests:8,uncovered_qualified:5,qualified_recurring:2,active_storefronts:0,card_enabled:0,active_providers:0,providers_with_current_docs:0,active_recurring_plans:0,processor_paid_records:0,manually_collected_records:0}],channels:[{source:'google_maps',requests:8,qualified:5}],zips:[{category:'lawn',city:'wilmington',state:'NC',zip:'28401',requests:8,qualified:5,qualified_recurring:2,configured_coverage:false}]};
const queue=[{id:'fixture-request',category:'lawn',city:'wilmington',state:'NC',zip:'28401',request_text:'Weekly lawn service fixture',contact_name:'Fixture customer',contact_email:'fixture@example.test',timing:'week',cadence:'recurring',source:'google_maps',status:'submitted',created_at:'2026-12-05T19:00:00Z',review_note:''}];
window.NRS={auth:{user:async()=>({id:'fixture-admin',email:'admin@example.test'})},db:{select:async(t,q)=>{if(t==='nrs_admins')return params.has('member')?[]:[{user_id:'fixture-admin'}];if(t==='nrs_service_demand')return structuredClone(queue);throw Error('Unexpected select '+t)},rpc:async(n,a)=>{window.fixtureCalls.push([n,a]);if(n==='nrs_submit_service_demand')return true;if(n==='nrs_growth_density')return structuredClone(snapshot);if(n==='nrs_review_service_demand'){queue[0].status=a.p_status;queue[0].review_note=a.p_note;return true;}throw Error('Unexpected RPC '+n)}}};`;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const {extname}=await import('node:path');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');
  if(path==='/assets/nrs-config.js'){res.setHeader('Content-Type',types['.js']);res.end('// fixture: no production config');return}
  if(path==='/assets/nrs-client.js'){res.setHeader('Content-Type',types['.js']);res.end(mock);return}
  if(!['/','/admin/growth/'].includes(path)&&!/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)){res.writeHead(404);res.end();return}
  const file=resolve('dist',path==='/'?'index.html':path==='/admin/growth/'?'admin/growth/index.html':path.slice(1));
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

 await cmd('Page.navigate',{url:origin+'/?service=lawn&src=google_maps#request'});
 await until(()=>evalJS('document.querySelector("[data-demand-form]")?.elements.category.value==="lawn"&&document.querySelector("[data-demand-form]")?.elements.source.value==="google_maps"'),'consumer form initialized');
 await width(390);await width(1440);
 await set('need','Weekly lawn care and routine trimming');await set('city','Wilmington');await set('state','NC');await set('zip','28401');await set('name','Fixture User');await set('email','fixture@example.test');
 await button('Request service');assert.equal(await evalJS('window.fixtureCalls.length'),0);
 await evalJS('document.querySelector("[name=consent]").click()');await button('Request service');
 await until(()=>evalJS('document.body.textContent.includes("Request received. This is not a booking")'),'request receipt');
 const calls=await evalJS('window.fixtureCalls');assert.equal(calls.length,1);assert.equal(calls[0][0],'nrs_submit_service_demand');assert.equal(calls[0][1].p_category,'lawn');assert.equal(calls[0][1].p_source,'google_maps');assert.equal(calls[0][1].p_consent,true);
 await cmd('Page.navigate',{url:origin+'/admin/growth/?member=1'});
 await until(()=>evalJS('document.body.textContent.includes("Not authorized")'),'member denied');assert.equal(await evalJS('window.fixtureCalls.length'),0);
 await cmd('Page.navigate',{url:origin+'/admin/growth/'});
 await until(()=>evalJS('document.body.textContent.includes("Growth & market density")&&document.body.textContent.includes("Operating model investigations")&&document.body.textContent.includes("Weekly lawn service fixture")'),'growth admin loaded');
 await width(390);await width(1440);
 assert.ok(await evalJS('document.body.textContent.includes("Investigation candidate")&&document.body.textContent.includes("28401")&&document.body.textContent.includes("Not configured")'));
 await evalJS('document.querySelector("[aria-label^=\\\"Review reason\\\"]").value="Confirmed interest manually"');
 await button('Save review');await until(()=>evalJS('window.fixtureCalls.some(x=>x[0]==="nrs_review_service_demand")&&document.body.textContent.includes("Review: Confirmed interest manually")'),'review saved');
 assert.deepEqual(await evalJS('window.fixtureCalls.filter(x=>x[0]==="nrs_review_service_demand")'),[['nrs_review_service_demand',{p_id:'fixture-request',p_status:'qualified',p_note:'Confirmed interest manually'}]]);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,mode:'isolated fixture',views:['Consumer home','Growth admin'],viewports:[390,1440],consentRequired:true,taggedRequest:true,memberDenied:true,reviewRPC:true,blueprint:true,externalActions:0,runtimeErrors:errors.length}));
}finally{
 socket?.close();child.kill();await new Promise(r=>server.close(r));
 await sleep(250);await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});
}
