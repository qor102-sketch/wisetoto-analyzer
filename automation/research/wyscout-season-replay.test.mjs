import test from "node:test";
import assert from "node:assert/strict";
import {priorFeatures,fit,apply} from "./wyscout-season-replay.mjs";
const D=86400000,M=60000,t=Date.UTC(2018,0,1);
const players=Array.from({length:22},(_,i)=>({id:String(i+1),side:i<11?"home":"away",starter:true,shots:1,goals:0,assists:0,pass:10,accurate:8,interceptions:1,duelsWon:2,minutesProxy:90}));
const rows=Array.from({length:5},(_,i)=>({id:String(i),competition:"fra.1",home:"h",away:"a",startMs:t-(i+3)*D,knownAt:t-(i+1)*D,players}));
const target={id:"x",competition:"fra.1",home:"h",away:"a",startMs:t+65*M};
test("player features require five earlier same-league matches and no future observations",()=>{
 assert.ok(priorFeatures(target,rows,t));
 assert.equal(priorFeatures(target,rows,t+1),null);
 assert.equal(priorFeatures(target,rows.slice(1),t),null);
 assert.equal(priorFeatures(target,rows.map((r,i)=>i?r:{...r,knownAt:t+1}),t),null);
});
test("prior-only fit ignores future rows and remains normalized",()=>{
 const base={win:.45,draw:.3,lose:.25},r={base,team:[0,1],y:"draw",startMs:t-4*D,asOf:t-4*D-65*M};
 const a=Array.from({length:100},()=>r),m=fit([...a,{...r,startMs:t+1}],"team",t);
 assert.equal(m.n,100);const p=apply(r,"team",m);assert.ok(Math.abs(Object.values(p).reduce((s,x)=>s+x,0)-1)<1e-10);
 assert.equal(fit(a.slice(0,99),"team",t),null);
});
