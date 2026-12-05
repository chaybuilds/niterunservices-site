// Server-only: run from an approved worker with secrets in its environment. Never publish output containing customer inputs.
import {createRuntime} from '../business-operations/frontier-runtime.mjs';
const [action,id,period]=process.argv.slice(2),r=createRuntime();
try{const out=action==='tick'?await r.tick(3):action==='refresh'?await r.refreshFunding(id):action==='sandbox-checkout'?await r.createSandboxCheckout(id):action==='run'?await r.runFrontierJob(id,period):null;if(!out)throw Error('Usage: tick | refresh PERIOD | sandbox-checkout PERIOD | run JOB PERIOD');console.log(JSON.stringify(out));}catch{console.error('Managed Operations worker failed closed. Check private receipts and deployment configuration; do not retry potentially billed work.');process.exitCode=1}
