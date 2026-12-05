import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateBooking,planPrice,sniff,decodeBase64,checklistKeys,applyValidate,TOKEN} from '../supabase/functions/nrs-ops/ops-logic.ts';
const today=new Date('2026-12-05T12:00:00Z');
const good={name:'Pat Example',email:'Pat@Example.com',phone:'(910) 555-0100',address:'1 Example St',city:'Wilmington',zip:'28401',size:'m',
 service:'11111111-1111-4111-8111-111111111111',cadence:'biweekly',date:'2026-12-10',window:'morning',notes:''};
test('booking validation accepts a good booking and normalizes email',()=>{
 const r=validateBooking(good,today);assert.equal(r.ok,true);assert.equal(r.value.email,'pat@example.com');
});
test('booking validation rejects bad input with a human message',()=>{
 for(const [k,v,m] of [['email','x','email'],['zip','2840','ZIP'],['size','huge','size'],['cadence','daily','often'],['date','2026-12-05','tomorrow'],['date','2027-06-01','90 days'],['phone','12','phone']]){
  const r=validateBooking({...good,[k]:v},today);assert.equal(r.ok,false,k);assert.match(r.error,new RegExp(m,'i'))}
});
test('plan price matches the database formula (discount, whole dollars)',()=>{
 const p={s:12900,m:15900,l:18900,xl:22900},d={weekly:15,biweekly:10,monthly:5};
 assert.equal(planPrice(p,'m','once',d),15900);assert.equal(planPrice(p,'m','biweekly',d),14300);assert.equal(planPrice(p,'s','weekly',d),11000);assert.equal(planPrice(p,'xl','monthly',d),21800);
});
test('uploads are typed by content, not by name, and size-capped',()=>{
 assert.equal(sniff(new Uint8Array([0xff,0xd8,0xff,0xe0])),'image/jpeg');
 assert.equal(sniff(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0])),'image/png');
 assert.equal(sniff(new TextEncoder().encode('%PDF-1.7 x')),'application/pdf');
 assert.equal(sniff(new TextEncoder().encode('<html>')),null);
 assert.equal(decodeBase64(Buffer.from('hello').toString('base64'),10).length,5);
 assert.equal(decodeBase64(Buffer.alloc(100).toString('base64'),50),null);
 assert.equal(decodeBase64('not base64!!',100),null);
});
test('checklist keys match what the QA function expects',()=>{
 assert.deepEqual(checklistKeys([{area:'Kitchen',items:['Sink scrubbed','Floor mopped']}]),['Kitchen / Sink scrubbed','Kitchen / Floor mopped']);
});
test('applications need contact details and consent',()=>{
 const a={name:'Sam Cleaner',email:'sam@example.com',phone:'9105550101',zip:'28403',agree:true};
 assert.equal(applyValidate(a),null);assert.match(applyValidate({...a,agree:false}),/Confirm/);assert.match(applyValidate({...a,phone:'1'}),/phone/);
 assert.ok(TOKEN.test('ab'.repeat(24)));
});
test('shared Stripe helpers are identical in both functions',()=>{
 assert.equal(readFileSync('supabase/functions/nrs-ops/stripe-logic.ts','utf8'),readFileSync('supabase/functions/nrs-commerce/stripe-logic.ts','utf8'));
});
