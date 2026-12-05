import test from "node:test";
import assert from "node:assert/strict";
import {chooseWeight,calibrate,lockPrecision,precisionReport,deadlinePrecision,goalSignals} from "./t60-precision.mjs";
const M=60000,D=86400000,now=Date.parse("2026-12-03T00:00:00Z"),activation=now-40*D,pilot={startedAt:now-36*D};
const m={win:.65,draw:.2,lose:.15},p={win:.75,draw:.15,lose:.10};
const prior=Array.from({length:30},(_,i)=>{const t=now-(i+1)*D;return {sport:"축구",startMs:t,truth:{winner:"win",verifiedAt:t+M},precisionV4:{version:"t60-precision-v4",asOf:t-90*M,lockedAt:t-90*M,market:m,mix10:p,mix20:p,mix35:p}}});
test("paired learning defaults to market, never reads future results",()=>{
 assert.equal(chooseWeight(prior.slice(0,29),"축구",activation,now).arm,"market");
 assert.equal(chooseWeight(prior,"축구",activation,now).arm,"mix10");
 assert.equal(chooseWeight(prior.map(f=>({...f,truth:{...f.truth,verifiedAt:now+M}})),"축구",activation,now).arm,"market");
 assert.equal(chooseWeight(prior,"농구",activation,now).n,0);
 assert.equal(calibrate(m,prior.slice(0,29),"축구","market",activation,now).prob,null);
 const c=calibrate(m,prior,"축구","market",activation,now);assert.equal(c.n,30);assert.ok(c.prob.win>m.win);assert.ok(Math.abs(Object.values(c.prob).reduce((a,b)=>a+b,0)-1)<1e-9);
});
const f={id:"f",sport:"축구",league:"L",home:"H",away:"A",startMs:now+110*M,firstSeenAt:now-D,resilienceV3:{old:true},advancedEarlyV2:{old:true}};
const market={choices:[{side:"win",p:.65,odds:1.4},{side:"draw",p:.2,odds:4.5},{side:"lose",p:.15,odds:6}]};
const hist=Array.from({length:12},(_,i)=>({sport:"축구",league:"L",home:"H",away:"A",startMs:now-(i+1)*D,verifiedAt:now-(i+1)*D+M,verdict:"VERIFIED",resultSource:"TEST",final:{homeScore:2,awayScore:0}}));
test("fresh T120-T65 lock, no prior rewrite, conservative fallback",()=>{
 const x={...f},rows=[x],markets=new Map([["f",market]]);
 assert.equal(lockPrecision(rows,markets,hist,pilot,now,now,now).locked,1);
 assert.deepEqual(x.resilienceV3,{old:true});assert.deepEqual(x.advancedEarlyV2,{old:true});
 assert.equal(x.precisionV4.arm,"market");assert.ok(x.precisionV4.mix10);assert.equal(x.precisionV4.leadMinutes,110);
 const saved=JSON.stringify(x.precisionV4);
 assert.equal(lockPrecision(rows,markets,hist,pilot,now,now+M,now+M).locked,0);
 assert.equal(JSON.stringify(x.precisionV4),saved);
 assert.equal(lockPrecision([{...f,startMs:now+59*M}],markets,hist,pilot,now,now,now).locked,0);
 assert.equal(lockPrecision([{...f}],markets,hist,pilot,now-10*M,now,now-6*M).locked,0);
 x.truth={winner:"win",verifiedAt:x.startMs+M};
 const report=precisionReport({pilot,precisionStartedAt:now,fixtures:rows},x.startMs+M);
 assert.equal(report.strategies.adaptive.graded,1);assert.equal(report.strategies.adaptive.matchedMarket.graded,1);assert.equal(report.deadline.missed,0);assert.equal(report.autoPromote,false);
});
test("record actual fresh scans without a valid market; audit does not infer source outage",()=>{
 const x={...f},rows=[x];
 assert.equal(lockPrecision(rows,new Map(),hist,pilot,now,now,now).observed,1);
 assert.equal(x.precisionWindow.marketPresent,0);assert.equal(lockPrecision(rows,new Map(),hist,pilot,now,now,now).observed,0);
 const audit=deadlinePrecision(rows,now,now+60*M,now+10*D);assert.equal(audit.missed,1);assert.equal(audit.causes.FRESH_SCAN_NO_VALID_MARKET,1);
});

test("goal model comparison remains separate and strict consensus rejects disagreement",()=>{
 const c={market:{win:.60,draw:.25,lose:.15},raw:{win:.70,draw:.15,lose:.15},goals:{win:.52,draw:.27,lose:.21}};
 const g=goalSignals(c,10);assert.equal(g.agreement,true);
 for(const p of [g.goalMix20,g.goalMix35,g.ensemble])assert.ok(Math.abs(Object.values(p).reduce((a,b)=>a+b,0)-1)<1e-9);
 assert.equal(goalSignals({...c,goals:{win:.20,draw:.25,lose:.55}},10).agreement,false);
 assert.equal(goalSignals({...c,goals:null},10).goalMix20,null);
 assert.equal(goalSignals({...c,raw:null},10).agreement,false);
});

test("excluded sport TOP1 reserves the day without blocking football analysis",()=>{
 const x={...f},day=new Date(x.startMs+9*3600000).toISOString().slice(0,10);
 const scopedPilot={...pilot,focusExcludedTop1Days:{precisionV4:[day]}};
 assert.equal(lockPrecision([x],new Map([["f",market]]),hist,scopedPilot,now,now,now).locked,1);
 assert.equal(x.precisionV4.qualified,true);
 assert.equal(x.precisionV4.top1,false);
});
