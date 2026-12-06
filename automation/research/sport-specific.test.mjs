import test from "node:test";
import assert from "node:assert/strict";
import {scoringModel,lockSpecific,specificReport,activateSpecific} from "./sport-specific.mjs";
const D=86400000,M=60000,now=Date.parse("2026-12-06T00:00:00Z");
const f={id:"x",sport:"축구",league:"L",home:"H",away:"A",startMs:now+90*M,firstSeenAt:now-D};
const history=Array.from({length:50},(_,i)=>({sport:"축구",league:"L",home:i%2?"H":"A",away:i%2?"A":"H",startMs:now-(i+1)*D,verifiedAt:now-(i+1)*D+M,verdict:"VERIFIED",resultSource:"TEST",final:{homeScore:2,awayScore:1}}));
test("venue scoring normalizes and excludes future/unverified observations",()=>{
 const p=scoringModel(f,history,now);assert.ok(p);assert.ok(Math.abs(Object.values(p.prob).reduce((a,b)=>a+b,0)-1)<1e-8);
 assert.ok(p.lambdaHome>p.lambdaAway);assert.equal(p.leagueN,50);
 assert.deepEqual(scoringModel(f,[...history,{...history[0],verifiedAt:now+1}],now),p);
 assert.equal(scoringModel(f,history.slice(0,4),now),null);
 const b=scoringModel({...f,sport:"야구"},history.map(r=>({...r,sport:"야구",final:{homeScore:5,awayScore:3}})),now);assert.ok(b);assert.deepEqual(Object.keys(b.prob).sort(),["lose","win"]);
});
test("independent research lane uses fresh time, never rewrites prior decisions",()=>{
 const x={...f,precisionV4:{old:true}},markets=new Map([["x",{choices:[{side:"win",p:.5,odds:1.8},{side:"draw",p:.25,odds:3.6},{side:"lose",p:.25,odds:3.6}]}]]);
 assert.equal(activateSpecific({},now),null);
 assert.equal(activateSpecific({sportFocus:{version:1}},now),now);
 assert.equal(lockSpecific([x],markets,history,now,now,now),1);
 assert.deepEqual(x.precisionV4,{old:true});assert.ok(x.specificV5.model);
 assert.equal(lockSpecific([x],markets,history,now,now+M,now+M),0);
 assert.equal(lockSpecific([{...f,startMs:now+59*M}],markets,history,now,now,now),0);
 assert.equal(lockSpecific([f],markets,history,now-10*M,now,now-6*M),0);
 x.truth={winner:"win",verifiedAt:x.startMs+M};
 const report=specificReport({specificStartedAt:now,fixtures:[x]},x.startMs+M);
 assert.equal(report.strategies.model.graded,1);assert.equal(report.strategies.model.matchedMarket.graded,1);assert.equal(report.autoPromote,false);
});
