// Provider-neutral acquisition boundary. Only reviewable public business evidence crosses it.
// All writes use authenticated, workspace-scoped RPCs. A packet is NOT authorization.
export const PACKET_SCHEMA='nrs.business-research.v1';
export const ADAPTERS=Object.freeze([
 {id:'nrs.discovery.v1',name:'NiteRun existing discovery',capability:'research.read',mode:'workspace_read',implementation:'existing nrs_opportunities',status:'implemented'},
 {id:'public.research.v1',name:'Public research exchange',capability:'research.import',mode:'reviewed_packet',implementation:'versioned JSON packet',status:'implemented'},
 {id:'shared.network.v1',name:'NITERUN shared network / agent handoff',capability:'research.import',mode:'reviewed_packet',implementation:'manual reviewed output exchange; not a direct model connection',status:'implemented_packet_boundary'},
 {id:'nrs.portal.v1',name:'Managed Operations customer portal',capability:'work.intake / delivery.reviewed',mode:'authenticated_rpc',implementation:'existing portal RPCs',status:'implemented_backend'},
 {id:'nrs.frontier.v1',name:'Funded model worker',capability:'draft.prepare',mode:'funded_worker',implementation:'existing fenced budget runtime',status:'disabled_pending_qualification'},
 {id:'nrs.partner.v1',name:'Distribution partner network',capability:'partner.referral',mode:'agreement_scoped_rpc',implementation:'existing prospect and contract pipeline plus attribution',status:'implemented_backend'},
 {id:'mail.pending',name:'Mail OS / Resend / Gmail',capability:'email.inbound / email.send',mode:'requires_scoped_grant',implementation:'not connected; sender/tenant/signature/approval required',status:'not_connected'},
 {id:'crm.pending',name:'CRM / calendar / documents',capability:'records.read / approved_write',mode:'requires_scoped_grant',implementation:'not connected; OAuth and per-client permissions required',status:'not_connected'}
]);
const SOURCES=new Set(ADAPTERS.slice(0,3).map(x=>x.id));
const SEGMENTS=new Set(['home_services','property_management','ecommerce','professional_services','outsourcing_partner','other']);
const SCOPE=new Set(['data_cleanup','workload_report','request_triage','response_draft']);
const FIELDS=['company','segment','signal_type','source_url','observed_on','signal_summary','possible_scope','estimated_fee_cents','estimated_cost_cents','acquisition_cost_cents','downside_cents'];
const pii=/(?:\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b(?:sk_(?:live|test)_|whsec_|sb_secret_)[a-z0-9_-]+|(?:password|access token|api key)\s*[:=]|\b\d{3}-\d{2}-\d{4}\b)/i;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const str=(v,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max||pii.test(v))throw Error('Invalid or sensitive research text');return v.trim()};
const amount=(v,max)=>{if(!Number.isSafeInteger(v)||v<0||v>max)throw Error('Amounts must be nonnegative integer USD cents');return v};
const strict=(o,keys)=>obj(o)&&Object.keys(o).every(k=>keys.includes(k))&&keys.every(k=>Object.hasOwn(o,k));
export function publicSource(v){
 const raw=str(v,10,500),u=new URL(raw);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname==='localhost'||!u.hostname.includes('.')||/^(?:\d+\.){3}\d+$/.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal'))throw Error('Public HTTPS source required');
 // No fetch or navigation occurs in normalization. Preserve the observed source URL.
 return raw;
}
export function normalizePacket(packet,now=new Date()){
 if(!strict(packet,['schema','adapter_id','records'])||packet.schema!==PACKET_SCHEMA||!SOURCES.has(packet.adapter_id)||!Array.isArray(packet.records)||packet.records.length<1||packet.records.length>50||JSON.stringify(packet).length>100000)throw Error('Invalid research packet or batch size (1–50)');
 const date=now.toISOString().slice(0,10),floor=new Date(now.getTime()-30*864e5).toISOString().slice(0,10);
 const records=packet.records.map(r=>{
  if(!strict(r,FIELDS)||!SEGMENTS.has(r.segment)||!['manual_research','hiring_signal'].includes(r.signal_type)||packet.adapter_id==='nrs.discovery.v1'&&r.signal_type!=='manual_research')throw Error('Invalid record fields or signal type');
  if(typeof r.observed_on!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.observed_on)||r.observed_on<floor||r.observed_on>date||new Date(r.observed_on+'T00:00:00Z').toISOString().slice(0,10)!==r.observed_on)throw Error('Review a current dated source (last 30 days)');
  if(!Array.isArray(r.possible_scope)||!r.possible_scope.length||r.possible_scope.length>4||r.possible_scope.some(k=>!SCOPE.has(k)))throw Error('Unsupported task scope');
  return {company:str(r.company,2,120),segment:r.segment,signal_type:r.signal_type,source_url:publicSource(r.source_url),observed_on:r.observed_on,signal_summary:str(r.signal_summary,10,800),possible_scope:[...new Set(r.possible_scope)],
   estimated_fee_cents:amount(r.estimated_fee_cents,10000000),estimated_cost_cents:amount(r.estimated_cost_cents,10000000),acquisition_cost_cents:amount(r.acquisition_cost_cents,1000000),downside_cents:amount(r.downside_cents,1000000)};
 });
 return {schema:PACKET_SCHEMA,adapter_id:packet.adapter_id,records};
}
export function packetFromDiscovery(rows,{segment,possible_scope,estimates,now=new Date()}){
 if(!SEGMENTS.has(segment)||!Array.isArray(possible_scope))throw Error('Select candidate industry and scope');
 const records=[],seen=new Set();
 for(const r of rows.slice(0,200)){
  if(records.length>=50)break;
  if(!r||r.website_verified!==true||!Number.isInteger(r.website_status)||r.website_status<200||r.website_status>=300)continue;
  try{
   const company=str(r.name,2,120),source_url=publicSource(r.website),observed_on=new Date(r.updated_at||r.created_at).toISOString().slice(0,10),key=company.toLowerCase();
   if(seen.has(key))continue;
   const record={company,segment,signal_type:'manual_research',source_url,observed_on,signal_summary:'Existing NiteRun discovery recorded an accessible company website. Review its current operations and possible workload. No hiring or purchasing intent has been established.',possible_scope,...estimates};
   const normalized=normalizePacket({schema:PACKET_SCHEMA,adapter_id:'nrs.discovery.v1',records:[record]},now);records.push(normalized.records[0]);seen.add(key);
  }catch{/* Missing or stale evidence cannot become a research candidate. */}
 }
 if(!records.length)return null;
 return normalizePacket({schema:PACKET_SCHEMA,adapter_id:'nrs.discovery.v1',records},now);
}
export function createResearchAdapter({id,read}){
 if(!SOURCES.has(id)||typeof read!=='function')throw Error('Unsupported research adapter');
 return Object.freeze({id,version:1,capability:'research.read',async prepare(context){
  const raw=await read(context);if(raw==null)return null;
  if(raw.adapter_id!==id)throw Error('Adapter source mismatch');
  return normalizePacket(raw,context?.now||new Date());
 }});
}
export async function importReviewedPacket({db,workspaceId,batchKey,packet,review,now=new Date()}){
 if(!db||typeof db.rpc!=='function'||typeof workspaceId!=='string'||typeof batchKey!=='string')throw Error('Authenticated workspace transport required');
 const normalized=normalizePacket(packet,now);
 return db.rpc('nrs_bo_import_research',{p_workspace:workspaceId,p_batch:batchKey,p_packet:normalized,p_review:str(review,8,300)});
}
export function publicResearchPacket(signals,estimates,now=new Date()){
 return normalizePacket({schema:PACKET_SCHEMA,adapter_id:'public.research.v1',records:signals.map(s=>({...s,...estimates}))},now);
}
