import test from "node:test";
import assert from "node:assert/strict";
import {drawFeatures,fit,adjusted,selectOffset} from "./draw-source-diagnostics.mjs";
const D=86400000,M=60000,t=Date.UTC(2026,11,16),target={id:"target",competition:"fra.1",home:"h",away:"a",startMs:t+65*M};
const rows=Array.from({length:40},(_,i)=>({id:String(i),competition:"fra.1",home:i%2?"h":"a",away:i%2?"a":"h",startMs:t-(i+3)*D,knownAt:t-D,regulationConfirmed:true,hs:i%3,as:1}));
test("draw history uses prior known same-league outcomes, no future match",()=>{
 const x=drawFeatures(target,rows,t);assert.equal(x.length,5);
 assert.equal(drawFeatures(target,rows,t+1),null);
 assert.deepEqual(drawFeatures(target,[...rows,{...rows[0],id:"future",knownAt:t+1}],t),x);
 assert.equal(drawFeatures(target,rows.slice(0,29),t),null);
});
test("fit excludes late observations and normalized adjustment preserves win/lose ratio",()=>{
 const raw={win:.45,draw:.25,lose:.3},r={raw,lh:1.4,la:1.1,extra:[.25,.3,.2,.25,.3],asOf:t-4*D-65*M,startMs:t-4*D,y:"draw"};
 const g=Array.from({length:100},(_,i)=>({...r,y:i%3?"win":"draw"})),f=fit([...g,{...r,startMs:t+1}],t);
 assert.equal(f.n,100);const p=adjusted(r,f,.15);assert.ok(Math.abs(Object.values(p).reduce((a,b)=>a+b,0)-1)<1e-10);
 assert.ok(Math.abs(p.win/p.lose-raw.win/raw.lose)<1e-10);assert.equal(selectOffset(g.slice(0,99),f),0);
});
