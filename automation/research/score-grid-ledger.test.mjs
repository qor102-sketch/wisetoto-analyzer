import test from "node:test";
import assert from "node:assert/strict";
import {emptyLedger,buildLock,marketSnapshot,assertLedger,appendLock,appendResult,appendAttempt,assertAppendOnly,independentlyGrade,reportLedger,digest} from "./score-grid-ledger.mjs";
const M=60000,D=86400000,now=Date.parse("2027-01-02T07:00:00Z"),start=now+150*M;
const status={live:"N",gameReject:"0",buyReject:"0"};
const game={key:"fixture-test",sport:"축구",league:"호주 A리그",home:"시드니FC",away:"브리즈번 로어",startMs:start,gameDateMs:start,gameDate:new Date(start).toISOString(),
 markets:[{matchSeq:1,type:"moneyline",line:null,status,selections:[{side:"win",label:"승",odds:2.1},{side:"draw",label:"무",odds:3.3},{side:"lose",label:"패",odds:3.2}]},
 {matchSeq:2,type:"handicap",homeBased:true,line:-1,status,selections:[{side:"win",label:"승",odds:3.1,line:-1},{side:"draw",label:"무",odds:3.3,line:1},{side:"lose",label:"패",odds:1.8,line:1}]},
 {matchSeq:3,type:"total",line:2.5,status,selections:[{side:"win",label:"언더",odds:1.95,line:2.5},{side:"lose",label:"오버",odds:1.8,line:2.5}]}]};
const side=(pos,n)=>({fixtures:Array.from({length:n},(_,i)=>({id:String((pos==="home"?10:30)+i),startTime:new Date(now-(i+2)*D).toISOString(),
 home:pos==="home"?game.home:"opponent",away:pos==="away"?game.away:"opponent",teamSide:pos,homeScore:i%3,awayScore:1,source:"official-espn-form-v1"}))});
const form={version:"form-research-v1",observedAt:now-1000,startMs:start,providerLeague:"aus.1",providerGameId:"99999",home:side("home",10),away:side("away",5)};
const feed={receivedAt:now-2000,serverAt:now-2100,round:270002};
const lock=()=>buildLock(game,form,feed,now),seal=x=>({...x,digest:digest(x)});
test("realistic complete signed markets get fixed immutable vectors, evidence and coverage",()=>{
 const l=lock();assert.ok(l);assert.equal(l.markets.length,3);assert.equal(l.form.home.all.n,10);assert.equal(l.form.away.all.n,5);
 assert.equal(l.markets.find(x=>x.line===-1).marketId,"threeWay:-1");
 assert.equal(l.lockedAt,now);assert.equal(l.sourceCapturedAt,feed.receivedAt);assert.equal(l.opponentStrength,null);
 const b=emptyLedger(now-10000),r=appendLock(b,l);assert.equal(r.reason,"LOCKED");assert.equal(b.locks.length,0);assertLedger(r.ledger);
 assert.equal(appendLock(r.ledger,l).reason,"DUPLICATE_NOOP");
 const changed=buildLock(game,form,feed,now+1000);assert.equal(appendLock(r.ledger,changed).reason,"ALREADY_LOCKED_CONFLICT_HELD");
 assert.equal(reportLedger(r.ledger,now).pendingFixtures,1);
 const corrupt=structuredClone(r.ledger);corrupt.locks[0].markets[0].picks.poisson="무";assert.throws(()=>assertLedger(corrupt));
 assert.throws(()=>assertAppendOnly(r.ledger,b),/APPEND_ONLY/);
});
test("fail closed on stale/late, retrospective fixtures, missing scores/odds, same bid and duplicate market",()=>{
 for(const change of [{sport:"야구"},{gameDate:null},{startMs:now+64*M},{markets:[...game.markets,game.markets[0]]},{markets:[...game.markets,{...game.markets[0],matchSeq:7}]}])assert.equal(buildLock({...game,...change},form,feed,now),null);
 assert.equal(buildLock(game,{...form,home:side("home",4)},feed,now),null);
 assert.equal(buildLock(game,{...form,home:{fixtures:[{...form.home.fixtures[0],homeScore:null},...form.home.fixtures.slice(1)]}},feed,now),null);
 assert.equal(buildLock(game,{...form,observedAt:now+1},feed,now),null);
 assert.equal(buildLock(game,form,{...feed,receivedAt:now-6*M},now),null);
 assert.equal(buildLock(game,form,{...feed,serverAt:now+31*M},now),null);
 assert.equal(marketSnapshot({...game.markets[1],homeBased:false},feed.round),null);
 assert.equal(marketSnapshot({...game.markets[1],selections:game.markets[1].selections.map(x=>({...x,odds:null}))},feed.round),null);
});
test("independent exact oriented ESPN regulation final only; settlement immutable, signed handicap and totals correct",()=>{
 const l=lock(),b=appendLock(emptyLedger(now-10000),l).ledger,at=start+3*60*M,url="https://site.api.espn.com/apis/site/v2/sports/soccer/aus.1/scoreboard?dates=20270102";
 const event={id:"99999",date:new Date(start).toISOString(),statusName:"STATUS_FULL_TIME",statusDescription:"Full Time",completed:true,competitors:[{homeAway:"home",name:"Sydney FC",shortName:"Sydney FC",teamId:"1",score:"2"},{homeAway:"away",name:"Brisbane Roar",shortName:"Brisbane Roar",teamId:"2",score:"1"}]};
 const r=independentlyGrade(l,[event],url,at);assert.ok(r);
 for(const e of [{...event,id:"99998"},{...event,date:new Date(start+M).toISOString()},{...event,statusName:"STATUS_FINAL",statusDetail:"After penalties"},{...event,completed:false},{...event,competitors:[{...event.competitors[0],score:null},event.competitors[1]]}])assert.equal(independentlyGrade(l,[e],url,at),null);
 assert.equal(independentlyGrade(l,[event,event],url,at),null);assert.equal(independentlyGrade(l,[event],url,start+M),null);
 const next=appendResult(b,r).ledger;assert.equal(appendResult(next,r).reason,"ALREADY_VERIFIED");
 const {digest:_,...body}=r;assert.equal(appendResult(next,seal({...body,awayScore:2})).reason,"RESULT_CONFLICT_HELD");
 const report=reportLedger(next,at);assert.equal(report.verifiedFixtures,1);assert.equal(report.pendingFixtures,0);assert.equal(report.byMarket["H -1"].actualDraws,1);assert.equal(report.byMarket["H -1"].metrics.market.drawRecall,0);
 assert.equal(report.marketComparison.markets,3);assert.equal(report.manualReviewEligible,false);assert.equal(report.sampleReady,false);assertAppendOnly(b,next);
});
test("coverage counts unique observed fixtures; repeat run ID blocked",()=>{
 const b=emptyLedger(now-1),f={sourceFixtureId:"f",homeCount:10,awayCount:9},a=appendAttempt(b,{id:"run1",at:now,fixtures:[f]});
 const r=appendAttempt(a,{id:"run2",at:now+1000,fixtures:[{...f,awayCount:10}]});
 assert.equal(reportLedger(r,now+1000).coverage.attemptedFixtures,1);assert.equal(reportLedger(r,now+1000).coverage.both10,1);
 assert.throws(()=>appendAttempt(r,{id:"run2",at:now+1000,fixtures:[]}));
});
