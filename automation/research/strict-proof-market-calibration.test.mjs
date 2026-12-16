import test from "node:test";import assert from "node:assert/strict";
import {choosePrior,actualReplay,applyCorroborations,corroboratedStrictReport,corroborationValid} from "./strict-proof-market-calibration.mjs";
const t=Date.UTC(2026,11,16),market={win:.5,draw:.25,lose:.25},poisson={win:.4,draw:.3,lose:.3};
test("calibration never sees unverified or simultaneous outcomes, small sample uses market",()=>{
 const r={asOf:t-10000,verifiedAt:t-1,market,poisson,y:"draw",id:"a",league:"fra.1"};
 const rows=Array.from({length:40},(_,i)=>({...r,id:String(i)}));
 assert.equal(choosePrior([...rows,{...r,verifiedAt:t},{...r,asOf:t+1}],t).n,40);
 assert.deepEqual(choosePrior(rows.slice(0,39),t),{w:0,s:1,n:39,reason:"INSUFFICIENT_PRIOR"});
 const z=actualReplay(rows);assert.equal(z.fitCount,0);assert.deepEqual(z.overall.selected,z.overall.market);
});

test("fresh corroboration preserves historical verified provenance and rejects collisions",()=>{
 const startMs=t-3*86400000,r={key:"a",sport:"축구",league:"프랑스 리그1",home:"H",away:"A",startMs,verdict:"VERIFIED",resultSource:"NAVER",finalEvidence:"NAVER_FINAL",finalProviderGameId:"naver-a",verifiedAt:startMs+10800000,final:{homeScore:1,awayScore:0}};
 const p={key:"a",league:r.league,source:"ESPN",gameId:"123",observedAt:t,sourceKickoffAt:startMs,sourceEvidence:"ESPN_SCOREBOARD_FINAL",score:{homeScore:1,awayScore:0}},state={records:[r]};
 const a=applyCorroborations(state,[p],t);assert.equal(a.changes.length,1);assert.equal(a.report.legacyStrict,0);assert.equal(a.report.strictWithFreshCorroboration,1);
 assert.equal(a.state.records[0].verifiedAt,r.verifiedAt);assert.equal(a.state.records[0].resultSource,"NAVER");assert.deepEqual(a.state.records[0].final,r.final);assert.equal(state.records[0].independentFinalCorroborationV1,undefined);
 assert.equal(corroborationValid(a.state.records[0],t-1),false);assert.equal(corroboratedStrictReport(a.state,t-1).additional,0);
 assert.equal(applyCorroborations(state,[{...p,score:{homeScore:2,awayScore:0}}],t).changes.length,0);
 const other={...r,key:"b",resultSource:"ESPN",finalProviderGameId:"123",finalEvidence:"ESPN_SCOREBOARD_FINAL"};
 assert.equal(applyCorroborations({records:[r,other]},[p],t).changes.length,0);
});
