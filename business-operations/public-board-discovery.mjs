// Bounded, read-only adapter for selected public employer job boards.
// Official GET API: https://docs.greenhouse.io/job-board . No applicant records, accounts,
// applications, messaging, redirects, or automatic source enumeration.
import {normalizePacket,PACKET_SCHEMA} from '../assets/bo-interoperability.mjs';
export const BOARDS=Object.freeze([
 Object.freeze({token:'guildgaragegroup',company:'Guild Garage Group',segment:'home_services'}),
 Object.freeze({token:'offshorelaunch',company:'Offshore Launch',segment:'outsourcing_partner'})
]);
const rolePattern=/\b(dispatcher|dispatch coordinator|customer service|customer support|administrative assistant|office manager|operations coordinator|operations assistant|scheduling coordinator|virtual assistant)\b/i;
const exclude=/\b(technician|engineer|director|vice president|licensed|driver|nurse)\b/i;
const estimates={estimated_fee_cents:150000,estimated_cost_cents:90000,acquisition_cost_cents:5000,downside_cents:10000};
async function readJson(fetcher,url){
 const res=await fetcher(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{accept:'application/json'}});
 if(!res.ok)throw Error('Public board HTTP '+res.status);
 if(!res.body)throw Error('No public board response body');
 const reader=res.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024*1024){await reader.cancel();throw Error('Response exceeds bounded intake')}chunks.push(value)}}finally{reader.releaseLock()}
 const b=new Uint8Array(size);let offset=0;for(const c of chunks){b.set(c,offset);offset+=c.byteLength}
 return JSON.parse(new TextDecoder().decode(b));
}
export function extractBoardSignal(board,body,now=new Date()){
 if(!BOARDS.includes(board)||!Array.isArray(body?.jobs))throw Error('Unknown board or response shape');
 const eligible=[];
 for(const j of body.jobs.slice(0,1000)){
  if(!j||!Number.isSafeInteger(j.id)||j.id<=0||j.internal_job_id==null||typeof j.title!=='string'||j.title.length>120||!rolePattern.test(j.title)||exclude.test(j.title))continue;
  if(j.application_deadline&&(!Number.isFinite(Date.parse(j.application_deadline))||Date.parse(j.application_deadline)<now.getTime()))continue;
  let u;try{u=new URL(j.absolute_url)}catch{continue}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!['boards.greenhouse.io','job-boards.greenhouse.io'].includes(u.hostname)||u.pathname.replace(/\/$/,'')!=='/'+board.token+'/jobs/'+j.id)continue;
  eligible.push({id:j.id,title:j.title.trim(),url:u.origin+u.pathname,updated:Number.isFinite(Date.parse(j.updated_at))?Date.parse(j.updated_at):0});
 }
 eligible.sort((a,b)=>b.updated-a.updated||a.id-b.id);
 if(!eligible.length)return null;
 const x=eligible[0];
 return {company:board.company,segment:board.segment,signal_type:'hiring_signal',source_url:x.url,observed_on:now.toISOString().slice(0,10),
  signal_summary:'Public employer board lists '+x.title+'. This is a hiring signal only; confirm the role and whether limited reporting or administrative support is useful. No outsourcing demand, purchasing budget or contact permission established.',
  possible_scope:['workload_report'],...estimates};
}
export async function discoverPublicBoards({fetcher=fetch,now=new Date()}={}){
 const records=[],observations=[];
 for(const board of BOARDS){
  try{
   const body=await readJson(fetcher,'https://boards-api.greenhouse.io/v1/boards/'+board.token+'/jobs');
   const record=extractBoardSignal(board,body,now);if(record)records.push(record);
   observations.push({company:board.company,status:record?'candidate_found':'no_matching_published_role',public_jobs:Array.isArray(body.jobs)?body.jobs.length:0});
  }catch{observations.push({company:board.company,status:'source_unavailable'});}
 }
 const packet=records.length?normalizePacket({schema:PACKET_SCHEMA,adapter_id:'public.research.v1',records},now):null;
 return {packet,observations,source_requests:BOARDS.length,customer_data:false,external_commercial_actions:0,automatic_import:false};
}
