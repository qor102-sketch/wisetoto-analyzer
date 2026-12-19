import test from "node:test";
import assert from "node:assert/strict";
import {rankTrackerArtifacts,chooseTrackerArchive,ARTIFACT_NAME} from "./restore-tracker.mjs";
import {assessTrackerRestore} from "./official-pre-audit.mjs";
import {publishProjection} from "./publish.mjs";
import {TRACKER_KEY,APPEND_KEY} from "./logic.mjs";
const stamp=Date.parse("2026-12-19T04:00:00Z");
const records=Array.from({length:30},(_,i)=>({id:"fixture-"+i,sport:"축구",league:"J1",home:"H"+i,away:"A"+i,startMs:stamp,capturedAt:stamp-60000,decision:"PASS",verificationStatus:"PENDING",marketResults:[{key:"M",market:"승무패",pick:"승",probability:55,odds:1.9}]}));
const state=rows=>({schema:"wisetoto-auto-v1",localStorage:{[TRACKER_KEY]:JSON.stringify(rows)},meta:{lastRunAt:stamp}});
const full=state(records),old=state(records.slice(0,29)),pub=publishProjection(full);
const artifact=(id,created_at,extra={})=>({id,created_at,name:ARTIFACT_NAME,expired:false,workflow_run:{id:id+1,head_branch:"main",repository_id:1,head_repository_id:1},...extra});
// Actual incident ordering: older artifact has a larger numeric ID than newer one.
const older=artifact(17287410888,"2026-12-19T02:40:21Z"),newer=artifact(17287326720,"2026-12-19T02:49:43Z");

test("rank by creation time, not API position or numeric artifact ID",()=>{
 const pr=artifact(999,"2026-12-19T03:00:00Z",{workflow_run:{id:1000,head_branch:"fix/test"}});
 const fork=artifact(998,"2026-12-19T03:01:00Z",{workflow_run:{id:1000,head_branch:"main",repository_id:1,head_repository_id:2}});
 const expired=artifact(997,"2026-12-19T03:02:00Z",{expired:true});
 assert.deepEqual(rankTrackerArtifacts([older,pr,expired,newer,fork,older]).map(a=>a.id),[newer.id,older.id]);
});
test("incident replay selects 30/30 complete artifact on first attempt without changing original private rows",async()=>{
 const before=JSON.stringify(full),read=[];
 const result=await chooseTrackerArchive([older,newer],pub,async a=>{read.push(a.id);return a.id===newer.id?full:old;});
 assert.equal(result.diagnostics.ok,true);assert.equal(result.diagnostics.artifactId,newer.id);
 assert.equal(result.diagnostics.restoredCount,30);assert.equal(result.diagnostics.missing,0);
 assert.deepEqual(read,[newer.id]);assert.equal(JSON.stringify(result.raw),before);assert.equal(JSON.stringify(full),before);
});
test("fall back past a newer corrupt or incomplete artifact, never install partial state",async()=>{
 const corrupt=artifact(2,"2026-12-19T03:20:00Z"),partial=artifact(3,"2026-12-19T03:10:00Z");
 const result=await chooseTrackerArchive([newer,partial,corrupt],pub,async a=>{
  if(a.id===corrupt.id)throw Error("bad zip");return a.id===partial.id?old:full;
 });
 assert.equal(result.diagnostics.artifactId,newer.id);
 assert.deepEqual(result.diagnostics.attempts.map(x=>x.status),["ARCHIVE_READ_OR_SCHEMA_FAILED","TRACKER_RESTORE_UNCONFIRMED","TRACKER_RESTORE_CONFIRMED"]);
 assert.equal(result.diagnostics.attempts[1].missing,1);
});
test("same 30 IDs with altered original probability, kickoff or market are not a valid backup",async()=>{
 const mutated=structuredClone(records);mutated[1].marketResults[0].probability=99;mutated[2].capturedAt=stamp-4000;mutated[3].marketResults[0].odds=3.1;
 const bad=state(mutated);const result=await chooseTrackerArchive([newer,older],pub,async a=>a.id===newer.id?bad:full);
 assert.equal(result.diagnostics.attempts[0].missing,0);assert.equal(result.diagnostics.attempts[0].frozenMismatch,3);
 assert.equal(result.diagnostics.artifactId,older.id);
});
test("duplicate IDs, malformed auxiliary stores and unavailable public ledger fail closed",async()=>{
 const dup=state([...records,records[0]]),broken=structuredClone(full);broken.localStorage[APPEND_KEY]="not-json";
 const result=await chooseTrackerArchive([newer,older],pub,async a=>a.id===newer.id?dup:broken);
 assert.equal(result.raw,null);assert.equal(result.diagnostics.ok,false);assert.equal(result.diagnostics.status,"NO_COMPLETE_TRACKER_ARCHIVE");
 const unavailable=await chooseTrackerArchive([newer],null,()=>{throw Error("must not download");});
 assert.equal(unavailable.raw,null);assert.equal(unavailable.diagnostics.status,"PUBLIC_HISTORY_UNAVAILABLE");
 assert.equal(assessTrackerRestore(full,{...pub,records:[null]}).ok,false);
});
test("candidate limit is respected and unmatched public locks are never reconstructed",async()=>{
 const result=await chooseTrackerArchive([newer,older],pub,async ()=>old,{limit:1});
 assert.equal(result.raw,null);assert.equal(result.diagnostics.attempts.length,1);assert.equal(result.diagnostics.attempts[0].missing,1);
});
