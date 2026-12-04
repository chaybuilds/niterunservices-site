import {DatabaseSync} from 'node:sqlite';
import {createNetwork} from './kernel.mjs';
import {produceDeliverable} from './production.mjs';
import {createWorkforce} from './workforce.mjs';

// Local synthetic pilot only. Callers must authenticate actors before reaching this module.
// A SQLite write transaction serializes the complete replay / authorization / reservation / append.
export function openPilotStore(filename, {networkFactory=createNetwork, producer=produceDeliverable,clock=Date.now}={}){
  const db=new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  db.exec(`CREATE TABLE IF NOT EXISTS pilot_events(sequence INTEGER PRIMARY KEY,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pilot_deliverables(operator_id TEXT NOT NULL,request_key TEXT NOT NULL,request TEXT NOT NULL,result TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(operator_id,request_key));
    CREATE TRIGGER IF NOT EXISTS pilot_no_event_update BEFORE UPDATE ON pilot_events BEGIN SELECT RAISE(ABORT,'append only'); END;
    CREATE TRIGGER IF NOT EXISTS pilot_no_event_delete BEFORE DELETE ON pilot_events BEGIN SELECT RAISE(ABORT,'append only'); END;`);
  const load=db.prepare('SELECT payload FROM pilot_events ORDER BY sequence');
  const insert=db.prepare('INSERT INTO pilot_events(sequence,payload) VALUES(?,?)');
  const jobGet=db.prepare('SELECT request,result FROM pilot_deliverables WHERE operator_id=? AND request_key=?');
  const jobPut=db.prepare('INSERT INTO pilot_deliverables VALUES(?,?,?,?,?)');
  const jobCount=db.prepare('SELECT count(*) AS n FROM pilot_deliverables WHERE operator_id=?');
  const jobs=db.prepare('SELECT request_key,result,created_at FROM pilot_deliverables WHERE operator_id=? ORDER BY created_at DESC,request_key LIMIT 30');
  const history=()=>load.all().map(r=>JSON.parse(r.payload));
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  function dispatchMany(actor,commands){
    if(!Array.isArray(commands)||commands.length<1||commands.length>100)throw Error('invalid command batch');
    return transaction(()=>{
      const prior=history();if(prior.length>5000)throw Error('pilot event limit reached');
      const n=networkFactory(prior);let seq=prior.length;
      return commands.map(command=>{
        const e=n.apply(actor,command);
        if(e.sequence===seq+1){if(seq>=5000)throw Error('pilot event limit reached');insert.run(e.sequence,JSON.stringify(e));seq++;}
        else if(!Number.isSafeInteger(e.sequence)||e.sequence<1||e.sequence>seq)throw Error('event sequence mismatch');
        return e;
      });
    });
  }
  function read(actor){
    const state=networkFactory(history()).read(actor);
    if(actor.role==='operator')state.deliverables=jobs.all(actor.operatorId).map(x=>({key:x.request_key,createdAt:x.created_at,...JSON.parse(x.result)}));
    return state;
  }
  function runProduction(actor,request){
    if(actor.role!=='operator'||!request||typeof request.key!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(request.key))throw Error('operator and request key required');
    const canonical=JSON.stringify({template:request.template,input:request.input});
    if(canonical.length>120000)throw Error('input too large');
    return transaction(()=>{
      const state=networkFactory(history()).read(actor);
      const old=jobGet.get(actor.operatorId,request.key);
      if(old){if(old.request!==canonical)throw Error('idempotency conflict');return JSON.parse(old.result);}
      if(state.stopped||state.operator.paused)throw Error('execution paused');
      if(jobCount.get(actor.operatorId).n>=30)throw Error('pilot production limit reached');
      const result=producer(request.template,request.input);
      jobPut.run(actor.operatorId,request.key,canonical,JSON.stringify(result),new Date().toISOString());
      return result;
    });
  }
  const workforce=createWorkforce({db,transaction,networkRead:actor=>networkFactory(history()).read(actor),producer,clock});
  return {dispatchMany,dispatch:(actor,command)=>dispatchMany(actor,[command])[0],read,runProduction,workforce,close:()=>db.close()};
}
