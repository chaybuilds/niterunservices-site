// NITERUN wholesale commercial network: offline reference domain kernel v1.
// No live API, authentication, storage or payment authority. Integrate only behind trusted server boundaries.
export function createNetwork(history = []) {
  // Offline reference kernel. Actor identity is supplied by a trusted caller, not authenticated here.
  // No live integrations, money movement, or real-world verification are implemented.
  const copy = x => JSON.parse(JSON.stringify(x));
  const need = (condition, message) => { if (!condition) throw new Error(message); };
  const id = x => typeof x === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(x);
  const label = x => typeof x === "string" && x.trim().length > 0 && x.length <= 500;
  const cents = x => Number.isSafeInteger(x) && x >= 0 && x <= 100000000000;
  const probability = x => Number.isFinite(x) && x >= 0 && x <= 1;
  const kinds = ["production", "distribution", "intelligence", "operator", "exchange"];
  const state = {mode:"offline_fixture", stopped:false, operators:[], partners:[], offers:[], objectives:[], opportunities:[], orders:[], evidence:[], events:[]};
  const find = (list, key) => { const row = list.find(x => x.id === key); need(row, "not found"); return row; };
  const unique = (list, key) => { need(id(key) && !list.some(x => x.id === key), "invalid or duplicate id"); };
  const owned = (list, key, actor) => { const row = find(list,key); need(actor.role === "admin" || row.operatorId === actor.operatorId, "tenant denied"); return row; };
  const admin = actor => need(actor.role === "admin", "admin required");
  const operator = (s, actor) => { need(actor.role === "operator" && id(actor.operatorId), "operator required"); return find(s.operators,actor.operatorId); };
  const enabled = (s, op) => need(!s.stopped && !op.paused, "execution paused");
  const evidence = (s, key, type, subject, operatorId = null) => {
    const e = find(s.evidence,key);
    need(e.kind === type && e.subjectId === subject && e.operatorId === operatorId, "evidence mismatch");
    return e;
  };
  const reserve = (s, op) => s.orders.filter(o=>o.operatorId===op.id && ["authorized","in_progress","delivered"].includes(o.status)).reduce((a,o)=>a+o.costCents,0);
  const spent = (s, op) => s.orders.filter(o=>o.operatorId===op.id && o.status==="reconciled").reduce((a,o)=>a+o.actualCostCents,0);
  function apply(actor, command) {
    need(actor && id(actor.id) && ["admin","operator"].includes(actor.role), "invalid actor");
    need(actor.role === "admin" || id(actor.operatorId), "operator identity required");
    need(command && id(command.key) && typeof command.type === "string", "invalid command");
    const a=copy(actor), c=copy(command);
    const old=state.events.find(e=>e.actor.id===a.id && e.command.key===c.key);
    if(old){need(JSON.stringify(old.actor)===JSON.stringify(a)&&JSON.stringify(old.command)===JSON.stringify(c),"idempotency conflict");return copy(old);}
    const s=copy(state);
    const d=c.data||{};
    switch(c.type){
      case "operator.register":
        admin(a);unique(s.operators,d.id);need(label(d.name)&&cents(d.budgetCents),"invalid operator");
        s.operators.push({id:d.id,name:d.name,budgetCents:d.budgetCents,paused:false});break;
      case "control.stop":
        admin(a);need(typeof d.enabled==="boolean"&&label(d.reason),"reason required");s.stopped=d.enabled;break;
      case "operator.pause": {
        const op=find(s.operators,d.id);need(a.role==="admin"||a.operatorId===op.id,"tenant denied");
        need(typeof d.paused==="boolean"&&label(d.reason),"reason required");op.paused=d.paused;break;
      }
      case "partner.register":
        admin(a);unique(s.partners,d.id);need(label(d.name),"invalid partner");
        s.partners.push({id:d.id,name:d.name,status:"proposed",rightsEvidence:null});break;
      case "evidence.record": {
        // Only the offline administrator can introduce fixture evidence. Never promote to real verification.
        admin(a);unique(s.evidence,d.id);
        need(["rights","offer_qa","buyer_commitment","delivery","payment"].includes(d.kind)&&id(d.subjectId)&&label(d.source),"invalid evidence");
        need(d.operatorId===null||id(d.operatorId),"invalid evidence scope");
        need(d.classification==="synthetic_fixture","live evidence adapter unavailable");
        if(d.kind==="payment")need(cents(d.amountCents)&&cents(d.costCents),"invalid payment amounts");
        s.evidence.push({id:d.id,kind:d.kind,subjectId:d.subjectId,operatorId:d.operatorId,source:d.source,classification:d.classification,...(d.kind==="payment"?{amountCents:d.amountCents,costCents:d.costCents}:{})});break;
      }
      case "partner.approve": {
        admin(a);need(!s.stopped,"execution paused");const p=find(s.partners,d.id);need(p.status==="proposed","invalid state");
        evidence(s,d.evidenceId,"rights",p.id);p.status="fixture_approved";p.rightsEvidence=d.evidenceId;break;
      }
      case "partner.revoke": {
        admin(a);const p=find(s.partners,d.id);need(label(d.reason),"reason required");p.status="revoked";break;
      }
      case "offer.create":
        admin(a);unique(s.offers,d.id);need(label(d.name)&&label(d.scope)&&["owned_production","partner_referral","partner_resale"].includes(d.model),"invalid offer");
        need(cents(d.priceCents)&&d.priceCents>0&&cents(d.costCents)&&d.costCents<d.priceCents,"invalid unit economics");
        if(d.model!=="owned_production")find(s.partners,d.partnerId);
        s.offers.push({id:d.id,name:d.name,scope:d.scope,model:d.model,partnerId:d.model==="owned_production"?null:d.partnerId,priceCents:d.priceCents,costCents:d.costCents,status:"proposed",qaEvidence:null});break;
      case "offer.approve": {
        admin(a);need(!s.stopped,"execution paused");const o=find(s.offers,d.id);need(o.status==="proposed","invalid state");
        if(o.partnerId)need(find(s.partners,o.partnerId).status==="fixture_approved","partner rights missing");
        evidence(s,d.evidenceId,"offer_qa",o.id);o.status="fixture_approved";o.qaEvidence=d.evidenceId;break;
      }
      case "offer.withdraw":
        admin(a);need(label(d.reason),"reason required");find(s.offers,d.id).status="withdrawn";break;
      case "objective.create": {
        const op=operator(s,a);enabled(s,op);unique(s.objectives,d.id);need(label(d.title)&&kinds.includes(d.system)&&cents(d.targetCents)&&d.targetCents>0,"invalid objective");
        s.objectives.push({id:d.id,operatorId:op.id,title:d.title,system:d.system,targetCents:d.targetCents});break;
      }
      case "opportunity.propose": {
        const op=operator(s,a);enabled(s,op);unique(s.opportunities,d.id);
        owned(s.objectives,d.objectiveId,a);const o=find(s.offers,d.offerId);
        need(o.status==="fixture_approved"&&(!o.partnerId||find(s.partners,o.partnerId).status==="fixture_approved"),"offer unavailable");
        need(label(d.buyerHypothesis)&&probability(d.closeProbability)&&cents(d.acquisitionCents)&&cents(d.downsideCents),"invalid estimate");
        const contribution=o.priceCents-o.costCents;
        const expected=Math.round(d.closeProbability*contribution-d.acquisitionCents-(1-d.closeProbability)*d.downsideCents);
        s.opportunities.push({id:d.id,operatorId:op.id,objectiveId:d.objectiveId,offerId:o.id,buyerHypothesis:d.buyerHypothesis,closeProbability:d.closeProbability,acquisitionCents:d.acquisitionCents,downsideCents:d.downsideCents,expectedContributionCents:expected,classification:"hypothesis",status:"proposed"});break;
      }
      case "order.propose": {
        const op=operator(s,a);enabled(s,op);unique(s.orders,d.id);const q=owned(s.opportunities,d.opportunityId,a);
        need(q.status==="proposed"&&q.expectedContributionCents>0,"opportunity unavailable or negative expected value");
        const o=find(s.offers,q.offerId);need(o.status==="fixture_approved"&&(!o.partnerId||find(s.partners,o.partnerId).status==="fixture_approved"),"offer unavailable");
        s.orders.push({id:d.id,operatorId:op.id,opportunityId:q.id,offerId:o.id,priceCents:o.priceCents,costCents:o.costCents,status:"proposed",buyerEvidence:null,deliveryEvidence:null,paymentEvidence:null});q.status="reserved_for_order";break;
      }
      case "order.authorize": {
        const op=operator(s,a);enabled(s,op);const o=owned(s.orders,d.id,a);need(o.status==="proposed","invalid state");
        const offer=find(s.offers,o.offerId);need(offer.status==="fixture_approved"&&(!offer.partnerId||find(s.partners,offer.partnerId).status==="fixture_approved"),"offer unavailable");
        evidence(s,d.evidenceId,"buyer_commitment",o.id,op.id);
        need(reserve(s,op)+spent(s,op)+o.costCents<=op.budgetCents,"budget exceeded");
        o.status="authorized";o.buyerEvidence=d.evidenceId;break;
      }
      case "order.start": {
        admin(a);const o=find(s.orders,d.id);const op=find(s.operators,o.operatorId);enabled(s,op);
        const offer=find(s.offers,o.offerId);need(o.status==="authorized"&&offer.status==="fixture_approved"&&(!offer.partnerId||find(s.partners,offer.partnerId).status==="fixture_approved"),"invalid state or rights revoked");
        o.status="in_progress";break;
      }
      case "order.deliver": {
        admin(a);const o=find(s.orders,d.id);need(o.status==="in_progress","invalid state");
        evidence(s,d.evidenceId,"delivery",o.id,o.operatorId);o.status="delivered";o.deliveryEvidence=d.evidenceId;break;
      }
      case "order.reconcile": {
        admin(a);const o=find(s.orders,d.id);need(o.status==="delivered","delivery required");
        const e=evidence(s,d.evidenceId,"payment",o.id,o.operatorId);
        const op=find(s.operators,o.operatorId);
        o.actualRevenueCents=e.amountCents;o.actualCostCents=e.costCents;o.actualContributionCents=e.amountCents-e.costCents;o.paymentEvidence=e.id;
        o.budgetOverrun=reserve(s,op)-o.costCents+spent(s,op)+e.costCents>op.budgetCents;
        o.status="reconciled";if(o.budgetOverrun)op.paused=true;
        break;
      }
      case "order.cancel": {
        const o=owned(s.orders,d.id,a);need(["proposed","authorized"].includes(o.status)&&label(d.reason),"cannot cancel after work starts");o.status="cancelled";break;
      }
      default:throw new Error("unsupported command");
    }
    const event={sequence:s.events.length+1,actor:a,command:c,classification:"synthetic_fixture"};
    s.events.push(event);Object.assign(state,s);return copy(event);
  }
  function read(actor){
    need(actor&&id(actor.id)&&["admin","operator"].includes(actor.role),"invalid actor");
    if(actor.role==="admin")return copy(state);
    const op=operator(state,actor);
    return copy({mode:state.mode,stopped:state.stopped,operator:op,offers:state.offers.filter(o=>o.status==="fixture_approved"&&(!o.partnerId||find(state.partners,o.partnerId).status==="fixture_approved")),objectives:state.objectives.filter(x=>x.operatorId===op.id),opportunities:state.opportunities.filter(x=>x.operatorId===op.id).sort((a,b)=>b.expectedContributionCents-a.expectedContributionCents),orders:state.orders.filter(x=>x.operatorId===op.id),budget:{capCents:op.budgetCents,reservedCents:reserve(state,op),spentCents:spent(state,op)},metrics:{realVerifiedRevenueCents:0,syntheticReconciledRevenueCents:state.orders.filter(o=>o.operatorId===op.id&&o.status==="reconciled").reduce((a,o)=>a+o.actualRevenueCents,0),syntheticReconciledContributionCents:state.orders.filter(o=>o.operatorId===op.id&&o.status==="reconciled").reduce((a,o)=>a+o.actualContributionCents,0)}});
  }
  need(Array.isArray(history),"invalid history");
  for(const event of history){const replayed=apply(event.actor,event.command);need(JSON.stringify(replayed)===JSON.stringify(event),"history mismatch");}
  return {apply,read};
}
