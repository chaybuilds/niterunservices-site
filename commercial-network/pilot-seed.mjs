// Explicitly synthetic pilot; these are not actual suppliers, contracts, customers or revenue.
export const pilotActors=Object.freeze({admin:{id:'pilot-admin',role:'admin'},operator:{id:'pilot-user-a',role:'operator',operatorId:'pilot-a'},operatorB:{id:'pilot-user-b',role:'operator',operatorId:'pilot-b'}});
export function seedPilot(store,actor){
  if(actor.role!=='admin')throw Error('admin required');
  const cmd=(key,type,data)=>({key,type,data});
  const evidence=(key,kind,subjectId)=>cmd(key,'evidence.record',{id:key,kind,subjectId,operatorId:null,source:'Synthetic fixture only',classification:'synthetic_fixture'});
  return store.dispatchMany(actor,[
    cmd('seed-op-a','operator.register',{id:'pilot-a',name:'Pilot operator A',budgetCents:50000}),
    cmd('seed-op-b','operator.register',{id:'pilot-b',name:'Pilot operator B',budgetCents:50000}),
    cmd('seed-partner','partner.register',{id:'fixture-partner',name:'Illustrative distribution partner'}),
    evidence('seed-rights','rights','fixture-partner'),
    cmd('seed-partner-approval','partner.approve',{id:'fixture-partner',evidenceId:'seed-rights'}),
    cmd('seed-catalog','offer.create',{id:'catalog-cleanup',name:'Catalog cleanup package (fixture)',scope:'Normalize up to 500 supplied product rows',model:'owned_production',priceCents:20000,costCents:6000}),
    evidence('seed-catalog-qa','offer_qa','catalog-cleanup'),
    cmd('seed-catalog-approve','offer.approve',{id:'catalog-cleanup',evidenceId:'seed-catalog-qa'}),
    cmd('seed-report','offer.create',{id:'business-report',name:'Business reporting package (fixture)',scope:'Calculate contribution from up to 500 supplied periods',model:'owned_production',priceCents:15000,costCents:5000}),
    evidence('seed-report-qa','offer_qa','business-report'),
    cmd('seed-report-approve','offer.approve',{id:'business-report',evidenceId:'seed-report-qa'}),
    cmd('seed-referral','offer.create',{id:'fixture-referral',name:'Illustrative software referral',scope:'Simulated partner referral; no actual agreement',model:'partner_referral',partnerId:'fixture-partner',priceCents:10000,costCents:2000}),
    evidence('seed-referral-qa','offer_qa','fixture-referral'),
    cmd('seed-referral-approve','offer.approve',{id:'fixture-referral',evidenceId:'seed-referral-qa'})
  ]);
}
