import test from "node:test";
import assert from "node:assert/strict";
import {recoverOfficialBacklog} from "./settle-official-backlog.mjs";
import {TRACKER_KEY} from "./logic.mjs";
import {SCHEMA,fixtureKey} from "./research/collect-first.mjs";
import {publishProjection} from "./publish.mjs";
const D=86400000,start=Date.parse("2026-10-24T08:00:00Z"),now=start+50*D;
const pick={key:"ml",market:"승무패",pick:"승",probability:53,odds:2.2,grade:"VALUE",marketSnapshot:{type:"moneyline",line:null},modelSnapshot:{market:"승무패",pick:"승"},resultStatus:"PENDING"};
const row={id:"old",sport:"축구",league:"호주 A리그",home:"멜버른 시티",away:"멜버른 빅토리",startMs:start,capturedAt:start-3600000,decision:"PICK",verificationStatus:"PENDING",result:null,footballPre:{expectedHome:1.5,expectedAway:0.9},picks:[pick],marketResults:[pick]};
const state=(rows=[row])=>({schema:"wisetoto-auto-v1",localStorage:{[TRACKER_KEY]:JSON.stringify(rows),other:"frozen"},meta:{existing:"yes"}});
const ledger=(records=[])=>({schema:SCHEMA,records});
const c=(homeAway,displayName,id,score)=>({homeAway,team:{displayName,id},score:String(score)});
const event=(over={})=>({id:"12345",date:new Date(start).toISOString(),competitions:[{status:{type:{name:"STATUS_FULL_TIME",description:"Full Time",completed:true}},competitors:[c("home","Melbourne City","1",2),c("away","Melbourne Victory","2",1)]}],...over});
const source=(events=[event()])=>async()=>({ok:true,json:async()=>({leagues:[{slug:"aus.1"}],events})});
const rows=s=>JSON.parse(s.localStorage[TRACKER_KEY]);
test("historic finals settle frozen market with no manufactured PRE, new ledger data or mutation",async()=>{
 const input=state(),l=ledger(),before=JSON.stringify([input,l]),p=publishProjection(input);
 const out=await recoverOfficialBacklog(input,l,p,{now,fetchFn:source()});
 assert.equal(out.report.settled,1);assert.equal(out.report.marketHit,1);assert.equal(out.report.top1Hit,1);
 assert.equal(JSON.stringify([input,l]),before);
 const r=rows(out.state)[0];
 assert.equal(r.independentFinal.origin,"HISTORICAL_RESULT_ONLY");assert.equal(r.verificationStatus,"VERIFIED");
 assert.deepEqual(r.footballPre,row.footballPre);
 assert.equal(r.capturedAt,row.capturedAt);assert.deepEqual(r.marketResults[0].marketSnapshot,pick.marketSnapshot);
 assert.equal(r.picks[0].pick,pick.pick);assert.equal(out.state.meta.existing,"yes");
 assert.equal(publishProjection(out.state).counts.marketAccuracy,100);
 assert.equal((await recoverOfficialBacklog(out.state,l,publishProjection(out.state),{now:now+1000,fetchFn:source()})).report.settled,0);
});
test("wrong or ambiguous fixture, missing exact final, and provider reuse cannot settle",async()=>{
 for(const events of [[event({date:new Date(start+60000).toISOString()})],[event(),event({id:"9988"})],[]]){
  const input=state(),out=await recoverOfficialBacklog(input,ledger(),publishProjection(input),{now,fetchFn:source(events)});
  assert.equal(out.report.settled,0);assert.deepEqual(rows(input),rows(out.state));
 }
 const other={...row,id:"previous",startMs:start-D,capturedAt:start-D-3600000,verificationStatus:"VERIFIED",result:{homeScore:1,awayScore:0},independentFinal:{source:"ESPN",providerGameId:"12345"}};
 const input=state([row,other]),out=await recoverOfficialBacklog(input,ledger(),publishProjection(input),{now,fetchFn:source()});
 assert.equal(out.report.reasons.OFFICIAL_PROVIDER_ID_CONFLICT,1);assert.deepEqual(rows(input),rows(out.state));
});
test("does not replace existing ledger records, unpublished PRE, or failed restore; cooldown retries safely",async()=>{
 const input=state(),p=publishProjection(input),l=ledger([{...row,key:fixtureKey({...row,gameDateMs:start}),verdict:"PENDING"}]);
 assert.equal((await recoverOfficialBacklog(input,l,p,{now,fetchFn:source()})).report.eligible,0);
 const notPublished=publishProjection(state([]));
 assert.equal((await recoverOfficialBacklog(input,ledger(),notPublished,{now,fetchFn:source()})).report.eligible,0);
 await assert.rejects(()=>recoverOfficialBacklog(input,ledger(),{...p,records:[{...p.records[0],home:"changed"}]},{now,fetchFn:source()}),/INTEGRITY_UNCONFIRMED/);
 const missed=await recoverOfficialBacklog(input,ledger(),p,{now,fetchFn:source([])});
 assert.equal((await recoverOfficialBacklog(missed.state,ledger(),p,{now:now+1000,fetchFn:source()})).report.status,"RETRY_COOLDOWN");
 assert.equal((await recoverOfficialBacklog(missed.state,ledger(),p,{now:now+7*3600000,fetchFn:source()})).report.settled,1);
});
test("unsupported original market holds whole PRE without guessing",async()=>{
 const x={...row,marketResults:[{...pick,market:"미지원",modelSnapshot:undefined}],picks:[]};
 const input=state([x]),out=await recoverOfficialBacklog(input,ledger(),publishProjection(input),{now,fetchFn:source()});
 assert.equal(out.report.settled,0);assert.equal(out.report.reasons.UNSUPPORTED_OR_CONFLICTING_FROZEN_MARKET,1);
 assert.deepEqual(rows(input),rows(out.state));
});

const mlsStart=1792976400000,mlsNow=Date.parse("2026-12-19T13:15:00Z");
const mls={...row,id:"reviewed",league:"미국 메이저리그사커",home:"LAFC",away:"LA 갤럭시",startMs:mlsStart,capturedAt:mlsStart-3600000,decision:"PASS",picks:[]};
const mlsSource=events=>async()=>({ok:true,json:async()=>({leagues:[{slug:"usa.1"}],events})});
test("exact independently reviewed official MLS result resolves legacy PRE after ESPN misses both date buckets",async()=>{
 const input=state([mls]);input.meta.historicalRecoveryAttempt={at:mlsNow-3600000,ids:[mls.id]};
 const prior=publishProjection(input),out=await recoverOfficialBacklog(input,ledger(),prior,{now:mlsNow,fetchFn:mlsSource([])});
 assert.equal(out.report.requests,2);assert.equal(out.report.settled,1);
 const r=rows(out.state)[0];assert.equal(r.independentFinal.source,"MLS_OFFICIAL");assert.equal(r.independentFinal.providerGameId,"lafcvsla-10-25-2026");assert.deepEqual([r.result.homeScore,r.result.awayScore],[2,2]);
 assert.equal(r.independentFinal.reviewedEvidence.urls.length,5);assert.equal(r.marketResults[0].resultStatus,"MISS");
 assert.equal(r.capturedAt,mls.capturedAt);assert.deepEqual(r.footballPre,mls.footballPre);
 const rerun=await recoverOfficialBacklog(out.state,ledger(),publishProjection(out.state),{now:mlsNow+1000,fetchFn:mlsSource([])});assert.equal(rerun.report.settled,0);
});
test("reviewed fallback cannot settle swapped team, changed date, earlier time or a conflicting exact ESPN result",async()=>{
 for(const r of [{...mls,home:mls.away,away:mls.home},{...mls,startMs:mlsStart+60000}]){
  const input=state([r]);assert.equal((await recoverOfficialBacklog(input,ledger(),publishProjection(input),{now:mlsNow,fetchFn:mlsSource([])})).report.settled,0);
 }
 const input=state([mls]),prior=publishProjection(input);
 assert.equal((await recoverOfficialBacklog(input,ledger(),prior,{now:Date.parse("2026-12-18"),fetchFn:mlsSource([])})).report.settled,0);
 const different={id:"77889",date:new Date(mlsStart).toISOString(),competitions:[{status:{type:{name:"STATUS_FULL_TIME",description:"Full Time",completed:true}},competitors:[c("home","LAFC","1",3),c("away","LA Galaxy","2",1)]}]};
 const conflict=await recoverOfficialBacklog(input,ledger(),prior,{now:mlsNow,fetchFn:mlsSource([different])});
 assert.equal(conflict.report.settled,0);assert.equal(conflict.report.reasons.OFFICIAL_SOURCE_SCORE_CONFLICT,1);
});
test("preceding local-day scoreboard still demands exact MLS kickoff and full time",async()=>{
 const r={...mls,id:"another",startMs:mlsStart-7*D,capturedAt:mlsStart-7*D-3600000};
 const exactEvent={id:"77890",date:new Date(r.startMs).toISOString(),competitions:[{status:{type:{name:"STATUS_FULL_TIME",description:"Full Time",completed:true}},competitors:[c("home","LAFC","1",2),c("away","LA Galaxy","2",0)]}]};
 const input=state([r]),p=publishProjection(input),dates=[];
 const out=await recoverOfficialBacklog(input,ledger(),p,{now:mlsNow,fetchFn:async url=>{dates.push(new URL(url).searchParams.get("dates"));return {ok:true,json:async()=>({leagues:[{slug:"usa.1"}],events:dates.length===1?[]:[exactEvent]})};}});
 assert.equal(out.report.settled,1);assert.equal(dates.length,2);assert.equal(rows(out.state)[0].independentFinal.source,"ESPN");
});
