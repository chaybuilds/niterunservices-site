// Existing authenticated NiteRun Services capability bridge.
// The current NRS client supplies session auth and DB RLS. No passwords, refresh
// tokens, service-role keys, new permissions, or automatic external dispatch.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const need=(v,m)=>{if(!v)throw Error(m)};
const arr=v=>{need(Array.isArray(v),'invalid capability response');return v;};
export async function readAuthenticatedWorkforce(nrs,workspaceId){
 need(uuid(workspaceId),'invalid workspace');
 const session=await nrs.auth.session();need(session&&uuid(session.user?.id),'authenticated NRS session required');
 const uid=session.user.id;
 const members=arr(await nrs.db.select('nrs_memberships','workspace_id=eq.'+workspaceId+'&user_id=eq.'+uid+'&select=workspace_id,user_id,role'));
 const member=members.find(m=>m.workspace_id===workspaceId&&m.user_id===uid&&['owner','admin','member'].includes(m.role));
 need(member,'workspace membership required');
 const q='workspace_id=eq.'+workspaceId;
 const [workspaces,controls,objectives,instances,runs,opportunities,approvals]=await Promise.all([
  nrs.db.select('nrs_workspaces','id=eq.'+workspaceId+'&select=id,paused'),
  nrs.db.select('nrs_controls','id=eq.1&select=global_execution_enabled'),
  nrs.db.select('nrs_objectives',q+'&select=id,workspace_id,instance_id,title,status,target_value,metric&limit=100'),
  nrs.db.select('nrs_service_instances',q+'&select=id,workspace_id,service_id,status,automation_mode'),
  nrs.db.select('nrs_workflow_runs',q+'&select=id,workspace_id,objective_id,workflow_key,state,attempts,created_at,finished_at,summary&order=created_at.desc&limit=100'),
  nrs.db.select('nrs_opportunities',q+'&select=id,workspace_id,objective_id,status,website_verified,score,evidence_id&order=score.desc&limit=300'),
  nrs.db.select('nrs_approvals',q+'&select=id,workspace_id,objective_id,status,action_kind&limit=150')
 ]);
 const current=await nrs.auth.session();
 need(current?.user?.id===uid,'session changed');
 const ws=arr(workspaces).find(w=>w.id===workspaceId);
 need(ws&&typeof ws.paused==='boolean','workspace unavailable');
 const global=arr(controls)[0];need(typeof global?.global_execution_enabled==='boolean','execution controls unavailable');
 const scoped=rows=>arr(rows).filter(r=>r.workspace_id===workspaceId);
 return {workspaceId,role:member.role,paused:ws.paused||!global.global_execution_enabled,objectives:scoped(objectives),instances:scoped(instances),runs:scoped(runs),opportunities:scoped(opportunities),approvals:scoped(approvals)};
}
export function assessAuthenticatedWorkforce(snapshot){
 const allowed=['owner','admin'].includes(snapshot.role)&&!snapshot.paused;
 const proposals=[],observations=[];
 for(const obj of snapshot.objectives.filter(o=>o.status==='active')){
  const inst=snapshot.instances.find(i=>i.id===obj.instance_id&&i.status==='active');
  const runs=snapshot.runs.filter(r=>r.objective_id===obj.id),ops=snapshot.opportunities.filter(o=>o.objective_id===obj.id);
  const pending=snapshot.approvals.filter(a=>a.objective_id===obj.id&&a.status==='pending').length;
  const documented=ops.filter(o=>o.website_verified&&uuid(o.evidence_id)).length;
  const verifiedRuns=runs.filter(r=>r.state==='succeeded').length;
  const open=runs.some(r=>['queued','running'].includes(r.state));
  observations.push({objectiveId:obj.id,title:obj.title,sampledBusinesses:ops.length,documentedWebsiteChecks:documented,completedResearchRuns:verifiedRuns,pendingApprovals:pending,classification:'authenticated_record_observation'});
  if(pending)proposals.push({objectiveId:obj.id,title:obj.title,kind:'review_approvals',reason:pending+' drafts await review; nothing has been sent.',action:'#approvals',classification:'review_only'});
  if(!open&&inst?.service_id==='customer-acquisition'&&(!runs.length||runs[0].state==='failed'||documented===0)){
   proposals.push({objectiveId:obj.id,title:obj.title,kind:'research_next',reason:!runs.length?'No research run yet.':runs[0].state==='failed'?'Most recent run failed; inspect the receipt before retry.':'No evidence-linked successful website checks in the sampled records.',action:'#objectives',available:allowed,classification:'requires_user_authorization',capability:'acquisition.discover_v1'});
  }
  if(documented&&pending===0)proposals.push({objectiveId:obj.id,title:obj.title,kind:'validate_buyer_intent',reason:'Public website evidence does not prove purchase intent. Qualify demand before outreach or forecasting.',action:'#opportunities',classification:'review_only'});
 }
 return {classification:'authenticated_research_metadata_not_revenue',capabilities:[{id:'acquisition.discover_v1',state:'existing_session_authorized',autonomous:false},{id:'workforce.persistent_dispatch',state:'requires_server_delegation',autonomous:false}],observations,proposals,samplingLimits:{objectives:100,runs:100,opportunities:300,approvals:150},realVerifiedRevenueCents:null};
}
