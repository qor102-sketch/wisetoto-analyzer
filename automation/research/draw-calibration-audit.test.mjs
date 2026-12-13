import test from "node:test";
import assert from "node:assert/strict";
import {calibrated,fit,score,IDENTITY} from "./draw-calibration-audit.mjs";
import {scoreProb} from "./goal-distribution-research.mjs";
const D=86400000,M=60000,t=Date.parse("2026-04-01T00:00:00Z");
const r={lh:1.5,la:1.1,asOf:t-6*D-65*M,startMs:t-6*D,verifiedAt:t-5*D,y:"draw"};
test("calibration remains normalized at bounded goal rates",()=>{
 for(const lh of [.15,1.5,5])for(const la of [.15,1.1,5]){
  const p=calibrated({lh,la},{rho:-.12,drawScale:1.3,t:.85});
  assert.ok(Object.values(p).every(x=>x>0&&x<1));assert.ok(Math.abs(Object.values(p).reduce((s,x)=>s+x,0)-1)<1e-9);
  assert.ok(Math.abs(calibrated({lh,la},IDENTITY).draw-scoreProb(lh,la).draw)<1e-9);
 }
});
test("future outcome and late prediction cannot enter live calibration",()=>{
 const a=fit([r,{...r,verifiedAt:t+1},{...r,asOf:r.startMs-64*M},{...r,startMs:t-D,asOf:t-D-65*M,verifiedAt:t-1}],t,{min:2});
 assert.equal(a.n,1);assert.equal(a.reason,"INSUFFICIENT_CALIBRATION");
});
test("draw recall and precision report actual outcomes separately",()=>{
 const g=[{y:"draw",p:{win:.3,draw:.4,lose:.3}},{y:"win",p:{win:.3,draw:.4,lose:.3}},{y:"draw",p:{win:.5,draw:.3,lose:.2}}];
 const m=score(g,"p");assert.equal(m.draws,2);assert.equal(m.drawCalls,2);assert.equal(m.drawHits,1);assert.equal(m.drawRecall,.5);assert.equal(m.drawPrecision,.5);
});
