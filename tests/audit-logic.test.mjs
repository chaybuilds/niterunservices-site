import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,recommend,pitch,metaContent,titleOf} from '../supabase/functions/nrs-audit-worker/audit-logic.ts';
import {safeWebsiteUrl as guardA} from '../supabase/functions/nrs-audit-worker/url-guard.ts';
import {safeWebsiteUrl as guardB} from '../supabase/functions/nrs-research-worker/logic.ts';
const base={requested_url:'https://ex.com/',final_url:'https://ex.com/',status:200,ms:600,bytes:20000,http_redirects_to_https:true,robots_status:200,sitemap_status:200};
const good=`<html><head><title>Ex Dental | Wilmington NC Dentist</title><meta name="viewport" content="width=device-width"><meta name="description" content="Family dentistry in Wilmington with same-week appointments and evening hours for busy families."><meta property="og:title" content="Ex"></head><body><h1>Ex Dental</h1><a href="tel:9105550100">(910) 555-0100</a><a href="/contact">Contact</a><img src="a.png" alt="office"><footer>© ${new Date().getFullYear()}</footer></body></html>`;
const bad=`<html><head></head><body><p>Welcome</p><img src="a.png"><img src="b.png"><footer>© 2017</footer></body></html>`;
test('a healthy site scores high with passes recorded',()=>{
 const r=analyze({...base,html:good});
 assert.ok(r.score>=95,'score '+r.score);
 assert.ok(r.findings.some(f=>f.id==='https'&&f.severity==='pass'));
 assert.ok(r.findings.some(f=>f.id==='mobile'&&f.severity==='pass'));
});
test('a weak site gets specific, ordered, evidence-based findings',()=>{
 const r=analyze({...base,final_url:'http://ex.com/',ms:5200,html:bad,robots_status:404,sitemap_status:404},new Date('2026-12-05'));
 const ids=r.findings.map(f=>f.id);
 for(const id of ['https','speed','mobile','title','description','h1','phone','contact','alt','stale','robots','sitemap'])assert.ok(ids.includes(id),id);
 assert.equal(r.findings[0].severity,'critical');
 assert.ok(r.score<30,'score '+r.score);
 for(const f of r.findings.filter(f=>f.severity!=='pass')){assert.ok(f.impact.length>10&&f.fix.length>5,f.id)}
});
test('unreachable sites score zero and say so',()=>{
 const r=analyze({...base,status:null,final_url:null,html:'',error:'timeout'});
 assert.equal(r.score,0);assert.equal(r.findings[0].id,'site_unreachable');assert.match(r.findings[0].detail,/timeout/);
});
test('recommendations map findings to catalog items, max 3',()=>{
 const r=analyze({...base,final_url:'http://ex.com/',ms:5200,html:bad});
 const rec=recommend(r.findings);
 assert.ok(rec.length>=1&&rec.length<=3);
 assert.equal(rec[0].item,'business-website');
 assert.deepEqual(recommend(analyze({...base,html:good}).findings),[]);
});
test('pitch cites real findings and the operator brand, never NITERUN',()=>{
 const r=analyze({...base,final_url:'http://ex.com/',html:bad});
 const p=pitch('Ex Dental','Coastal Digital',r.findings,r.score);
 assert.match(p.body,new RegExp('scored '+r.score+'/100'));
 assert.match(p.body,/Coastal Digital/);
 assert.doesNotMatch(p.body+p.subject,/niterun/i);
 assert.match(p.body,/No secure connection/);
});
test('html helpers parse attributes in any order and quote style',()=>{
 assert.equal(metaContent(`<meta content='x y' name=description>`,'description'),'x y');
 assert.equal(metaContent(`<meta property="og:title" content="T">`,'og:title'),'T');
 assert.equal(titleOf('<title>\n A  B </title>'),'A B');
});
test('both copies of the SSRF guard behave identically',()=>{
 for(const u of ['example.com','http://localhost','http://10.0.0.1','http://[::1]','http://ex.com:8080','https://ex.com/a','http://x.local','ftp://x.com',null])
  assert.equal(String(guardA(u)),String(guardB(u)),String(u));
});
import {qaReport} from '../supabase/functions/nrs-audit-worker/audit-logic.ts';
test('QA passes a complete report and blocks an incomplete one',()=>{
 const r=analyze({...base,final_url:'http://ex.com/',ms:5200,html:bad});
 const rep={client_name:'Ex Dental',url:'https://ex.com/',score:r.score,findings:r.findings,recommendations:recommend(r.findings),method:'Automated checks of the public homepage, robots.txt and sitemap.xml.'};
 const ok=qaReport(rep);assert.equal(ok.passed,true,JSON.stringify(ok.checks.filter(c=>!c.ok)));
 const bad1=qaReport({...rep,client_name:'',findings:[]});assert.equal(bad1.passed,false);
 assert.ok(bad1.checks.find(c=>c.id==='client_named'&&!c.ok));
 const down=analyze({...base,status:null,final_url:null,html:'',error:'timeout'});
 assert.equal(qaReport({...rep,score:down.score,findings:down.findings,recommendations:[]}).passed,true);
 assert.equal(qaReport({...rep,score:97,findings:down.findings}).passed,false);
});
