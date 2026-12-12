import test from "node:test";
import assert from "node:assert/strict";
import {fitClassifier,classify} from "./rolling-draw.mjs";
import {transfer,loadTier2} from "./tier-transfer.mjs";
import {loadCompetitionArchive} from "./competition-cc0.mjs";
const D=86400000,M=60000,t=Date.UTC(2026,7,20),p={win:.45,draw:.25,lose:.3};
const r={id:"r",lh:1.4,la:1.1,raw:p,y:"draw",startMs:t-5*D,asOf:t-5*D-65*M,verifiedAt:t-4*D};
test("classifier training rejects future verification, cutoff and late prediction",()=>{
 const f=fitClassifier([r,{...r,verifiedAt:t+1},{...r,asOf:r.startMs-64*M},{...r,startMs:t-D,asOf:t-D-65*M,verifiedAt:t-1}],t,{min:1});
 assert.equal(f.n,1);const a=classify(r,f);assert.ok(Math.abs(a.win+a.draw+a.lose-1)<1e-10);assert.ok(Math.abs(a.win/a.lose-p.win/p.lose)<1e-10);
 assert.equal(fitClassifier([r],t,{min:2}),null);
});
test("tier transfer uses only sparse prior team histories, keeps valid probability and cutoff",()=>{
 const g=Array.from({length:36},(_,i)=>({id:"t"+i,competition:"eng.1",home:"a",away:"b",hs:2,as:1,startMs:t-(50+i)*D,knownAt:t-D,regulationConfirmed:true}));
 const l=Array.from({length:36},(_,i)=>({id:"l"+i,competition:"eng.2",home:"c",away:"d",hs:2,as:1,startMs:t-(50+i)*D,knownAt:t-D,regulationConfirmed:true}));
 const f={competition:"eng.1",home:"a",away:"c",startMs:t+65*M};
 const q=transfer(f,g,l,t);assert.ok(q);assert.equal(q.home.used,false);assert.equal(q.away.used,true);assert.ok(Math.abs(Object.values(q.tier).reduce((a,b)=>a+b,0)-1)<1e-10);
 assert.equal(transfer(f,g,l,t+1),null);assert.equal(transfer(f,g,l.map(x=>({...x,knownAt:t+1})),t),null);
});
test("archived tier2 source bytes, regular-season exclusions and IDs",()=>{
 const a=loadCompetitionArchive(),b=loadTier2(a.rows);assert.equal(b.stats.length,5);assert.ok(b.rows.length>1000);assert.equal(new Set(b.rows.map(r=>r.id)).size,b.rows.length);assert.ok(b.stats.some(s=>s.excluded>0));
});
