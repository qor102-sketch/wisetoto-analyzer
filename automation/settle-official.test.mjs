import test from "node:test";
import assert from "node:assert/strict";
import {settleOfficial} from "./settle-official.mjs";
import {TRACKER_KEY} from "./logic.mjs";
import {fixtureKey,SCHEMA} from "./research/collect-first.mjs";
import {publishProjection} from "./publish.mjs";
import {gradeOfficialSoccerPick} from "../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs";
const start=Date.parse("2026-12-19T04:00:00Z"),now=start+4*3600000;
const sample=(key,market,pick,type,line=null)=>({key,market,pick,probability:51,odds:1.8,grade:"PASS",marketSnapshot:{type,line},modelSnapshot:{market,pick},resultStatus:"PENDING",actualLabel:null,resultNote:null});
const marketResults=[sample("a","승무패","승","moneyline"),sample("b","H -1","패","handicap",-1),sample("c","U/O 2.5","오버","total",2.5),sample("d","SUM","짝","other")];
const r={id:"official",sport:"축구",league:"일본 J리그",home:"홈팀",away:"원정팀",startMs:start,capturedAt:start-1000,fixtureId:null,decision:"PASS",picks:[],marketResults,verificationStatus:"PENDING",result:null,footballPre:{expectedHome:1.5,expectedAway:1.4}};
const l={key:fixtureKey({...r,gameDateMs:start}),sport:r.sport,league:r.league,home:r.home,away:r.away,startMs:start,firstSeenAt:start-2000,fixtureId:null,verdict:"VERIFIED",verifiedAt:now-1000,resultSource:"ESPN",finalProviderGameId:"12345",finalEvidence:"ESPN_SCOREBOARD_FINAL",final:{homeScore:5,awayScore:1}};
const state=(rows=[r])=>({schema:"wisetoto-auto-v1",localStorage:{[TRACKER_KEY]:JSON.stringify(rows),other:"preserved"}});
const ledger=(rows=[l])=>({schema:SCHEMA,records:rows});
test("settle all four Korean market labels correctly and preserve every PRE field",()=>{
 const input=state(),before=JSON.stringify(input),out=settleOfficial(input,ledger(),{now});
 assert.equal(JSON.stringify(input),before);
 const [row]=JSON.parse(out.state.localStorage[TRACKER_KEY]);
 assert.equal(row.verificationStatus,"VERIFIED");assert.equal(row.fixtureId,null);
 assert.equal(row.independentFinal.providerGameId,"12345");
 assert.deepEqual(row.marketResults.map(x=>x.resultStatus),["HIT","MISS","HIT","HIT"]);
 for(let i=0;i<4;i++){const {resultStatus,actualLabel,resultNote,...a}=row.marketResults[i];const {resultStatus:_s,actualLabel:_a,resultNote:_n,...b}=marketResults[i];assert.deepEqual(a,b);}
 assert.deepEqual(row.footballPre,r.footballPre);assert.equal(row.footballPreResult.scoreMae,1.95);
 assert.equal(out.state.localStorage.other,"preserved");
 const pub=publishProjection(out.state);assert.equal(pub.counts.marketAccuracy,75);assert.equal(pub.counts.hit,0);assert.equal(pub.records[0].result.source,"ESPN 독립 정규시간 최종 결과");
 assert.equal(settleOfficial(out.state,ledger(),{now:now+1000}).state,out.state);
});
test("handicap draw is distinct, integer total push and unknown markets fail closed",()=>{
 assert.equal(gradeOfficialSoccerPick(marketResults[1],{homeScore:1,awayScore:0}).actualLabel,"무");
 assert.equal(gradeOfficialSoccerPick(marketResults[1],{homeScore:1,awayScore:0}).resultStatus,"MISS");
 assert.equal(gradeOfficialSoccerPick(marketResults[1],{homeScore:0,awayScore:0}).resultStatus,"HIT");
 assert.equal(gradeOfficialSoccerPick(marketResults[2],{homeScore:0,awayScore:0}).resultStatus,"MISS");
 assert.equal(gradeOfficialSoccerPick(sample("p","U/O 2","언더","total",2),{homeScore:1,awayScore:1}),null);
 assert.equal(gradeOfficialSoccerPick(sample("p","H -1","패","handicap",1),{homeScore:1,awayScore:0}),null);
});
test("do not match reversed teams, wrong league or kickoff, duplicate identity, unverified/circular or unproven finals",()=>{
 for(const rows of [[{...l,home:r.away,away:r.home}],[{...l,league:"다른 리그"}],[{...l,startMs:start+60000}],[l,{...l,key:"other"}],[{...l,verdict:"PENDING"}],[{...l,resultSource:"VERIFIED_TRACKER"}],[{...l,finalEvidence:"SOURCE_CONFIRMED_FINAL"}],[{...l,verifiedAt:now+1}],[{...l,finalProviderGameId:null}],[{...l,final:{homeScore:null,awayScore:0}}],[{...l,identityQuarantine:true}]]){
  const input=state();assert.equal(settleOfficial(input,ledger(rows),{now}).state,input);
 }
 const input=state([r,{...r,id:"duplicate"}]);assert.equal(settleOfficial(input,ledger(),{now}).state,input);
});
test("late PRE, already verified record, unsupported markets and conflicting public finals stay immutable",()=>{
 for(const row of [{...r,capturedAt:start},{...r,verificationStatus:"VERIFIED"},{...r,marketResults:[sample("x","기타","승","other")]},{...r,fixtureId:999}]){
  const input=state([row]);assert.equal(settleOfficial(input,ledger([{...l,fixtureId:111}]),{now}).state,input);
 }
 const input=state();assert.equal(settleOfficial(input,ledger(),{now,prior:{records:[{id:r.id,status:"VERIFIED",result:{homeScore:2,awayScore:0}}]}}).state,input);
});

test("deduplicated exact ESPN identity or pregame lineup does not hide a separately retained final proof",()=>{
 const direct={provider:"ESPN",id:l.finalProviderGameId,scope:"축구:jpn.1",observedAt:start-1000,evidence:"DIRECT_ESPN_EXACT_IDENTITY",sourceKickoffAt:start};
 const row={...l,league:"일본 J1리그",independentIdentity:[direct],lineup:{status:"CONFIRMED",source:"ESPN_MATCH_SUMMARY",gameId:l.finalProviderGameId,capturedAt:start-1000}};
 const input=state([{...r,league:"일본 J1리그"}]);
 assert.equal(settleOfficial(input,ledger([row]),{now}).report.settled,1);
 assert.equal(settleOfficial(input,ledger([{...row,finalEvidence:null}]),{now}).report.settled,0);
 assert.equal(settleOfficial(input,ledger([{...row,finalProviderGameId:"999"}]),{now}).report.settled,0);
});
