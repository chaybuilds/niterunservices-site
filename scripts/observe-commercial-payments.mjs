import {createProcessorReader} from '../business-operations/processor-observer.mjs';
try{console.log(JSON.stringify(await createProcessorReader().tick(5)))}catch{console.error('Read-only processor observation failed closed; check private configuration. No charge was attempted.');process.exitCode=1}
