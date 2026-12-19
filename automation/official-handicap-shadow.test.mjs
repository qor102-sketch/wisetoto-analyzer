import test from "node:test";
import assert from "node:assert/strict";
import {handicapGrid,lockHandicapShadows,handicapReview} from "./official-handicap-shadow.mjs";
import {TRACKER_KEY} from "./logic.mjs";
import {fixtureKey,SCHEMA} from "./research/collect-first.mjs";
const D=86400000,M=60000,start=Date.parse("2026-12-19T15:00:00Z"),captured=start-30*M,now=captured+1000;
const lambda=[1.8,1.1],line=-1,g=handicapGrid(...lambda,line),odds={"승":2.8,"무":3.5,"패":1.9},z=Object.values(odds).reduce((n,x)=>n+1/x,0),p=Object.keys(g).sort((a,b)=>g[b]-g[a])[0],w=.55,marketP=100/(odds[p]*z),raw=g[p]*100,rounded=x=>Math.round(x*10)/10;
const pick={key:"seq:123",market:"H -1",pick:p,odds:odds[p],marketProbability:rounded(marketP),probability:rounded(w*raw+(1-w)*marketP),marketSnapshot:{type:"handicap",line:-1,matchSeq:123},modelSnapshot:{market:"H -1",pick:p,rawProbability:rounded(raw),calibrationWeight:w},resultStatus:"PENDING"};
const row={id:"a",sport:"축구",league:"잉글랜드 프리미어리그",home:"맨체스터 시티",away:"아스널",startMs:start,capturedAt:captured,verificationStatus:"PENDING",result:null,footballPre:{expectedHome:lambda[0],expectedAway:lambda[1]},marketResults:[pick],picks:[]};
const offer={sport:"축구",league:row.league,home:row.home,away:row.away,gameDateMs:start,markets:[{type:"handicap",line:-1,matchSeq:123,selections:[{side:"win",label:"승",odds:odds["승"]},{side:"draw",label:"무",odds:odds["무"]},{side:"lose",label:"패",odds:odds["패"]}]}]};
const feed={games:[offer]},observe=captured-M;
const k=fixtureKey({...row,gameDateMs:start});
const final={...row,verifiedAt:start+3*3600000,verificationStatus:"VERIFIED",result:{homeScore:2,awayScore:1},marketResults:[{...pick,resultStatus:p==="무"?"HIT":"MISS",actualLabel:"무"}]};
const ledger={schema:SCHEMA,records:[{key:k,sport:row.sport,league:row.league,home:row.home,away:row.away,startMs:start,firstSeenAt:observe,verdict:"VERIFIED",resultSource:"ESPN",finalProviderGameId:"12345",finalEvidence:"ESPN_SCOREBOARD_FINAL",verifiedAt:start+3*3600000,final:{homeScore:2,awayScore:1}}]};
const state=(r,locks)=>({schema:"wisetoto-auto-v1",localStorage:{[TRACKER_KEY]:JSON.stringify([r])},meta:{officialHandicapShadow:locks}});
test("home handicap uses full three-way margin probabilities, including exact margin draw",()=>{
 assert.ok(Math.abs(Object.values(g).reduce((a,b)=>a+b)-1)<1e-10);
 assert.ok(g["무"]>0.2);assert.ok(handicapGrid(...lambda,1)["승"]>g["승"]);
});
test("new immutable paired challenger lock captures only same pregame three-way quote and does not change official record",()=>{
 const before=JSON.stringify([row,feed]);
 const r=lockHandicapShadows(null,[row],feed,observe,now);
 assert.equal(r.report.newLocks,1);assert.equal(JSON.stringify([row,feed]),before);
 const l=r.state.locks[0];assert.equal(l.line,-1);assert.deepEqual(l.odds,odds);assert.ok(l.draw15["무"]>l.calibrated["무"]);
 assert.equal(lockHandicapShadows(r.state,[row],feed,observe,now+500).report.newLocks,0);
});
test("after-kickoff, stale, ambiguous fixture, changed odds and unsupported markets fail closed",()=>{
 for(const [r,f,t,n] of [[row,feed,observe,start],[row,feed,captured-16*M,now],[row,{games:[offer,offer]},observe,now],[row,{games:[{...offer,markets:[{...offer.markets[0],selections:offer.markets[0].selections.map(x=>({...x,odds:x.odds+.5}))}]}]},observe,now],[{...row,marketResults:[{...pick,market:"전반 H -1"}]},feed,observe,now],[{...row,marketResults:[{...pick,modelSnapshot:{...pick.modelSnapshot,rawProbability:99}}]},feed,observe,now]]){
  assert.equal(lockHandicapShadows(null,[r],f,t,n).report.newLocks,0);
 }
});
test("independent final grades true handicap draw, compares paired cohort, and cannot promote on small samples",()=>{
 const locks=lockHandicapShadows(null,[row],feed,observe,now).state;
 const out=handicapReview(state(final,locks),ledger,start+4*3600000);
 assert.equal(out.historical.n,1);assert.equal(out.historical.actualHandicapDraw,1);
 assert.equal(out.prospective.verifiedFixtures,1);assert.equal(out.prospective.pending,0);assert.equal(out.prospective.manualReviewReady,false);assert.equal(out.officialChanged,false);
 assert.equal(out.prospective.status,"HOLD_OFFICIAL_MODEL");
 const noProof=handicapReview(state(final,locks),{schema:SCHEMA,records:[]},start+4*3600000);
 assert.equal(noProof.prospective.verifiedFixtures,0);assert.equal(noProof.prospective.pending,1);
 const altered=structuredClone(locks);altered.locks[0].line=1;
 assert.equal(handicapReview(state(final,altered),ledger,start+4*3600000).prospective.verifiedFixtures,0);
});
test("historical result-only recovery is diagnostic, never a fabricated PRE shadow",()=>{
 const r={...final,independentFinal:{origin:"HISTORICAL_RESULT_ONLY",source:"ESPN",evidence:"ESPN_SCOREBOARD_FINAL",providerGameId:"12345",ledgerKey:k,verifiedAt:final.verifiedAt}};
 const x=handicapReview(state(r,undefined),{schema:SCHEMA,records:[]},start+4*3600000);
 assert.equal(x.historical.n,1);assert.equal(x.prospective.locks,0);
});
