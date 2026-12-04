import test from 'node:test';
import assert from 'node:assert/strict';
import {overpassQuery,extractCandidates,safeWebsiteUrl,extractTitle,score,draftOutreach,INDUSTRIES} from '../supabase/functions/nrs-research-worker/logic.ts';

test('overpass query is bounded and parameterized per industry',()=>{
 const q=overpassQuery('dentists',34.2257,-77.9447,10);
 assert.match(q,/^\[out:json\]\[timeout:25\];/);
 assert.match(q,/around:10000,34\.22570,-77\.94470/);
 assert.match(q,/"amenity"="dentist"/); assert.match(q,/"healthcare"="dentist"/);
 assert.match(overpassQuery('gyms',1,1,500),/around:40000,/,'radius clamps to 40km');
 assert.throws(()=>overpassQuery('crypto',1,1,5),/unsupported/);
 assert.throws(()=>overpassQuery('gyms',NaN,1,5),/coordinates/);
 assert.equal(Object.keys(INDUSTRIES).length,15);
});
test('candidates are deduplicated, capped, website-first and never invent fields',()=>{
 const els=[
  {type:'node',id:1,tags:{name:'Zed Dental',phone:'910-555-0100'}},
  {type:'node',id:2,tags:{name:'Alpha Dental',website:'alphadental.com','addr:street':'Market St','addr:housenumber':'12',opening_hours:'Mo-Fr 08:00-17:00'}},
  {type:'way',id:3,tags:{name:'alpha dental'}},            // duplicate name
  {type:'node',id:1,tags:{name:'Zed Dental'}},              // duplicate ref
  {type:'node',id:4,tags:{}},                               // no name
  {type:'bogus',id:5,tags:{name:'Bad'}},
 ];
 const c=extractCandidates({elements:els});
 assert.deepEqual(c.map(x=>x.source_ref),['node/2','node/1']);
 assert.equal(c[0].website,'alphadental.com'); assert.equal(c[0].address,'12 Market St'); assert.equal(c[0].has_hours,true);
 assert.equal(c[1].website,null); assert.equal(c[1].phone,'910-555-0100');
 assert.equal(c[0].osm_url,'https://www.openstreetmap.org/node/2');
 const many={elements:Array.from({length:80},(_,i)=>({type:'node',id:i+1,tags:{name:'Biz '+i}}))};
 assert.equal(extractCandidates(many).length,25);
 assert.deepEqual(extractCandidates(null),[]);
});
test('website URLs are SSRF-guarded',()=>{
 assert.equal(safeWebsiteUrl('example.com').toString(),'https://example.com/');
 assert.equal(safeWebsiteUrl('http://example.com/a#x').toString(),'http://example.com/a');
 for(const bad of ['http://localhost','http://127.0.0.1','http://10.0.0.1/','http://[::1]/','ftp://example.com','http://user:pw@example.com',
   'http://example.com:8080','http://intranet','http://metadata.google.internal','http://printer.local','javascript:alert(1)',null,''])
  assert.equal(safeWebsiteUrl(bad),null,'should reject '+bad);
});
test('title extraction and scoring are evidence-based',()=>{
 assert.equal(extractTitle('<html><title> Alpha &amp; Co\n Dental </title>'),'Alpha & Co Dental');
 assert.equal(extractTitle('<p>none</p>'),'');
 const c={source_ref:'node/2',name:'A',website:'a.com',phone:'1',address:'x',has_hours:true,osm_url:'',tags:{}};
 assert.equal(score(c,{status:200,ok:true,title:'',final_url:''}).score,100);
 const down=score(c,{status:500,ok:false,title:'',final_url:''});
 assert.equal(down.score,65); assert.ok(down.reasons.some(r=>r.includes('did not verify')));
 assert.equal(score({...c,website:null,phone:null,address:null,has_hours:false},undefined).score,20);
});
test('outreach drafts use the customer offer and never claim to be sent',()=>{
 const d=draftOutreach('Alpha Dental','dentists','Wilmington','We fill last-minute cancellations.');
 assert.equal(d.subject,'Quick question for Alpha Dental');
 assert.match(d.body,/dental practices in Wilmington/);
 assert.match(d.body,/We fill last-minute cancellations\./);
 assert.match(d.body,/\[Your name\]/);
});
