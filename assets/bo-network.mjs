import {ADAPTERS,PACKET_SCHEMA,createResearchAdapter,packetFromDiscovery,publicResearchPacket,normalizePacket,importReviewedPacket} from './bo-interoperability.mjs';
import {RESEARCH_SIGNALS,SEGMENTS} from './bo-acquisition.mjs';
export async function networkPanel({workspace,db,h,rerender,guard}){
 const ws=workspace.id,filter='workspace_id=eq.'+encodeURIComponent(ws);
 const [prospects,snapshot,imports]=await Promise.all([
  db.select('nrs_bo_prospects',filter+'&select=id,company,segment,signal_type,stage&order=created_at.desc&limit=200'),
  db.rpc('nrs_bo_distribution_snapshot',{p_workspace:ws}),
  db.select('nrs_bo_import_receipts',filter+'&select=id,adapter_id,source_count,result,reviewed_at&order=reviewed_at.desc&limit=20')
 ]);
 const p=(t,c='muted')=>h('p',{class:c},t),field=(label,el)=>h('label',{class:'field'},h('span',{},label),el);
 const input=(a,v='')=>{const x=h('input',a);x.value=v;return x};
 const select=a=>h('select',{},...a.map(([v,t])=>h('option',{value:v},t)));
 const btn=(label,key,fn,refresh=true)=>h('button',{type:'button',class:'btn btn-outline-dark btn-sm',onclick:()=>guard('network:'+ws+':'+key,async()=>{await fn();if(refresh)await rerender()})},label);
 const action=(a,payload)=>db.rpc('nrs_bo_distribution_command',{p_workspace:ws,p_action:a,p_payload:payload});
 const segment=select(Object.entries(SEGMENTS)),review=input({maxlength:300,placeholder:'Source review evidence; do not include personal data'}),confirm=h('input',{type:'checkbox'});
 const area=h('textarea',{rows:10,maxlength:100000,placeholder:JSON.stringify({schema:PACKET_SCHEMA,adapter_id:'public.research.v1',records:[]},null,2),'aria-label':'Versioned public research packet'});
 const result=p('No packet prepared.');const estimate={estimated_fee_cents:150000,estimated_cost_cents:90000,acquisition_cost_cents:5000,downside_cents:10000};
 let batch=null,fingerprint=null;
 const prepare=packet=>{if(!packet){result.textContent='No current verified source records available. Nothing imported.';return}
  area.value=JSON.stringify(packet,null,2);review.value='';confirm.checked=false;batch=null;fingerprint=null;result.textContent=packet.records.length+' source candidates prepared. Review the source links, task scope and planning assumptions before importing.'};
 const loadDiscovery=btn('Prepare existing discovery records','load-discovery',async()=>{
  const adapter=createResearchAdapter({id:'nrs.discovery.v1',read:async()=>{
   const rows=await db.select('nrs_opportunities',filter+'&select=name,website,website_verified,website_status,created_at,updated_at&order=updated_at.desc&limit=200');
   return packetFromDiscovery(rows,{segment:segment.value,possible_scope:['workload_report'],estimates:estimate});
  }});
  prepare(await adapter.prepare({}));
 },false);
 const loadPublic=btn('Prepare existing researched hiring signals','load-signals',async()=>prepare(publicResearchPacket(RESEARCH_SIGNALS,estimate)),false);
 const validate=btn('Validate packet','validate',async()=>{const v=normalizePacket(JSON.parse(area.value));result.textContent=v.records.length+' structurally valid records. This is not source verification or consent to contact.'},false);
 const doImport=btn('Import reviewed batch','import',async()=>{
  if(!confirm.checked)throw Error('Confirm that every source, proposed scope and assumption was reviewed.');
  const packet=normalizePacket(JSON.parse(area.value));const f=JSON.stringify(packet);
  if(f!==fingerprint||!batch){batch=crypto.randomUUID();fingerprint=f}
  const receipt=await importReviewedPacket({db,workspaceId:ws,batchKey:batch,packet,review:review.value});
  result.textContent='Added '+receipt.added+' · duplicates skipped '+receipt.duplicates_skipped+' · external actions '+receipt.external_actions;
 });
 const candidates=prospects.filter(x=>x.segment==='outsourcing_partner'&&['qualified','proposal','contracted'].includes(x.stage));
 const partner=select(candidates.map(x=>[x.id,x.company])),channel=select([['referral','Referral'],['white_label','White-label distribution'],['implementation_partner','Implementation partner']]);
 const agreement=input({maxlength:240,placeholder:'Actual signed agreement reference'}),days=input({type:'number',min:1,max:90,step:1},'30'),ok=h('input',{type:'checkbox'});
 const grant=candidates.length?h('div',{class:'stack'},field('Qualified existing partner prospect',partner),field('Distribution channel',channel),field('Written agreement reference',agreement),field('Authority days (max 90)',days),h('label',{class:'consent'},ok,h('span',{},'I have actual written authority for this specific distribution relationship. No commissions, payouts or customer data sharing are authorized here.')),
  btn('Record partner authority','authorize',()=>action('authorize_partner',{prospect_id:partner.value,channel:channel.value,agreement_ref:agreement.value.trim(),days:Number(days.value),consent:ok.checked}))):p('Qualify a real outsourcing partner in the existing sales pipeline first.');
 const partners=Array.isArray(snapshot.partners)?snapshot.partners:[];
 const partnerRows=partners.map(b=>{
  const options=prospects.filter(x=>x.signal_type==='partner_referral'&&x.segment!=='outsourcing_partner'&&['researched','contact_ready','contacted','conversation','qualified'].includes(x.stage));
  const referred=select(options.map(x=>[x.id,x.company])),ref=input({maxlength:240,placeholder:'Documented referral consent reference'}),consent=h('input',{type:'checkbox'});
  return h('article',{class:'obj'},h('h3',{},b.company),p(b.channel.replaceAll('_',' ')+' · '+(b.current_authority?'current authority recorded':b.state+' / authority unavailable')),
    p(b.referrals+' referrals · '+b.contracted+' contracted records · '+b.funded_clients+' clients with current live funding'),
    p('Expires '+new Date(b.authorized_until).toLocaleString()),
    b.current_authority&&options.length?h('div',{class:'stack'},field('Actual partner-referral prospect',referred),field('Consent evidence',ref),h('label',{class:'consent'},consent,h('span',{},'This referral was actually made with consent and is correctly attributed.')),btn('Record referral attribution','referral'+b.id,()=>action('record_referral',{partner_id:b.id,prospect_id:referred.value,consent_ref:ref.value.trim(),consent:consent.checked}))):null,
    b.state!=='revoked'?h('div',{class:'row'},b.state==='active'?btn('Pause partner','pause'+b.id,()=>action('pause_partner',{partner_id:b.id})):null,btn('Revoke partner','revoke'+b.id,()=>action('revoke_partner',{partner_id:b.id}))):null);
 });
 return h('section',{class:'panel'},h('h2',{},'Shared capability and distribution network'),
  p('Provider-neutral research exchange, existing discovery, customer portal, funded execution and partner attribution. Registry metadata is not an execution grant.'),
  ...ADAPTERS.map(a=>h('article',{class:'obj'},h('h3',{},a.name),p(a.capability+' · '+a.status.replaceAll('_',' ')),p(a.implementation))),
  h('h3',{},'Reusable acquisition adapters'),p('Use the same versioned JSON contract for existing NiteRun research or outputs from authorized external research agents. No emails, personal contact details, passwords or external actions. Maximum 50 records per batch and 500 reviewed source records per workspace per day.'),
  field('Candidate segment for existing discovery records',segment),h('div',{class:'row'},loadDiscovery,loadPublic),field('Research exchange packet (JSON)',area),validate,result,field('Source review evidence',review),h('label',{class:'consent'},confirm,h('span',{},'I reviewed all sources, their dates, candidate task scope and financial assumptions. These are only research records.')),doImport,
  h('h3',{},'Recent batch receipts'),...(imports.length?imports.map(i=>h('article',{class:'obj'},p(i.adapter_id+' · '+i.result.added+' added · '+i.result.duplicates_skipped+' duplicates · '+new Date(i.reviewed_at).toLocaleString()))):[p('No reviewed imports yet.')]),
  h('h3',{},'Partner distribution'),p('Partner records require documented agreements. Record referrals against the same existing prospect and contract pipeline. Funding counts reflect processor evidence, not commissions or payouts. Record a consented referral in Client acquisition intelligence before attributing it.'),grant,...(partnerRows.length?partnerRows:[p('No authorized distribution partner records.')]));
}
