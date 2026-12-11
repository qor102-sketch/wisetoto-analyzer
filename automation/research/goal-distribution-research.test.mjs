import test from "node:test";
import assert from "node:assert/strict";
import {scoreProb,predict,replay,DATES,ARMS} from "./goal-distribution-research.mjs";
const D=86400000,M=60000,t=Date.parse("2026-05-15T00:00:00Z");
const rows=Array.from({length:42},(_,i)=>({id:String(i+1),competition:"eng.1",home:i%2?"2":"1",away:i%2?"1":"2",hs:i%3,as:(i+1)%3,startMs:t-(100-i)*D,knownAt:t-1,regulationConfirmed:true}));
const f={id:"target",competition:"eng.1",home:"1",away:"2",startMs:t};
test("score grid normalization and low-score correction increases draw at fixed negative rho",()=>{
 for(const h of [.15,1.4,5])for(const a of [.15,1.1,5]){
  const p=scoreProb(h,a),q=scoreProb(h,a,-.08);
  assert.ok(Object.values(q).every(x=>x>0&&x<1));
  assert.ok(Math.abs(Object.values(q).reduce((s,x)=>s+x,0)-1)<1e-10);
  assert.ok(q.draw>p.draw);
 }
});
test("strict cutoff and no future result or late-known data in real mode",()=>{
 const at=t-65*M;
 assert.equal(predict(f,rows,at),null);
 const prior=rows.map(r=>({...r,knownAt:r.startMs+2*D}));
 const a=predict(f,prior,at);
 assert.ok(a);
 const extra=[{...prior[0],id:"late",knownAt:t+1,hs:30},{...prior[0],id:"future",startMs:t+D,hs:30},{...prior[0],id:"unconfirmed",regulationConfirmed:false,hs:30},{...prior[0],id:"too_recent",startMs:t-D,hs:30}];
 assert.deepEqual(predict(f,[...prior,...extra],at),a);
 assert.equal(predict(f,prior,at+1),null);
});
test("target result does not affect prediction; all candidate probabilities normalize",()=>{
 const at=t-65*M,p=predict(f,rows,at,{simulated:true});
 assert.ok(p);
 assert.deepEqual(predict({...f,hs:30,as:0},[...rows,{...f,hs:30,as:0,knownAt:t+3*D,regulationConfirmed:true}],at,{simulated:true}),p);
 for(const k of ARMS)assert.ok(Math.abs(Object.values(p[k]).reduce((s,x)=>s+x,0)-1)<1e-8);
});
test("replay has disjoint validation and test, no market or auto promotion claim",()=>{
 const r=replay(rows);
 assert.ok(r.testRows.every(x=>x.startMs>=DATES.test&&x.startMs<DATES.end));
 assert.ok(!r.testRows.some(x=>r.validationIds.includes(x.id)));
 assert.equal(r.marketComparisonAvailable,false);assert.equal(r.autoPromote,false);
 assert.throws(()=>replay([...rows,rows[0]]),/DUPLICATE_ARCHIVE_ID/);
});
