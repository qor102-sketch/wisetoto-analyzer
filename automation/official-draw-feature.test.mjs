import test from "node:test";
import assert from "node:assert/strict";
import {drawContext,freezeFeatureDraw,verifyFeatureDraw,featureBenchmark} from "./official-draw-feature.mjs";
const D=86400000,cutoff=Date.parse("2026-12-27T00:00Z"),raw={"승":.42,"무":.28,"패":.30},market={"승":.38,"무":.32,"패":.30},ctx=drawContext({expectedHome:1.35,expectedAway:1.25},"테스트 리그");
const row=(i,line=0)=>{
 const startMs=cutoff-(70-i)*D,draw=i%3===0,score=draw?[1,1]:i%2?[1,0]:[0,2],actual=score[0]+line>score[1]?"승":score[0]+line===score[1]?"무":"패";
 return {recordId:"id"+i,marketKey:"seq:"+i,line,startMs,capturedAt:startMs-10000,verifiedAt:startMs+7200000,pDraw:raw["무"],raw,actual,context:drawContext({expectedHome:1.1+(i%5)*.18,expectedAway:1.05+(i%4)*.16},i%2?"테스트 리그":"다른 리그"),score,quote:{observedAt:startMs-20000,probabilities:market}};
};
const hist=Array.from({length:48},(_,i)=>row(i));
const freeze=(h=hist,line=0,c=ctx)=>freezeFeatureDraw(raw,market,c,line,cutoff,h,"current");
test("continuous, Dixon-Coles and validation ensemble are fitted only from prior verified fixtures and normalize",()=>{
 const c=freeze();assert.equal(c.featureFit.reason,"FIT_PRIOR_ONLY");assert.equal(c.dixonFit.reason,"FIT_PRIOR_ONLY");assert.equal(c.ensembleFit.reason,"FIT_PRIOR_VALIDATION");
 assert.equal(c.featureFit.n,48);assert.equal(c.ensembleFit.n,32);
 for(const p of [c.feature,c.dixon,c.ensemble]){assert.ok(Object.values(p).every(x=>x>=0&&x<=1));assert.ok(Math.abs(Object.values(p).reduce((a,b)=>a+b,0)-1)<1e-10);}
 assert.equal(verifyFeatureDraw(c,raw,market,ctx,0,cutoff),true);
 assert.deepEqual(c,freeze());
});
test("future results, target fixture, another market bucket and invalid prior context cannot change fitted probabilities",()=>{
 const c=freeze(),bad=[{...row(90),recordId:"future",verifiedAt:cutoff},{...row(91),recordId:"current",startMs:cutoff-D,capturedAt:cutoff-D-100,verifiedAt:cutoff-1},{...row(40,1),recordId:"other-line"},{...row(41),recordId:"bad-context",context:null}];
 assert.deepEqual(freeze([...hist,...bad]),c);
 const onlyOther=freeze(hist,1);assert.equal(onlyOther.featureFit.n,0);assert.deepEqual(onlyOther.feature,raw);assert.deepEqual(onlyOther.dixon,raw);assert.equal(onlyOther.ensemble,null);
});
test("small sample or unavailable context does not invent a score or force a draw; frozen locks reject tampering",()=>{
 const c=freeze(hist.slice(0,5));assert.equal(c.featureFit.reason,"INSUFFICIENT_PRIOR_FIXTURES");assert.deepEqual(c.feature,raw);assert.equal(c.ensemble,null);assert.equal(freeze(hist,0,null),null);
 assert.ok(verifyFeatureDraw(c,raw,market,ctx,0,cutoff));
 const altered=structuredClone(c);altered.featureFit.maxVerifiedAt=cutoff;assert.equal(verifyFeatureDraw(altered,raw,market,ctx,0,cutoff),false);
 const x=structuredClone(freeze());x.feature["무"]+=.1;assert.equal(verifyFeatureDraw(x,raw,market,ctx,0,cutoff),false);
 const duplicate=freeze([...hist,{...hist[0]}]);assert.equal(duplicate.featureFit.n,47);
});
test("prospective fixture with an absent new lock is diagnostic only, no retrospective candidate added",()=>{
 const at=cutoff-D,first={recordId:"a",marketKey:"seq:1",line:0,startMs:at+D/2,observedAt:at,poisson:raw,market},g={...first,featureContext:ctx,actual:"무",officialPick:"승"};
 const c=featureBenchmark([first],[g],hist).cohorts["1X2"];assert.equal(c.legacyLocks,1);assert.equal(c.prospective.fixtures,0);assert.equal(c.historicalDiagnostic.fixtures,1);assert.equal(c.prospective.manualReviewReady,false);
 const second={...first,marketKey:"seq:2",featureDraw:freeze()};
 const d=featureBenchmark([first,second],[{...g,...second},g],hist).cohorts["1X2"];assert.equal(d.representativeLocks,1);assert.equal(d.prospective.fixtures,0);
});
