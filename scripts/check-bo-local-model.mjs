import {FIXTURES,MODEL,qualifyFixture} from '../business-operations/model-qualification.mjs';
const results=[];for(const f of FIXTURES){try{results.push(await qualifyFixture(f));}catch(e){results.push({id:f.id,passed:false,error:e.message,needs_review:true});}}
console.log(JSON.stringify({model:MODEL,qualification:'synthetic smoke test, not production authorization',passed:results.filter(r=>r.passed).length,total:results.length,results,external_actions:0,customer_data:false}));if(results.some(r=>!r.passed))process.exitCode=1;
