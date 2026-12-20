import test from "node:test";
import assert from "node:assert/strict";
import {fitDrawPrior,applyDrawPrior,freezeAdaptiveDraw,verifyAdaptiveDraw} from "./official-draw-adaptive.mjs";
const D=86400000,t=Date.parse("2026-12-20T09:00:00+09:00");
const p={"승":.36,"무":.28,"패":.36},market={"승":.36,"무":.28,"패":.36};
const row=(i,line=0,actual=i<9?"무":"승")=>({recordId:"r"+i,marketKey:"seq:"+i,line,startMs:t-(i+2)*D,capturedAt:t-(i+2)*D-3600000,verifiedAt:t-(i+2)*D+10800000,pDraw:.25,actual});
test("draw calibration uses only earlier verified original rows, isolates line magnitude and counts each fixture once",()=>{
 const history=Array.from({length:18},(_,i)=>row(i));
 const excluded=[{...row(20),verifiedAt:t},{...row(21),capturedAt:row(21).startMs},{...row(22),verifiedAt:t+D},{...row(23),line:1},{...row(24),startMs:t-200*D,capturedAt:t-201*D,verifiedAt:t-199*D}];
 const duplicate={...history[1],marketKey:"seq:999"};
 const f=fitDrawPrior([...history,...excluded,duplicate],0,t,"r0");
 assert.equal(f.n,17);assert.equal(f.draws,8);assert.equal(f.reason,"FIT_PRIOR_ONLY");assert.ok(f.offset>0&&f.offset<=.7);assert.ok(f.maxVerifiedAt<t);
 assert.equal(fitDrawPrior(history,-1,t).n,0);
 const h=[...history.map((r,i)=>({...r,line:i%2===0?1:-1})),...history.map(r=>({...r,line:2,recordId:"h2"+r.recordId}))];
 assert.equal(fitDrawPrior(h,-1,t).n,18);assert.equal(fitDrawPrior(h,2,t).n,18);
 assert.equal(fitDrawPrior([...history,history[1]],0,t).n,17); // duplicate key quarantine
});
test("less than twelve genuine fixtures or one class cannot force a draw; negative residual lowers draw odds",()=>{
 const small=fitDrawPrior([row(0)],0,t);assert.equal(small.offset,0);assert.equal(small.reason,"INSUFFICIENT_PRIOR_FIXTURES");
 assert.equal(fitDrawPrior(Array.from({length:18},(_,i)=>row(i,0,"무")),0,t).offset,0);
 const g=Array.from({length:30},(_,i)=>({...row(i,0,i<4?"무":"패"),pDraw:.4}));
 const f=fitDrawPrior(g,0,t);assert.ok(f.offset<0);
 const a=applyDrawPrior(p,f);assert.ok(a["무"]<p["무"]);assert.ok(Math.abs(Object.values(a).reduce((s,x)=>s+x,0)-1)<1e-9);
 assert.ok(Math.abs(a["승"]/a["패"]-p["승"]/p["패"])<1e-9);
});
test("fixed market anchored candidate and explicit close-draw policy are frozen and reproducible, not forced",()=>{
 const history=Array.from({length:40},(_,i)=>row(i,0,i<25?"무":"승"));
 const a=freezeAdaptiveDraw(p,market,0,t,history,"current");
 assert.ok(verifyAdaptiveDraw(a,p,market,0,t));assert.ok(a.corrected["무"]>p["무"]);assert.ok(a.probabilities["무"]>p["무"]);assert.equal(a.closeDrawPick,"무");
 assert.equal(verifyAdaptiveDraw({...a,probabilities:{...a.probabilities,"무":.99}},p,market,0,t),false);
 assert.equal(verifyAdaptiveDraw(a,p,market,1,t),false);
 assert.equal(verifyAdaptiveDraw(a,p,market,0,t+1),false);
 assert.equal(verifyAdaptiveDraw({...a,fit:{...a.fit,maxVerifiedAt:t}},p,market,0,t),false);
 const heavy={"승":.76,"무":.13,"패":.11};
 const b=freezeAdaptiveDraw(heavy,heavy,0,t,history,"current");assert.equal(b.closeDrawPick,"승");
 const cold=freezeAdaptiveDraw(p,market,0,t,[],"unknown");assert.equal(cold.closeDrawPick,cold.pick);assert.ok(verifyAdaptiveDraw(cold,p,market,0,t));
});
