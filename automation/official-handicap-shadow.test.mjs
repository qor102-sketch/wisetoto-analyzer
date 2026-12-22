import test from "node:test";
import assert from "node:assert/strict";
import {handicapGrid,lockHandicapShadows,handicapReview,buildDrawCalibrationHistory} from "./official-handicap-shadow.mjs";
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

const ordinaryGrid=handicapGrid(...lambda,0);
const ordinaryOdds={"승":2.25,"무":3.15,"패":3.15};
const ordinaryTotal=Object.values(ordinaryOdds).reduce((n,x)=>n+1/x,0);
const ordinaryMarket=Object.fromEntries(Object.entries(ordinaryOdds).map(([l,v])=>[l,1/v/ordinaryTotal]));
const ordinaryPick=Object.keys(ordinaryGrid).sort((a,b)=>ordinaryGrid[b]-ordinaryGrid[a])[0];
const ordinary={...pick,key:"seq:122",market:"승무패",pick:ordinaryPick,odds:ordinaryOdds[ordinaryPick],marketProbability:rounded(100*ordinaryMarket[ordinaryPick]),probability:rounded(100*(w*ordinaryGrid[ordinaryPick]+(1-w)*ordinaryMarket[ordinaryPick])),marketSnapshot:{type:"moneyline",line:null,betName:"축구 승무패",betTypeName:"일반 승무패",matchSeq:122},modelSnapshot:{market:"승무패",pick:ordinaryPick,rawProbability:rounded(100*ordinaryGrid[ordinaryPick]),calibrationWeight:w}};
const ordinaryOffer={...ordinary.marketSnapshot,selections:[{side:"win",label:"승",odds:ordinaryOdds["승"]},{side:"draw",label:"무",odds:ordinaryOdds["무"]},{side:"lose",label:"패",odds:ordinaryOdds["패"]}]};
const both={...row,marketResults:[ordinary,pick]};
const bothFeed={games:[{...offer,markets:[ordinaryOffer,...offer.markets]}]};
test("regulation 1X2 shadow locks alongside handicap without mutating old commitments or conflating cohorts",()=>{
 const legacy=lockHandicapShadows(null,[row],feed,observe,now).state;
 const frozen=JSON.stringify(legacy.locks[0]),r=lockHandicapShadows(legacy,[both],bothFeed,observe,now);
 assert.equal(r.report.newLocks,0);assert.equal(r.report.moneylineNewLocks,1);
 assert.equal(r.report.eligibleMoneylineMarkets,1);assert.equal(r.report.eligibleHandicapMarkets,1);
 assert.equal(JSON.stringify(r.state.locks[0]),frozen);
 const l=r.state.locks[1];assert.equal(l.line,0);assert.equal(l.marketKey,"seq:122");
 assert.ok(l.draw30["무"]>l.draw15["무"]);assert.equal(l.officialPick,ordinary.pick);
 const paired=lockHandicapShadows(null,[both],bothFeed,observe,now);
 assert.equal(paired.report.newLocks,1);assert.equal(paired.report.moneylineNewLocks,1);
 const rFinal={...final,marketResults:[{...ordinary,actualLabel:"승",resultStatus:ordinary.pick==="승"?"HIT":"MISS"},...final.marketResults]};
 const report=handicapReview(state(rFinal,paired.state),ledger,start+4*3600000);
 assert.equal(report.historical.n,1);assert.equal(report.prospective.verifiedFixtures,1);
 assert.equal(report.matchResult.historical.n,1);assert.equal(report.matchResult.prospective.verifiedFixtures,1);
 assert.equal(report.matchResult.prospective.market.n,1);assert.equal(report.matchResult.prospective.draw30.n,1);
 assert.equal(report.matchResult.prospective.manualReviewReady,false);assert.equal(report.autoPromote,false);
 const tampered=structuredClone(paired.state);tampered.locks.find(l=>l.line===0).draw30=ordinaryGrid;
 assert.equal(handicapReview(state(rFinal,tampered),ledger,start+4*3600000).matchResult.prospective.verifiedFixtures,0);
});
test("full-time ordinary draw tracked independently; history never creates new prospective locks",()=>{
 const drawFinal={...final,result:{homeScore:1,awayScore:1},marketResults:[{...ordinary,actualLabel:"무",resultStatus:ordinary.pick==="무"?"HIT":"MISS"},{...pick,actualLabel:"패",resultStatus:pick.pick==="패"?"HIT":"MISS"}]};
 const drawLedger={...ledger,records:[{...ledger.records[0],final:{homeScore:1,awayScore:1}}]};
 const locked=lockHandicapShadows(null,[both],bothFeed,observe,now).state;
 const r=handicapReview(state(drawFinal,locked),drawLedger,start+4*3600000);
 assert.equal(r.matchResult.historical.draw.actualDraw,1);assert.equal(r.matchResult.historical.draw.drawMiss,Number(ordinary.pick!=="무"));
 assert.equal(r.matchResult.prospective.draw.base.actualDraw,1);assert.equal(r.historical.actualHandicapDraw,0);
 const untracked=handicapReview(state(drawFinal,undefined),drawLedger,start+4*3600000);
 assert.equal(untracked.matchResult.historical.n,1);assert.equal(untracked.matchResult.prospective.locks,0);
});
test("moneyline requires exact full-time 3-way self-consistent original odds and pre-kickoff lock",()=>{
 const opts=[
  [{...ordinary,marketSnapshot:{...ordinary.marketSnapshot,betName:"전반 승무패"}},ordinaryOffer,now],
  [ordinary,{...ordinaryOffer,betName:"승1패",betTypeName:"승1패"},now],
  [ordinary,{...ordinaryOffer,line:1},now],
  [ordinary,{...ordinaryOffer,selections:ordinaryOffer.selections.slice(0,2)},now],
  [ordinary,{...ordinaryOffer,selections:ordinaryOffer.selections.map(x=>({...x,odds:x.odds+1}))},now],
  [ordinary,ordinaryOffer,start],
 ];
 for(const [p,m,t] of opts){
  const r=lockHandicapShadows(null,[{...row,marketResults:[p]}],{games:[{...offer,markets:[m]}]},observe,t);
  assert.equal(r.report.moneylineNewLocks,0);assert.equal(r.state.locks.length,0);
 }
 const duplicate={...ordinary,key:"seq:124"};
 assert.equal(lockHandicapShadows(null,[{...row,marketResults:[ordinary,duplicate]}],bothFeed,observe,now).report.moneylineNewLocks,0);
});

test("adaptive candidate is genuinely frozen before kickoff, isolated from legacy cohorts and refuses a modified draw lock",()=>{
 const legacy=lockHandicapShadows(null,[row],feed,observe,now).state;
 // Simulate an existing v1 lock created before adaptive candidates existed.
 delete legacy.locks[0].adaptiveDraw;
 delete legacy.locks[0].conditionalDraw;
 const original=JSON.stringify(legacy.locks[0]);
 const added=lockHandicapShadows(legacy,[both],bothFeed,observe,now).state;
 assert.equal(JSON.stringify(added.locks[0]),original);
 const m=added.locks.find(l=>l.line===0);
 assert.ok(m.adaptiveDraw);assert.equal(m.adaptiveDraw.fit.cutoff,observe);
 const r={...final,marketResults:[{...ordinary,actualLabel:"승",resultStatus:ordinary.pick==="승"?"HIT":"MISS"},...final.marketResults]};
 const report=handicapReview(state(r,added),ledger,start+4*3600000,{campaignStart:captured-1});
 assert.equal(report.prospective.verifiedFixtures,1);
 assert.equal(report.prospective.adaptiveDraw.locks,0);
 assert.equal(report.matchResult.prospective.adaptiveDraw.verifiedFixtures,1);
 assert.equal(report.matchResult.prospective.adaptiveDraw.manualReviewReady,false);
 assert.equal(report.matchResult.historical.adaptiveWalkForward.fittedFixtures,0);
 const altered=structuredClone(added);altered.locks.find(l=>l.line===0).adaptiveDraw.fit.cutoff=now;
 assert.equal(handicapReview(state(r,altered),ledger,start+4*3600000,{campaignStart:captured-1}).matchResult.prospective.adaptiveDraw.verifiedFixtures,0);
});

test("prior history never uses results verified after the offer snapshot or unconfirmed independent scores",()=>{
 const early=start+2*3600000,late=start+4*3600000;
 assert.equal(buildDrawCalibrationHistory([final],ledger,early).length,0);
 assert.equal(buildDrawCalibrationHistory([final],ledger,late).length,1);
 assert.equal(buildDrawCalibrationHistory([final],{schema:SCHEMA,records:[]},late).length,0);
 assert.equal(buildDrawCalibrationHistory([final],{...ledger,records:[{...ledger.records[0],final:{homeScore:3,awayScore:0}}]},late).length,0);
});

test("a settled alternative handicap line may not replace the original missing representative for goal progress",()=>{
 const second={...pick,key:"seq:124",marketSnapshot:{...pick.marketSnapshot,matchSeq:124}};
 const different={...offer.markets[0],matchSeq:124};
 const original={...row,marketResults:[pick,second]};
 const one=lockHandicapShadows(null,[original],{games:[{...offer,markets:[different]}]},observe,now).state;
 assert.equal(one.locks.length,1);assert.equal(one.locks[0].marketKey,second.key);
 const y={...final,marketResults:[final.marketResults[0],{...second,resultStatus:final.marketResults[0].resultStatus,actualLabel:"무"}]};
 const result=handicapReview(state(y,one),ledger,start+4*3600000,{campaignStart:captured-1});
 assert.equal(result.prospective.verifiedFixtures,1);
 const a=result.prospective.adaptiveDraw;
 assert.equal(a.verifiedFixtures,0);
 assert.equal(a.goalProgress.coverage.missingRepresentativeFixtures,1);
 assert.equal(a.goalProgress.coverage.missingMarkets,1);
 assert.equal(a.goalProgress.status,"COVERAGE_HOLD");
 assert.equal(a.manualReviewReady,false);
});

test("conditional research adds new frozen locks only, keeps legacy adaptive cohort and scores its own probabilities",()=>{
 const original=lockHandicapShadows(null,[both],bothFeed,observe,now).state;
 const r={...final,marketResults:[{...ordinary,actualLabel:"승",resultStatus:ordinary.pick==="승"?"HIT":"MISS"},...final.marketResults]};
 const opt={campaignStart:captured-1},at=start+4*3600000;
 const legacy=structuredClone(original);for(const l of legacy.locks)delete l.conditionalDraw;
 const before=JSON.stringify(legacy);
 assert.equal(JSON.stringify(lockHandicapShadows(legacy,[both],bothFeed,observe,now).state),before);
 const old=handicapReview(state(r,legacy),ledger,at,opt),fresh=handicapReview(state(r,original),ledger,at,opt);
 for(const [a,b] of [[old.prospective.adaptiveDraw,fresh.prospective.adaptiveDraw],[old.matchResult.prospective.adaptiveDraw,fresh.matchResult.prospective.adaptiveDraw]]){
  assert.equal(a.verifiedFixtures,1);assert.equal(b.verifiedFixtures,1);
  assert.equal(a.conditionalResearch.verifiedFixtures,0);assert.equal(a.conditionalResearch.legacyRepresentativeLocks,1);
  assert.equal(b.conditionalResearch.verifiedFixtures,1);assert.equal(b.conditionalResearch.conditional.n,1);
  assert.equal(b.conditionalResearch.manualReviewReady,false);assert.equal(b.conditionalResearch.requiredDays,28);
  assert.equal(b.closeDraw.brier,b.adaptive.brier);assert.equal(b.closeDraw.logLoss,b.adaptive.logLoss);
  assert.deepEqual(a.adaptive,b.adaptive);assert.deepEqual(a.goalProgress,b.goalProgress);
 }
 const modified=structuredClone(original);modified.locks.find(l=>l.line===0).conditionalDraw.stratum="INVALID";
 assert.equal(handicapReview(state(r,modified),ledger,at,opt).matchResult.prospective.adaptiveDraw.conditionalResearch.verifiedFixtures,0);
 assert.equal(JSON.stringify(legacy),before);
});
