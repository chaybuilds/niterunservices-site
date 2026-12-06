// Approved server runtime only. No paid call without deployment and funded ledger gates.
import {createUniversalGateway} from '../business-operations/universal-frontier.mjs';
const [action,job,period]=process.argv.slice(2);
try{const w=createUniversalGateway(),r=action==='tick'?await w.tick():action==='run'?await w.run(job,period):null;if(!r)throw Error('Usage: tick | run JOB PERIOD');console.log(JSON.stringify(r));}catch{console.error('Universal frontier failed closed. Review private receipts; never retry an uncertain billable attempt.');process.exitCode=1}
