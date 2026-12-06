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

const mock="window.fixtureCalls=[];const params=new URLSearchParams(location.search);const req='aaaaaaaa-aaaa-4aaa-8aaa-000000000021',workspace='aaaaaaaa-aaaa-4aaa-8aaa-000000000011',ref='aaaaaaaa-aaaa-4aaa-8aaa-000000000041';\nconst record={id:req,category:'turnover',city:'Wilmington',state:'NC',status:'qualified',created_at:'2026-12-05T00:00:00Z',candidates:[{workspace_id:workspace,brand:'Fixture Turnovers'}],referrals:[]};\nconst state={workspaces:[],buyer_requests:[],manager:null,admin:null};\nwindow.NRS={auth:{consumeUrlSession:()=>null,user:async()=>params.has('signedout')?null:{id:'fixture-buyer'},signOut:async()=>{}},db:{rpc:async(n,a)=>{window.fixtureCalls.push([n,a]);if(n==='nrs_da_snapshot')return structuredClone(state);if(n==='nrs_da_claim'){state.buyer_requests=[record];return req}if(n==='nrs_da_command'&&a.p_action==='choose_enterprise'){if(a.p_payload.consent!==true)throw Error('Consent required');record.candidates=[];record.referrals=[{id:ref,brand:'Fixture Turnovers',state:'offered',available:true,expires_at:'2026-12-07T00:00:00Z',slug:null}];return {ok:true,referral_id:ref}}if(n==='nrs_da_command'&&a.p_action==='withdraw_referral'){record.referrals[0].state='withdrawn';record.referrals[0].available=false;return {ok:true}}throw Error('Unexpected RPC '+n)}}};";
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const {extname}=await import('node:path');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');
  if(path==='/assets/nrs-config.js'){res.setHeader('Content-Type',types['.js']);res.end('// fixture: no production config');return}
  if(path==='/assets/nrs-client.js'){res.setHeader('Content-Type',types['.js']);res.end(mock);return}
  if(path!=='/client/demand/'&&!/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)){res.writeHead(404);res.end();return}
  const file=resolve('dist',path==='/client/demand/'?'client/demand/index.html':path.slice(1));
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

 await cmd('Page.navigate',{url:origin+'/client/demand/?signedout=1'});
 await until(()=>evalJS('document.body.textContent.includes("Create account")'),'signed-out entry');
 await cmd('Page.navigate',{url:origin+'/client/demand/'});
 await until(()=>evalJS('document.body.textContent.includes("My service requests")'),'demand module loaded');
 await width(390);await width(1440);
 await evalJS('document.querySelector("[aria-label=\\"Request receipt code\\"]").value="aaaaaaaa-aaaa-4aaa-8aaa-000000000031"');
 await button('Link my request');await until(()=>evalJS('document.body.textContent.includes("Fixture Turnovers")'),'request linked');
 await button('Request referral to this business');assert.equal((await evalJS('window.fixtureCalls.filter(x=>x[0]==="nrs_da_command")')).length,0);
 await evalJS('document.querySelector("input[type=checkbox]").checked=true');await button('Request referral to this business');
 await until(()=>evalJS('document.body.textContent.includes("offered · expires")'),'customer selected referral');
 assert.equal(await evalJS('Array.from(document.querySelectorAll("a")).every(a=>!a.getAttribute("href")?.includes("book/"))'),true);
 const calls=await evalJS('window.fixtureCalls.filter(x=>x[0]==="nrs_da_command")');assert.equal(calls.length,1);assert.equal(calls[0][1].p_payload.consent,true);
 await button('Withdraw referral');await until(()=>evalJS('document.body.textContent.includes("withdrawn · expires")'),'withdrawn');
 await width(390);await width(1440);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,mode:'isolated browser with mocked RPCs',viewports:[390,1440],signedOut:true,claimRPC:true,consentRequired:true,customerChoice:true,noBookingLinkBeforeAcceptance:true,withdrawal:true,runtimeErrors:errors.length,externalActions:0}));
}finally{socket?.close();child.kill();await new Promise(r=>server.close(r));await sleep(250);await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});}
