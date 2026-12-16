import test from "node:test";import assert from "node:assert/strict";
import {choosePrior,actualReplay} from "./strict-proof-market-calibration.mjs";
const t=Date.UTC(2026,11,16),market={win:.5,draw:.25,lose:.25},poisson={win:.4,draw:.3,lose:.3};
test("calibration never sees unverified or simultaneous outcomes, small sample uses market",()=>{
 const r={asOf:t-10000,verifiedAt:t-1,market,poisson,y:"draw",id:"a",league:"fra.1"};
 const rows=Array.from({length:40},(_,i)=>({...r,id:String(i)}));
 assert.equal(choosePrior([...rows,{...r,verifiedAt:t},{...r,asOf:t+1}],t).n,40);
 assert.deepEqual(choosePrior(rows.slice(0,39),t),{w:0,s:1,n:39,reason:"INSUFFICIENT_PRIOR"});
 const z=actualReplay(rows);assert.equal(z.fitCount,0);assert.deepEqual(z.overall.selected,z.overall.market);
});
