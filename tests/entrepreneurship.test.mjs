import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMoney,planOffer,offerDraftText,acquisitionBoard,searchAcquisition,draftKey,normalizeDraft} from '../assets/entrepreneurship.js';
const catalog=[{id:'audit',name:'Website audit',billing:'one_time',wholesale_cents:4900,retail_cents:12900,open:true},{id:'maintenance',name:'Maintenance',billing:'monthly',wholesale_cents:4900,retail_cents:14900,open:false}];
const ws='workspace-a',row=v=>({workspace_id:ws,...v});
const base=()=>({ws:{id:ws},opps:[],aps:[],orders:[],fin:[]});
test('parse exact cents and reject invalid or unbounded currency inputs',()=>{
 for(const [x,y] of [['1.01',101],['0',0],['129.9',12990],['1000000',100000000]])assert.equal(parseMoney(x),y);
 for(const x of ['', '-1','1.234','1e3','Infinity','1000001','NaN'])assert.throws(()=>parseMoney(x));
});
test('offer economics separate recurring periods and explicitly model processing and expenses',()=>{
 const p=planOffer(catalog,['audit','maintenance'],{one_time:12900,monthly:14900},{otherOneTime:1000,otherMonthly:500});
 assert.equal(p.oneTime.wholesale,4900);assert.equal(p.oneTime.processing,404);assert.equal(p.oneTime.contribution,6596);
 assert.equal(p.monthly.processing,462);assert.equal(p.monthly.contribution,9038);
 assert.deepEqual(p.unavailable,['maintenance']);assert.equal(p.canPlaceBundleOrder,false);
 assert.equal(p.status,'planning_only');assert.equal(p.positiveContribution,true);
 const draft=offerDraftText({brand:'Fixture',title:'Package',plan:p});assert.match(draft,/NOT A QUOTE OR ORDER/);assert.match(draft,/not open for fulfillment/);assert.match(draft,/Monthly proposed customer price/);
});
test('offer plans reject invalid, duplicated or mixed empty-period data; no purchase permission even if open',()=>{
 for(const selection of [[],['audit','audit'],['missing']])assert.throws(()=>planOffer(catalog,selection,{one_time:12900,monthly:0}));
 assert.throws(()=>planOffer(catalog,['audit'],{one_time:12900,monthly:100}));
 const p=planOffer(catalog,['audit'],{one_time:0,monthly:0});assert.equal(p.allItemsOpen,true);assert.equal(p.canPlaceBundleOrder,false);assert.equal(p.oneTime.marginBps,null);assert.equal(p.positiveContribution,false);
});
test('approval is not sent outreach, delivery is not payment, and only same-workspace linked evidence counts',()=>{
 const s=base();s.opps=[row({id:'a',name:'A',status:'new',score:75,website_verified:true,evidence_id:'ev'}),row({id:'b',name:'B',status:'qualified',score:95}),{workspace_id:'other',id:'c',name:'Foreign'}];
 s.aps=[row({opportunity_id:'a',status:'approved'}),{workspace_id:'other',opportunity_id:'b',status:'approved'}];
 let b=acquisitionBoard(s);assert.equal(b.prospects,2);assert.equal(b.rows.find(x=>x.id==='a').stage,'outreach_approved');assert.equal(b.distinctVerifiedPaymentProspects,0);
 s.orders=[row({id:'order-a',opportunity_id:'a',status:'delivered',deliverable_id:'d'}),row({id:'unlinked',status:'delivered',deliverable_id:'d2'})];
 s.fin=[{workspace_id:'other',order_id:'order-a',kind:'revenue',verification:'verified',amount_cents:9000},row({order_id:'unlinked',kind:'revenue',verification:'verified',amount_cents:5000})];
 b=acquisitionBoard(s);assert.equal(b.rows.find(x=>x.id==='a').stage,'delivered');assert.equal(b.verifiedNetCents,0);assert.equal(b.unlinkedOrders,1);
 s.fin.push(row({order_id:'order-a',kind:'revenue',verification:'reported',amount_cents:12900}));
 b=acquisitionBoard(s);assert.equal(b.rows.find(x=>x.id==='a').stage,'payment_reported');assert.equal(b.reportedNetCents,12900);assert.equal(b.distinctVerifiedPaymentProspects,0);
});
test('verified payment net of refunds and disputed reported refunds',()=>{
 const s=base();s.opps=[row({id:'a',name:'Test',status:'qualified'})];s.orders=[row({id:'o',opportunity_id:'a',status:'delivered',deliverable_id:'d'})];
 s.fin=[row({order_id:'o',kind:'revenue',verification:'verified',amount_cents:10000}),row({order_id:'o',kind:'refund',verification:'verified',amount_cents:3000})];
 let b=acquisitionBoard(s);assert.equal(b.verifiedNetCents,7000);assert.equal(b.distinctVerifiedPaymentProspects,1);
 s.fin.push(row({order_id:'o',kind:'refund',verification:'reported',amount_cents:100}));b=acquisitionBoard(s);assert.equal(b.distinctVerifiedPaymentProspects,0);assert.equal(b.rows[0].stage,'payment_reported');
 s.opps[0].status='rejected';assert.equal(acquisitionBoard(s).rows[0].stage,'rejected');
});
test('prioritized filters and private draft normalization are bounded',()=>{
 const s=base();s.opps=[row({id:'a',name:'First',status:'qualified',score:80}),row({id:'b',name:'Second',status:'new',score:90})];s.aps=[row({opportunity_id:'b',status:'pending'})];
 const b=acquisitionBoard(s);assert.equal(b.rows[0].id,'b');assert.equal(searchAcquisition(b,'FIRST','qualified')[0].id,'a');assert.deepEqual(searchAcquisition(b,'','unknown'),[]);
 assert.notEqual(draftKey('a','w'),draftKey('b','w'));assert.notEqual(draftKey('a','w'),draftKey('a','w2'));assert.throws(()=>draftKey('','w'));
 const d=normalizeDraft({title:'Test',selection:['audit','audit','fake'],oneTime:'12.30',monthly:'-1'},catalog);
 assert.deepEqual(d.selection,['audit']);assert.equal(d.oneTime,'12.30');assert.equal(d.monthly,'0');
});
