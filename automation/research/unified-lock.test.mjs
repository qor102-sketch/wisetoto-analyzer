import test from "node:test";
import assert from "node:assert/strict";
import {captureFirstQuote,selectLock,unifiedReport,unifiedEvaluation} from "./unified-lock.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {loadCompetitionArchive} from "./competition-cc0.mjs";
const M=60000,D=86400000,now=Date.parse("2026-12-11T01:00:00Z"),a=now-D;
const f={id:"a",sport:"축구",league:"L",home:"H",away:"A",firstSeenAt:now-D,startMs:now+100*M};
const m={win:.6,draw:.2,lose:.2},market=new Map([["a",{choices:Object.entries(m).map(([side,p])=>({side,p,odds:2}))}]]);
const state={prospectiveV6StartedAt:{"축구":a},reserveV1StartedAt:{"축구":a},unifiedStartedAt:{"축구":a}};
test("first quote is fresh, immutable and never backdated after T65",()=>{
 const x={...f};assert.equal(captureFirstQuote([x],market,{},now,now-6*M).locked,0);
 const q=captureFirstQuote([x],market,{},now,now);assert.equal(q.locked,1);
 const before=structuredClone(x.unifiedFirstQuote);assert.equal(captureFirstQuote([x],market,q.activation,now+M,now+M).locked,0);
 assert.deepEqual(x.unifiedFirstQuote,before);
 assert.equal(captureFirstQuote([{...f,startMs:now+64*M}],market,{},now,now).locked,0);
 assert.equal(captureFirstQuote([{...f,sport:"농구"}],market,{},now,now).locked,0);
});
test("one exact due cohort, priority standard > early > reserve > first quote",()=>{
 const x={...f,prospectiveV6:{version:"prospective-accuracy-v6",standard:{market:m,asOf:now,lockedAt:now}},reserveV1:{version:"long-lead-reserve-v1",market:m,asOf:now-200*M,lockedAt:now-200*M}};
 const y={...x,id:"b",prospectiveV6:null},z={...f,id:"c"};
 assert.equal(selectLock(x,state,now).stage,"STANDARD");assert.equal(selectLock(y,state,now).stage,"RESERVE");
 const before=structuredClone([x,y,z]);const rep=unifiedReport({...state,fixtures:[x,y,z]},now+100*M);
 assert.equal(rep.bySport["축구"].due,3);assert.equal(rep.bySport["축구"].covered,2);assert.equal(rep.bySport["축구"].missing,1);assert.deepEqual([x,y,z],before);
});
test("expanded archive verifies original blobs and domestic source availability",()=>{
 const a=loadCompetitionArchive();assert.equal(a.extensionStats.length,7);assert.equal(a.extensionStats.reduce((s,x)=>s+x.rows,0),963);
 assert.ok(a.rows.every(r=>r.regulationConfirmed));assert.ok(a.resolve("SC브라가"));assert.ok(a.resolve("트벤테"));
});

test("reserve-only result can be evaluated independently; old truth never fabricated or overwritten",()=>{
 const x={...f,reserveV1:{version:"long-lead-reserve-v1",market:m,asOf:now-200*M,lockedAt:now-200*M}},k=fixtureKey({sport:x.sport,home:x.home,away:x.away,gameDateMs:x.startMs}),at=x.startMs+3*60*M;
 const row={key:k,sport:x.sport,league:x.league,home:x.home,away:x.away,startMs:x.startMs,verdict:"VERIFIED",verifiedAt:at-1,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"FINAL",finalProviderGameId:"999"};
 assert.equal(unifiedEvaluation([x],[row],at),1);assert.equal(x.truth,undefined);assert.equal(x.unifiedEvaluation.status,"VERIFIED");
 assert.equal(unifiedReport({...state,fixtures:[x]},at).evaluation["축구"].market.hits,1);
 unifiedEvaluation([x],[row,{...row,key:"duplicate"}],at+1);assert.equal(x.unifiedEvaluation.status,"QUARANTINED");assert.equal(x.truth,undefined);
});
