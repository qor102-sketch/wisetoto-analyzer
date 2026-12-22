import test from "node:test";
import assert from "node:assert/strict";
import {drawGoalProgress,observedOpportunity,opportunitySummary,DRAW_CAMPAIGN_START} from "./official-draw-goals.mjs";
const M=60000,D=86400000,from=DRAW_CAMPAIGN_START,now=from+5*D;
const coverage={integrityOk:true,missingRepresentativeFixtures:0,overdueRepresentativeFixtures:0,conflictingFixtures:0,lockedRepresentativeFixtures:100};
const metric=(hit,brier=.50,logLoss=.90,n=100)=>({n,hit,miss:n-hit,accuracy:n?hit/n:null,brier:n?brier:null,logLoss:n?logLoss:null});
const draw=(hit,called,actual=20)=>({actualDraw:actual,predictedDraw:called,drawHit:hit,drawMiss:actual-hit,falseDraw:called-hit});
const report={verifiedFixtures:100,fittedFixtures:100,spanDays:28,base:metric(50),market:metric(52),poisson:metric(49,.58,.99),adaptive:metric(53,.48,.87),closeDraw:metric(54,.48,.87),
 draw:{base:draw(0,0),adaptive:draw(4,6),closeDraw:draw(5,7)}};
test("3pp paired gain uses exact counts, requires strict market error gains, draw improvement, enough fitted sample and time",()=>{
 const g=drawGoalProgress(report,coverage);
 assert.equal(g.status,"MANUAL_REVIEW_ONLY");assert.equal(g.adaptive.manualReviewReady,true);assert.equal(g.adaptive.goals.accuracyGainPp.value,3);
 assert.equal(g.closeDraw.manualReviewReady,true);
 for(const r of [{...report,fittedFixtures:79},{...report,spanDays:27},{...report,adaptive:metric(53,.50,.87)},{...report,adaptive:metric(53,.48,.90)},{...report,draw:{...report.draw,adaptive:draw(0,0)}},{...report,adaptive:metric(52,.48,.87)},{...report,market:metric(54)}]){
  assert.equal(drawGoalProgress(r,coverage).adaptive.manualReviewReady,false);
 }
 assert.equal(drawGoalProgress(report,{...coverage,missingRepresentativeFixtures:1}).status,"COVERAGE_HOLD");
 assert.equal(drawGoalProgress(report,{...coverage,overdueRepresentativeFixtures:1}).adaptive.manualReviewReady,false);
 assert.equal(drawGoalProgress(report,{...coverage,integrityOk:false}).status,"INTEGRITY_HOLD");
 assert.equal(drawGoalProgress({...report,market:metric(52,.50,.90,99)},coverage).adaptive.manualReviewReady,false);
});
test("no real forecasts or results is waiting, not a 0% hit rate or a passed comparison",()=>{
 const x=metric(0,0,0,0),d=draw(0,0,0),r={verifiedFixtures:0,fittedFixtures:0,spanDays:0,base:x,market:x,poisson:x,adaptive:x,closeDraw:x,draw:{base:d,adaptive:d,closeDraw:d}};
 const g=drawGoalProgress(r,{...coverage,lockedRepresentativeFixtures:0});
 assert.equal(g.status,"WAITING_FIRST_PRE");assert.equal(g.adaptive.goals.accuracyGainPp.status,"WAITING_EVIDENCE");
 assert.equal(g.adaptive.goals.brierVsMarket.value,null);assert.equal(g.adaptive.manualReviewReady,false);
 assert.equal(drawGoalProgress(r,{...coverage,lockedRepresentativeFixtures:1}).status,"AWAITING_RESULTS");
});
const row=(key,start,lead=20)=>({key,sport:"축구",startMs:start,firstSeenAt:start-4*60*M,firstOddsAt:start-lead*M,odds:[{odds:2} ]});
test("coverage denominator is only exact witnessed eligible offers, tracks saved, pre-campaign, retry, deadline and duplicates",()=>{
 const ledger={records:[row("saved",now-60*M),row("old",now-2*60*M),row("miss",now-3*60*M),row("retry",now+15*M),row("near",now+5*M),row("late",now-12*M,5),row("early",now-60*M,200),row("dupe",now-40*M),row("dupe",now-40*M),{...row("noOdds",now-120*M),odds:[]}]};
 const pre=[{...ledger.records[0],capturedAt:now-90*M},{...ledger.records[1],capturedAt:from-1}];
 const c=opportunitySummary(ledger,pre,now,from,{fixtureIdentity:r=>r.key});
 assert.equal(c.observed,5);assert.equal(c.covered,2);assert.equal(c.newSaved,1);assert.equal(c.alreadySavedBeforeCampaign,1);
 assert.equal(c.retryable,1);assert.equal(c.nearKickoff,1);assert.equal(c.missedAfterKickoff,1);assert.equal(c.identityConflict,1);
 assert.equal(c.observedCoveragePct,40);assert.equal(c.deadlineCoveragePct,50);assert.equal(c.allIssuedGamesProven,false);
 const empty=opportunitySummary({records:[]},[],now,from,{fixtureIdentity:r=>r.key});
 assert.equal(empty.observed,0);assert.equal(empty.observedCoveragePct,null);assert.equal(empty.status,"NO_WITNESSED_OPPORTUNITIES");
});
test("early quote is valid only inside the official window, with original prekickoff observation and three sides",()=>{
 const start=now+30*M;const q={version:"pregame-first-market-v1",source:"FRESH_BETMAN",asOf:now-10*M,lockedAt:now-10*M+1000,market:{type:"moneyline",choices:["win","draw","lose"].map(side=>({side,odds:3.1}))}};
 const r={...row("x",start),firstOddsAt:null,odds:[],earlyMarketQuote:q};
 assert.equal(observedOpportunity(r,from,now),true);
 assert.equal(observedOpportunity({...r,earlyMarketQuote:{...q,asOf:start-181*M}},from,now),false);
 assert.equal(observedOpportunity({...r,earlyMarketQuote:{...q,lockedAt:start}},from,now),false);
 assert.equal(observedOpportunity({...r,earlyMarketQuote:{...q,market:{...q.market,choices:q.market.choices.slice(0,2)}}},from,now),false);
});

test("each probability gate uses its candidate scores, missing scores fail closed",()=>{
 const badClose=drawGoalProgress({...report,closeDraw:metric(54,.60,1.1)},coverage);
 assert.equal(badClose.adaptive.manualReviewReady,true);assert.equal(badClose.closeDraw.manualReviewReady,false);
 assert.ok(badClose.closeDraw.goals.brierVsMarket.value>0);
 const badAdaptive=drawGoalProgress({...report,adaptive:metric(53,.60,1.1)},coverage);
 assert.equal(badAdaptive.adaptive.manualReviewReady,false);assert.equal(badAdaptive.closeDraw.manualReviewReady,true);
 const missing=drawGoalProgress({...report,closeDraw:{n:100,hit:54}},coverage);
 assert.equal(missing.closeDraw.goals.logLossVsMarket.status,"WAITING_EVIDENCE");assert.equal(missing.closeDraw.manualReviewReady,false);
});
