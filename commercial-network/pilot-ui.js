'use strict';
const $=id=>document.getElementById(id);
let token='',state=null,workforce=null,busy=false;
const unique=()=>crypto.randomUUID();
const usd=c=>Number.isFinite(c)?(c/100).toLocaleString('en-US',{style:'currency',currency:'USD'}):'—';
const data=f=>Object.fromEntries(new FormData(f));
function message(t){$('status').textContent=t;}
async function api(path,payload){
  const session=token;
  const r=await fetch('/api/'+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  const result=await r.json();if(session!==token)throw Error('Session changed');if(!r.ok)throw Error(result.error||'Request failed');return result;
}
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=String(text);return el;}
function table(target,rows,columns){
  const root=$(target);root.replaceChildren();
  if(!rows?.length){root.append(node('p','No records yet.'));return;}
  const wrap=node('div');wrap.className='table-wrap';const t=node('table'),head=node('thead'),tr=node('tr');
  for(const [label] of columns)tr.append(node('th',label));head.append(tr);t.append(head);
  const body=node('tbody');for(const r of rows){const tr=node('tr');for(const [,read] of columns){const td=node('td');const value=read(r);td.append(value instanceof Node?value:node('span',value??'—'));tr.append(td);}body.append(tr);}t.append(body);wrap.append(t);root.append(wrap);
}
function options(id,rows){const select=$(id),old=select.value;select.replaceChildren();for(const r of rows){const o=node('option',r.name||r.title||r.id);o.value=r.id;select.append(o);}if(rows.some(r=>r.id===old))select.value=old;}
function action(label,fn){const b=node('button',label);b.type='button';b.addEventListener('click',()=>run(fn));return b;}
function render(){
  const op=state.operator,admin=!op;
  $('workspace').hidden=false;$('refresh').hidden=false;$('seed').hidden=!admin;
  for(const id of ['production-form','objective-form','opportunity-form','mission-form'])$(id).hidden=admin;
  const metrics=$('metrics');metrics.replaceChildren();
  for(const [label,value] of [['Workspace',op?.name||'Administrator'],['Execution',state.stopped||op?.paused?'Paused':'Fixture only'],['Reserved budget',usd(state.budget?.reservedCents)],['Real verified revenue','$0.00']]){
    const div=node('div');div.className='metric';div.append(node('span',label),node('strong',value));metrics.append(div);
  }
  table('partners',state.partners||[],[['Partner',r=>r.name],['Rights status',r=>r.status]]);
  table('catalog',state.offers||[],[['Offer',r=>r.name],['Model',r=>r.model],['Fixture price',r=>usd(r.priceCents)],['Status',r=>r.status]]);
  table('objectives',state.objectives||[],[['Objective',r=>r.title],['System',r=>r.system],['Target',r=>usd(r.targetCents)],['ID',r=>r.id]]);
  table('opportunities',state.opportunities||[],[['Buyer hypothesis',r=>r.buyerHypothesis],['Expected contribution',r=>usd(r.expectedContributionCents)],['Status',r=>r.status],['Action',r=>!admin&&r.status==='proposed'?action('Propose order',async()=>{await command('order.propose',{id:unique(),opportunityId:r.id});}):r.id]]);
  table('orders',state.orders||[],[['Order ID',r=>r.id],['Status',r=>r.status],['Fixture price',r=>usd(r.priceCents)],['Fixture contribution',r=>usd(r.actualContributionCents)],['Action',r=>!admin&&['proposed','authorized'].includes(r.status)?action('Cancel',async()=>{await command('order.cancel',{id:r.id,reason:'Operator cancelled fixture'});}):'—']]);
  table('deliverables',state.deliverables||[],[['Template',r=>r.template],['QA',r=>r.qa.passed?'Passed':'Review exceptions'],['Output',r=>node('pre',JSON.stringify(r.result,null,2))]]);
  options('objective-select',state.objectives||[]);options('offer-select',state.offers||[]);
  $('workforce-tick').hidden=!admin;options('mission-objective',state.objectives||[]);options('mission-capability',Object.keys(workforce?.capabilities||{}).map(id=>({id,name:id})));
  table('missions',workforce?.missions||[],[['Capability',r=>r.capability],['State',r=>r.state],['Runs',r=>r.completed+'/'+r.maxRuns],['Next',r=>new Date(r.nextAt).toLocaleString()],['Actions',r=>['active','paused'].includes(r.state)?action(r.state==='active'?'Pause':'Resume',async()=>{await api('workforce/control',{id:r.id,operatorId:r.operatorId,action:r.state==='active'?'pause':'resume'});await refresh();}):'—'],['Cancel',r=>['active','paused'].includes(r.state)?action('Cancel',async()=>{await api('workforce/control',{id:r.id,operatorId:r.operatorId,action:'cancel'});await refresh();}):'—']]);
  table('mission-receipts',workforce?.receipts||[],[['Mission',r=>r.missionId],['Outcome',r=>r.outcome],['Result',r=>node('pre',JSON.stringify(r.result,null,2))]]);
}
async function refresh(){const session=token;const [next,work]=await Promise.all([api('state'),api('workforce')]);if(session!==token)throw Error('Session changed');state=next;workforce=work;render();}
async function run(fn){if(busy)return;busy=true;try{await fn();message('Completed locally. No external commerce occurred.');}catch(e){message(e.message);}finally{busy=false;}}
async function command(type,payload,key=unique()){await api('commands',{key,type,data:payload});await refresh();}
$('connect').addEventListener('submit',e=>{e.preventDefault();run(async()=>{$('workspace').hidden=true;$('refresh').hidden=true;$('seed').hidden=true;token=data(e.currentTarget).token;e.currentTarget.reset();try{await refresh();}catch(err){token='';state=null;workforce=null;$('workspace').hidden=true;$('refresh').hidden=true;$('seed').hidden=true;throw err;}});});
$('disconnect').addEventListener('click',()=>{token='';state=null;$('workspace').hidden=true;$('seed').hidden=true;$('refresh').hidden=true;$('mission-form').reset();$('command-form').reset();$('objective-form').reset();$('opportunity-form').reset();template();$('intelligence-result').textContent='No calculation yet.';for(const id of ['deliverables','partners','catalog','objectives','opportunities','orders','metrics','missions','mission-receipts'])$(id).replaceChildren();message('Disconnected.');});
$('seed').addEventListener('click',()=>run(async()=>{await api('seed',{});await refresh();}));
$('refresh').addEventListener('click',()=>run(refresh));
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{for(const el of document.querySelectorAll('[data-tab]'))el.setAttribute('aria-selected',String(el===b));for(const el of document.querySelectorAll('[data-view]'))el.hidden=el.dataset.view!==b.dataset.tab;});
const pf=$('production-form');function template(){const mode=pf.elements.template.value;pf.elements.input.value=JSON.stringify(mode==='catalog-cleanup'?{source:'Synthetic test',rows:[{sku:' a1 ',name:'Sample product',priceCents:1000,currency:'USD'}]}:{source:'Synthetic test',rows:[{period:'Month 1',revenueCents:50000,costCents:30000}]},null,2);}
pf.elements.template.addEventListener('change',template);template();
pf.addEventListener('submit',e=>{e.preventDefault();run(async()=>{const d=data(pf);await api('production',{key:unique(),template:d.template,input:JSON.parse(d.input)});await refresh();});});
$('intelligence-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const d=Object.fromEntries(Object.entries(data(e.currentTarget)).map(([k,v])=>[k,Number(v)]));$('intelligence-result').textContent=JSON.stringify(await api('intelligence',d),null,2);});});
$('objective-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const d=data(e.currentTarget);await command('objective.create',{...d,id:unique(),targetCents:Number(d.targetCents)});});});
$('opportunity-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const d=data(e.currentTarget);for(const k of ['closeProbability','acquisitionCents','downsideCents'])d[k]=Number(d[k]);await command('opportunity.propose',{...d,id:unique()});});});
$('command-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const d=JSON.parse(data(e.currentTarget).command);await command(d.type,d.data,d.key||unique());});});

const mf=$('mission-form');
mf.elements.capability.addEventListener('change',()=>{const cap=mf.elements.capability.value;mf.elements.input.value=JSON.stringify(cap==='intelligence.scan'?{probabilityLow:.1,probabilityBase:.3,probabilityHigh:.6,acquisitionCents:1000,downsideCents:2000}:cap==='intelligence.discovery'?{probabilityLow:.1,probabilityBase:.3,probabilityHigh:.6,acquisitionCents:1000,downsideCents:2000,discountBps:1000,coordinationCents:1000}:cap==='production.catalog'?{source:'Synthetic fixture',rows:[{sku:'x',name:'Sample',priceCents:1000,currency:'USD'}]}:cap==='production.report'?{source:'Synthetic fixture',rows:[{period:'month1',revenueCents:5000,costCents:2000}]}:{},null,2);});
mf.addEventListener('submit',e=>{e.preventDefault();run(async()=>{const d=data(mf);await api('workforce/schedule',{id:unique(),objectiveId:d.objectiveId,capability:d.capability,intervalSeconds:Number(d.intervalSeconds),maxRuns:Number(d.maxRuns),durationSeconds:Number(d.durationSeconds),input:JSON.parse(d.input)});await refresh();});});
$('workforce-tick').addEventListener('click',()=>run(async()=>{await api('workforce/tick',{});await refresh();}));
