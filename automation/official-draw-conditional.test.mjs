import test from "node:test";
import assert from "node:assert/strict";
import {freezeConditionalDraw,verifyConditionalDraw} from "./official-draw-conditional.mjs";
import {freezeAdaptiveDraw} from "./official-draw-adaptive.mjs";
const D=86400000,t=Date.parse("2026-12-22T00:00:00Z");
const p={"승":.36,"무":.28,"패":.36},m={"승":.38,"무":.27,"패":.35};
const row=(i,line,pDraw,actual)=>({recordId:"r"+i,marketKey:"seq:"+i,line,startMs:t-(i+2)*D,capturedAt:t-(i+2)*D-3600000,verifiedAt:t-(i+2)*D+3600000,pDraw,actual});
test("conditional strata are predeclared, chronological, independent for 1X2 and integer handicap",()=>{
 const mid=Array.from({length:20},(_,i)=>row(i,0,.25,i<15?"무":"승"));
 const low=Array.from({length:20},(_,i)=>row(i+20,0,.15,i<3?"무":"패"));
 const h=mid.map((r,i)=>({...r,recordId:"h"+i,line:i%2?1:-1,actual:i<3?"무":"승"}));
 const history=[...mid,...low,...h];
 const a=freezeConditionalDraw(p,m,0,t,history,"current"),b=freezeConditionalDraw(p,m,-1,t,history,"current");
 assert.equal(a.stratum,"MID");assert.equal(a.forecast.fit.n,20);assert.equal(b.forecast.fit.n,20);
 assert.ok(a.forecast.fit.offset>0);assert.ok(b.forecast.fit.offset<0);
 assert.notDeepEqual(a.forecast.probabilities,freezeAdaptiveDraw(p,m,0,t,history,"current").probabilities);
 assert.ok(verifyConditionalDraw(a,p,m,0,t));assert.ok(verifyConditionalDraw(b,p,m,-1,t));
 assert.equal(verifyConditionalDraw(a,p,m,-1,t),false);
 const late=[{...row(90,0,.25,"무"),verifiedAt:t},{...row(91,0,.25,"무"),verifiedAt:t+D},{...row(92,0,.25,"무"),capturedAt:row(92,0,.25,"무").startMs},{...row(93,0,.25,"무"),recordId:"current"}];
 assert.deepEqual(freezeConditionalDraw(p,m,0,t,[...history,...late],"current"),a);
 assert.equal(verifyConditionalDraw({...a,forecast:{...a.forecast,probabilities:p}},p,m,0,t),false);
});
test("deduplicate before strata and hold cold start at zero correction",()=>{
 const rows=Array.from({length:12},(_,i)=>row(i,1,.25,i<6?"무":"승"));
 const duplicate={...rows[0],pDraw:.15}; // same key conflict outside stratum
 const a=freezeConditionalDraw(p,m,1,t,[...rows,duplicate],"other");
 assert.equal(a.forecast.fit.n,11);assert.equal(a.forecast.fit.offset,0);
 assert.equal(a.forecast.fit.reason,"INSUFFICIENT_PRIOR_FIXTURES");
 assert.ok(Math.abs(Object.values(a.forecast.probabilities).reduce((s,x)=>s+x,0)-1)<1e-9);
});
