import {rankOpportunities,cohortEstimate} from './intelligence.mjs';
import {discoverBundles} from './discovery.mjs';
const assert=(v,m)=>{if(!v)throw Error(m)};
const ident=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v);
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const isProb=v=>Number.isFinite(v)&&v>=0&&v<=1;
export const WORKFORCE_CAPABILITIES=Object.freeze({
 'production.catalog':{department:'Production',version:1},
 'production.report':{department:'Production',version:1},
 'distribution.coverage':{department:'Distribution',version:1},
 'intelligence.scan':{department:'Intelligence',version:1},
 'intelligence.learning':{department:'Intelligence',version:1},
 'intelligence.discovery':{department:'Intelligence',version:1},
 'operator.progress':{department:'Operator',version:1},
 'exchange.audit':{department:'Exchange',version:1}
});
function validate(cap,input){
 assert(Object.hasOwn(WORKFORCE_CAPABILITIES,cap),'capability unavailable');
 assert(input&&typeof input==='object'&&!Array.isArray(input),'input object required');
 assert(JSON.stringify(input).length<=120000,'input too large');
 if(cap==='intelligence.discovery'){discoverBundles({offers:[]},input);}
 else if(cap==='intelligence.scan'){
  assert(Object.keys(input).length===5&&Object.keys(input).every(k=>['probabilityLow','probabilityBase','probabilityHigh','acquisitionCents','downsideCents'].includes(k)),'unsupported scenario field');
  const {probabilityLow:l,probabilityBase:b,probabilityHigh:h,acquisitionCents:a,downsideCents:d}=input;
  assert([l,b,h].every(isProb)&&l<=b&&b<=h&&int(a,0,100000000000)&&int(d,0,100000000000),'invalid scenario assumptions');
 }else if(cap.startsWith('production.')){
  assert(typeof input.source==='string'&&input.source.length>0&&input.source.length<=300&&Array.isArray(input.rows)&&input.rows.length>0&&input.rows.length<=500,'bounded production input required');
 }else assert(Object.keys(input).length===0,'this capability accepts no input');
}
export function runCapability(cap,input,state,objective,producer,previous=null){
 validate(cap,input);
 const tag='synthetic_fixture_analysis';
 if(cap==='production.catalog'||cap==='production.report'){
  const output=producer(cap==='production.catalog'?'catalog-cleanup':'business-report',input);
  return {classification:tag,output,requiresReview:!output.qa.passed};
 }
 if(cap==='distribution.coverage'){
  const owned=state.offers.filter(o=>o.model==='owned_production'),partner=state.offers.filter(o=>o.model!=='owned_production');
  return {classification:tag,ownedOffers:owned.length,partnerOffers:partner.length,missing:partner.length?[]:['No active partner distribution offer in this fixture'],proposal:'Review distribution rights and buyer demand before onboarding a real offer.'};
 }
 if(cap==='intelligence.scan'){
  const ranked=rankOpportunities(state.offers.map(o=>({...input,id:o.id,priceCents:o.priceCents,costCents:o.costCents}))).map(r=>({...r,offerName:state.offers.find(o=>o.id===r.id).name}));
  const prior=new Set((previous?.ranked||[]).map(r=>r.id));
  return {classification:tag,objectiveId:objective.id,ranked,newOfferIds:ranked.filter(r=>!prior.has(r.id)).map(r=>r.id),withdrawnOfferIds:[...prior].filter(id=>!ranked.some(r=>r.id===id)),proposal:'Validate buyer demand, rights and forecast assumptions; no buyer or deal has been discovered by this scan.'};
 }
 if(cap==='intelligence.discovery')return discoverBundles(state,input);
 if(cap==='intelligence.learning'){
  const orders=state.orders.filter(o=>o.status==='reconciled'),matched=orders.map(o=>({order:o,opportunity:state.opportunities.find(x=>x.id===o.opportunityId)})).filter(x=>x.opportunity);
  const positive=orders.filter(o=>o.actualContributionCents>0).length;
  const avg=matched.length?Math.round(matched.reduce((a,x)=>a+(x.order.actualContributionCents-(x.order.priceCents-x.order.costCents)),0)/matched.length):null;
  return {classification:tag,observedFixtureOrders:orders.length,positiveFixtureOrders:positive,realVerifiedRevenueCents:0,positiveContributionInterval:orders.length?cohortEstimate({successes:positive,trials:orders.length}):null,meanFulfilledMarginErrorCents:avg,proposal:orders.length<20?'Collect additional independently verified outcomes before estimating real-world performance.':'Review fixture-only discrepancies; never promote simulated outcomes to live policy.',promotion:'review_only'};
 }
 if(cap==='operator.progress'){
  const rows=state.orders.filter(o=>state.opportunities.some(q=>q.id===o.opportunityId&&q.objectiveId===objective.id));
  const actual=rows.filter(o=>o.status==='reconciled').reduce((a,o)=>a+o.actualContributionCents,0);
  return {classification:tag,objectiveId:objective.id,targetCents:objective.targetCents,syntheticContributionCents:actual,remainingFixtureCents:Math.max(0,objective.targetCents-actual),realVerifiedRevenueCents:0,proposal:rows.length?'Review existing orders and evidence.':'Review a catalog offer and develop a buyer hypothesis.'};
 }
 const active=state.orders.filter(o=>['authorized','in_progress','delivered'].includes(o.status));
 return {classification:tag,reservedCents:state.budget.reservedCents,calculatedReservedCents:active.reduce((a,o)=>a+o.costCents,0),spentCents:state.budget.spentCents,capCents:state.budget.capCents,overrun:state.budget.reservedCents+state.budget.spentCents>state.budget.capCents,realVerifiedRevenueCents:0,proposal:'Review any budget discrepancy before authorizing new work.'};
}

// Only synchronous local, deterministic capabilities are allowed. Each tick executes and
// records atomically, so process loss rolls back the work; no external side effect to replay.
export function createWorkforce({db,transaction,networkRead,producer,clock=Date.now}){
 db.exec(`CREATE TABLE IF NOT EXISTS pilot_missions(
  operator_id TEXT NOT NULL,id TEXT NOT NULL,actor TEXT NOT NULL,definition TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('active','paused','cancelled','completed','failed')),
  next_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,completed INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(operator_id,id));
 CREATE TABLE IF NOT EXISTS pilot_mission_receipts(
  operator_id TEXT NOT NULL,mission_id TEXT NOT NULL,sequence INTEGER NOT NULL,
  executed_at INTEGER NOT NULL,outcome TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(operator_id,mission_id,sequence));
 CREATE TRIGGER IF NOT EXISTS pilot_receipt_no_update BEFORE UPDATE ON pilot_mission_receipts BEGIN SELECT RAISE(ABORT,'append only'); END;
 CREATE TRIGGER IF NOT EXISTS pilot_receipt_no_delete BEFORE DELETE ON pilot_mission_receipts BEGIN SELECT RAISE(ABORT,'append only'); END;
 CREATE INDEX IF NOT EXISTS pilot_mission_due ON pilot_missions(state,next_at);
 `);
 const get=db.prepare('SELECT * FROM pilot_missions WHERE operator_id=? AND id=?');
 const add=db.prepare('INSERT INTO pilot_missions(operator_id,id,actor,definition,state,next_at,expires_at) VALUES(?,?,?,?,?,?,?)');
 const set=db.prepare('UPDATE pilot_missions SET state=?,next_at=?,completed=?,failures=? WHERE operator_id=? AND id=?');
 const count=db.prepare('SELECT count(*) AS n FROM pilot_missions WHERE operator_id=?');
 const all=db.prepare('SELECT * FROM pilot_missions ORDER BY next_at,id');
 const own=db.prepare('SELECT * FROM pilot_missions WHERE operator_id=? ORDER BY next_at,id');
 const due=db.prepare("SELECT * FROM pilot_missions WHERE state='active' AND next_at<=? ORDER BY next_at,id LIMIT 100");
 const last=db.prepare('SELECT sequence,result FROM pilot_mission_receipts WHERE operator_id=? AND mission_id=? ORDER BY sequence DESC LIMIT 1');
 const lastSuccess=db.prepare("SELECT result FROM pilot_mission_receipts WHERE operator_id=? AND mission_id=? AND outcome='succeeded' ORDER BY sequence DESC LIMIT 1");
 const receipt=db.prepare('INSERT INTO pilot_mission_receipts VALUES(?,?,?,?,?,?)');
 const receipts=db.prepare('SELECT mission_id,sequence,executed_at,outcome,result FROM pilot_mission_receipts WHERE operator_id=? ORDER BY executed_at DESC,sequence DESC LIMIT 100');
 const adminReceipts=db.prepare('SELECT operator_id,mission_id,sequence,executed_at,outcome,result FROM pilot_mission_receipts ORDER BY executed_at DESC,sequence DESC LIMIT 100');
 function operator(actor){assert(actor?.role==='operator'&&ident(actor.operatorId)&&ident(actor.id),'operator required');return networkRead(actor);}
 function schedule(actor,d){
  return transaction(()=>{
   const s=operator(actor);assert(!s.stopped&&!s.operator.paused,'execution paused');
   assert(d&&ident(d.id)&&ident(d.objectiveId),'mission and objective id required');
   assert(s.objectives.some(o=>o.id===d.objectiveId),'objective not found in workspace');
   assert(int(d.intervalSeconds,60,86400)&&int(d.maxRuns,1,25)&&int(d.durationSeconds,60,2592000),'invalid schedule limits');
   assert(d.durationSeconds>=d.intervalSeconds||d.maxRuns===1,'duration too short');
   validate(d.capability,d.input);
   const definition=JSON.stringify({objectiveId:d.objectiveId,capability:d.capability,input:d.input,intervalSeconds:d.intervalSeconds,maxRuns:d.maxRuns,durationSeconds:d.durationSeconds,version:WORKFORCE_CAPABILITIES[d.capability].version});
   const existing=get.get(actor.operatorId,d.id);
   if(existing){assert(existing.definition===definition&&existing.actor===JSON.stringify(actor),'mission idempotency conflict');return existing.id;}
   assert(count.get(actor.operatorId).n<30,'mission limit reached');
   const now=clock();add.run(actor.operatorId,d.id,JSON.stringify(actor),definition,'active',now,now+d.durationSeconds*1000);
   return d.id;
  });
 }
 function control(actor,id,action,operatorId=actor?.operatorId){
  return transaction(()=>{
   assert(ident(id)&&ident(operatorId)&&['pause','resume','cancel'].includes(action),'invalid control');
   if(actor?.role!=='admin'){operator(actor);assert(actor.operatorId===operatorId,'tenant denied');}
   else networkRead(actor);
   const row=get.get(operatorId,id);assert(row,'mission not found');
   const now=clock();
   if(action==='resume'){
    assert(row.state==='paused'&&now<row.expires_at,'mission cannot resume');
    const s=networkRead(JSON.parse(row.actor));assert(!s.stopped&&!s.operator.paused,'execution paused');
   }else assert(['active','paused'].includes(row.state),'mission is terminal');
   const state=action==='resume'?'active':action==='pause'?'paused':'cancelled';
   set.run(state,action==='resume'?now:row.next_at,row.completed,row.failures,operatorId,id);return state;
  });
 }
 function tick(limit=5){
  assert(int(limit,1,10),'invalid tick limit');
  return transaction(()=>{
   const now=clock(),out=[];
   for(const row of due.all(now)){
    if(out.length>=limit)break;
    const d=JSON.parse(row.definition);
    if(now>=row.expires_at||row.completed>=d.maxRuns){set.run('completed',row.next_at,row.completed,row.failures,row.operator_id,row.id);continue;}
    const actor=JSON.parse(row.actor),state=networkRead(actor);
    if(state.stopped||state.operator.paused)continue;
    const obj=state.objectives.find(o=>o.id===d.objectiveId);
    const prev=last.get(row.operator_id,row.id),previous=lastSuccess.get(row.operator_id,row.id);const seq=(prev?.sequence||0)+1;
    let outcome,result,nextState,completed=row.completed,failures=row.failures;
    try{
     assert(obj,'objective no longer available');
     assert(WORKFORCE_CAPABILITIES[d.capability]?.version===d.version,'capability version changed; review required');
     result=runCapability(d.capability,d.input,state,obj,producer,previous?JSON.parse(previous.result):null);
     assert(JSON.stringify(result).length<=240000,'result too large');
     outcome='succeeded';completed++;failures=0;nextState=completed>=d.maxRuns?'completed':'active';
    }catch(e){outcome='failed';result={classification:'synthetic_fixture_analysis',error:String(e.message||'capability failed').slice(0,300)};failures++;nextState=failures>=3?'failed':'active';}
    receipt.run(row.operator_id,row.id,seq,now,outcome,JSON.stringify(result));
    const delay=outcome==='failed'?Math.max(d.intervalSeconds,60*2**(failures-1)):d.intervalSeconds;
    set.run(nextState,now+delay*1000,completed,failures,row.operator_id,row.id);
    out.push({operatorId:row.operator_id,id:row.id,sequence:seq,outcome,state:nextState});
   }return out;
  });
 }
 function read(actor){
  const admin=actor?.role==='admin';if(admin)networkRead(actor);else operator(actor);
  const rows=admin?all.all():own.all(actor.operatorId),rs=admin?adminReceipts.all():receipts.all(actor.operatorId);
  return {classification:'local_fixture_workforce',capabilities:WORKFORCE_CAPABILITIES,missions:rows.map(r=>({id:r.id,operatorId:r.operator_id,...JSON.parse(r.definition),input:undefined,state:r.state,nextAt:r.next_at,expiresAt:r.expires_at,completed:r.completed,failures:r.failures})),receipts:rs.map(r=>({missionId:r.mission_id,operatorId:r.operator_id||actor.operatorId,sequence:r.sequence,executedAt:r.executed_at,outcome:r.outcome,result:JSON.parse(r.result)}))};
 }
 return {schedule,control,tick,read};
}

// Polling is a process-level mechanism; durable due dates and receipts are the recovery source.
export function startWorkforceLoop(workforce,{pollMs=5000,onError=()=>{}}={}){
 assert(int(pollMs,100,60000),'invalid worker poll interval');
 let stopped=false,lastErrorAt=0;
 const timer=setInterval(()=>{if(stopped)return;try{workforce.tick()}catch{const now=Date.now();if(now-lastErrorAt>=60000){lastErrorAt=now;try{onError('workforce_tick_failed')}catch{}}}},pollMs);
 return ()=>{stopped=true;clearInterval(timer);};
}
