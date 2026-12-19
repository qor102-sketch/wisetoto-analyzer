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
