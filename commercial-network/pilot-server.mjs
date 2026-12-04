import http from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openPilotStore} from './pilot-store.mjs';
import {pilotActors,seedPilot} from './pilot-seed.mjs';
import {evaluateOpportunity} from './intelligence.mjs';
import {startWorkforceLoop} from './workforce.mjs';

const digest=s=>createHash('sha256').update(s).digest();
const staticFiles={
  '/':['./pilot-ui.html','text/html; charset=utf-8'],
  '/pilot-ui.js':['./pilot-ui.js','text/javascript; charset=utf-8'],
  '/pilot-ui.css':['./pilot-ui.css','text/css; charset=utf-8']
};
async function body(req){
  if(!(req.headers['content-type']||'').startsWith('application/json'))throw Error('JSON required');
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>128000)throw Error('request too large');chunks.push(chunk);}
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('JSON object required');
  return data;
}
export function createPilotServer({store,tokens}){
  const entries=Object.entries(tokens).map(([role,token])=>{
    if(!Object.hasOwn(pilotActors,role)||typeof token!=='string'||token.length<32||token.length>256)throw Error('invalid pilot token configuration');
    return {hash:digest(token),actor:pilotActors[role]};
  });
  if(!tokens.admin||!tokens.operator||new Set(Object.values(tokens)).size!==entries.length)throw Error('distinct admin and operator tokens required');
  function authenticate(req){
    const auth=req.headers.authorization||'';
    if(!auth.startsWith('Bearer ')||auth.length>263)return null;
    const hash=digest(auth.slice(7));
    return entries.find(e=>timingSafeEqual(hash,e.hash))?.actor||null;
  }
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
    try{
      const host=req.headers.host||'';
      if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))return json(403,{error:'loopback host required'});
      if(req.headers.origin&&req.headers.origin!=='http://'+host)return json(403,{error:'cross-origin request denied'});
      const path=new URL(req.url,'http://127.0.0.1').pathname;
      if(req.method==='GET'&&Object.hasOwn(staticFiles,path)){
        const [file,type]=staticFiles[path];res.writeHead(200,{'Content-Type':type});return res.end(readFileSync(new URL(file,import.meta.url)));
      }
      if(req.method==='GET'&&path==='/api/health')return json(200,{mode:'local_fixture',liveCommerce:false});
      const actor=authenticate(req);
      if(!actor)return json(401,{error:'valid local pilot token required'});
      if(req.method==='GET'&&path==='/api/state')return json(200,store.read(actor));
      if(req.method==='GET'&&path==='/api/workforce')return json(200,store.workforce.read(actor));
      if(req.method!=='POST')return json(404,{error:'not found'});
      if(path==='/api/seed'){await body(req);return json(200,{events:seedPilot(store,actor).length,classification:'synthetic_fixture'});}
      if(path==='/api/commands')return json(200,store.dispatch(actor,await body(req)));
      if(path==='/api/production')return json(200,store.runProduction(actor,await body(req)));
      if(path==='/api/intelligence')return json(200,evaluateOpportunity(await body(req)));
      if(path==='/api/workforce/schedule')return json(200,{id:store.workforce.schedule(actor,await body(req))});
      if(path==='/api/workforce/control'){const d=await body(req);return json(200,{state:store.workforce.control(actor,d.id,d.action,d.operatorId??actor.operatorId)});}
      if(path==='/api/workforce/tick'){if(actor.role!=='admin')return json(403,{error:'admin required'});await body(req);return json(200,{runs:store.workforce.tick()});}
      return json(404,{error:'not found'});
    }catch(e){
      // No request body or token is logged. Limit error details for this local pilot.
      if(!res.headersSent)return json(400,{error:String(e?.message||'request failed').slice(0,300)});
      res.end();
    }
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {NRS_PILOT_DB,NRS_PILOT_ADMIN_TOKEN,NRS_PILOT_OPERATOR_TOKEN,NRS_PILOT_OPERATOR_B_TOKEN,NRS_PILOT_PORT='8787'}=process.env;
  if(!NRS_PILOT_DB)throw Error('set NRS_PILOT_DB to a private local path outside the repository');
  const port=Number(NRS_PILOT_PORT);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('invalid pilot port');
  const store=openPilotStore(NRS_PILOT_DB);
  const tokens={admin:NRS_PILOT_ADMIN_TOKEN,operator:NRS_PILOT_OPERATOR_TOKEN,...(NRS_PILOT_OPERATOR_B_TOKEN?{operatorB:NRS_PILOT_OPERATOR_B_TOKEN}:{})};
  const server=createPilotServer({store,tokens});
  server.listen(port,'127.0.0.1',()=>console.log('NITERUN local fixture console: http://127.0.0.1:'+port));
  const stopLoop=startWorkforceLoop(store.workforce,{onError:()=>console.error('Local workforce tick failed; retrying on next bounded tick')});
  const stop=()=>{stopLoop();server.close(()=>{store.close();process.exit(0);});};
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
}
