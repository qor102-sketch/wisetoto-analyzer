import test from "node:test";
import assert from "node:assert/strict";
import {createPreWatchdog,preBatchBudget,unresolvedPreFixtures,PRE_IDLE_MS,PRE_BATCH_MAX_MS,PRE_JOB_ANALYSIS_BUDGET_MS} from "./pre-watchdog.mjs";
const start=Date.parse("2026-12-19T02:27:41Z"),sec=1000;
const make=(opts={})=>createPreWatchdog({startedAt:start,selected:3,...opts});
const poll=(w,t,saved=0,completed=saved,failed=0,batchRunning=true)=>w.observe({now:start+t*sec,batchRunning,saved,completed,failed});

test("replay production checkpoint spacing: no false timeout at old 240s batch limit",()=>{
 const w=make();
 assert.equal(poll(w,25,1).reason,"RUNNING");
 assert.equal(poll(w,165,2).reason,"RUNNING");
 assert.equal(poll(w,242,2).reason,"RUNNING");
 assert.equal(poll(w,318,3,3,0,false).reason,"BATCH_FINISHED");
 const final=poll(w,320,3,3,0,false);
 assert.deepEqual(final.events.map(e=>[e.atMs,e.saved]),[[25000,1],[165000,2],[318000,3]]);
});
test("three slow but progressing fixtures fit inside hard eight-minute limit",()=>{
 const w=make();
 assert.equal(poll(w,153,1).stop,false);
 assert.equal(poll(w,306,2).stop,false);
 assert.equal(poll(w,459,3,3,0,false).reason,"BATCH_FINISHED");
});
test("no completion or durable lock stops at 180s; repeated status/counter events cannot reset",()=>{
 const w=make();
 assert.equal(poll(w,10).reason,"RUNNING");
 assert.equal(poll(w,179).reason,"RUNNING");
 assert.equal(poll(w,180).reason,"FIXTURE_PROGRESS_TIMEOUT");
 assert.equal(PRE_IDLE_MS,180000);
});
test("checkpoint then UI completion of the same game do not grant two extensions",()=>{
 const w=make();
 assert.equal(poll(w,20,1,0).progressed,true);
 assert.equal(poll(w,22,1,1).progressed,false);
 assert.equal(poll(w,199,1,1).reason,"RUNNING");
 assert.equal(poll(w,200,1,1).reason,"FIXTURE_PROGRESS_TIMEOUT");
});
test("failed game counts as processing progress without masquerading as a stored PRE",()=>{
 const w=make();
 const s=poll(w,170,0,0,1);
 assert.equal(s.processed,1);assert.equal(s.saved,0);assert.equal(s.progressed,true);
 assert.equal(poll(w,349,0,0,1).stop,false);
 assert.equal(poll(w,350,0,0,1).reason,"FIXTURE_PROGRESS_TIMEOUT");
});
test("hard overall cap, earlier job reserve, and clock rollback remain bounded",()=>{
 const w=make();
 poll(w,170,1);poll(w,340,2);assert.equal(poll(w,479,2).stop,false);
 assert.equal(poll(w,480,2).reason,"BATCH_BUDGET_EXHAUSTED");
 assert.equal(PRE_BATCH_MAX_MS,480000);
 const short=make({jobStartedAt:start-PRE_JOB_ANALYSIS_BUDGET_MS+90*sec});
 assert.equal(poll(short,89).stop,false);
 assert.equal(poll(short,90).reason,"BATCH_BUDGET_EXHAUSTED");
 assert.equal(preBatchBudget(start,start-PRE_JOB_ANALYSIS_BUDGET_MS),0);
 assert.equal(preBatchBudget(start,undefined),PRE_BATCH_MAX_MS);
 const rollback=make();poll(rollback,100);assert.equal(poll(rollback,90).elapsedMs,100000);
});
test("retries are only unresolved exact selected fixtures, with near/expired separated",()=>{
 const f=(id,t)=>({betmanIdentity:id,startMs:start+t*sec,sport:"축구"});
 const selected=[f("saved",1800),f("retry",1200),f("near",400),f("past",-1)];
 const rows=[{...selected[0],capturedAt:start-1},{...selected[1],sport:"농구"}];
 assert.deepEqual(unresolvedPreFixtures(selected,rows,start).map(r=>[r.betmanIdentity,r.retryStatus]),[
  ["retry","RETRY_ELIGIBLE_AT_FINISH"],["near","NEAR_KICKOFF"],["past","KICKOFF_PASSED"]]);
});
