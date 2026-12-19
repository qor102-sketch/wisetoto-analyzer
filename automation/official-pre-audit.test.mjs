import test from "node:test";
import assert from "node:assert/strict";
import {officialPreGate as rawGate,auditSelectedLocks,finishOfficialPre,assessTrackerRestore} from "./official-pre-audit.mjs";
import {preserveFrozenRecords,TRACKER_KEY} from "./logic.mjs";
import {summarizeRecord} from "./publish.mjs";
const M=60000,now=Date.parse("2026-12-19T01:49:00Z"),start=now+50*M,health={sourceOk:true,eligibleForPregame:4};
const rows=Array.from({length:45},(_,j)=>({key:"k"+j,sport:"축구",league:"잉글랜드 프리미어리그",home:"H"+j,away:"A"+j,startMs:now-4*60*M,firstSeenAt:now-7*60*M,pregameCapturedAt:now-5*60*M,verifiedAt:now-60*M,verdict:"VERIFIED",final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"ESPN_SCOREBOARD_FINAL",finalProviderGameId:String(1000+j)}));
const officialPreGate=(l,h,t,o={})=>rawGate(l,h,t,{trackerIntegrity:{ok:true,status:"TRACKER_RESTORE_CONFIRMED"},...o});
const ledger={schema:"wisetoto-collect-first-v1",records:rows};
test("enough genuine results do not override independent permission; result-only verification stays independent",()=>{
 const blocked=officialPreGate(ledger,health,now);
 assert.equal(blocked.verified,45);assert.equal(blocked.status,"RESTART_APPROVAL_REQUIRED");assert.equal(blocked.browserNeeded,false);
 assert.equal(officialPreGate(ledger,health,now,{verifyDue:true}).browserNeeded,true);
 const ready=officialPreGate(ledger,health,now,{restartApproved:true});
 assert.equal(ready.status,"READY_TO_RUN");assert.equal(ready.browserNeeded,true);
 assert.equal(officialPreGate(ledger,{...health,sourceOk:false},now,{restartApproved:true}).status,"SOURCE_UNAVAILABLE");
 assert.equal(officialPreGate(ledger,{...health,eligibleForPregame:0},now,{restartApproved:true}).status,"NO_DUE_GAMES");
 assert.equal(officialPreGate(null,health,now,{restartApproved:true}).predictionReady,false);
});
test("floor rejects duplicate identity, future and result-only or unproven results",()=>{
 const modified=structuredClone(rows.slice(0,42));modified[0].pregameCapturedAt=null;modified[1].verifiedAt=now+1;
 modified[2].finalEvidence=null;modified[3].finalProviderGameId=modified[4].finalProviderGameId;
 const g=officialPreGate({...ledger,records:modified},health,now,{restartApproved:true});
 assert.equal(g.verified,37);assert.equal(g.status,"INSUFFICIENT_VERIFIED_SAMPLE");
});
const selection={sport:"축구",startMs:start,betmanIdentity:"betman-real-selection"};
const r={...selection,id:"real",home:"provider alias home",away:"provider alias away",capturedAt:now+100,verificationStatus:"PENDING",result:null,decision:"PASS",picks:[],marketResults:[{key:"M",pick:"승",probability:55,odds:1.9}]};
const options={startedAt:now,now:now+M};
test("only exact selected real pregame lock with frozen market; PASS is valid PRE but not a TOP1",()=>{
 assert.deepEqual(auditSelectedLocks([], [r], [selection], options).accepted,[r]);
 assert.deepEqual(auditSelectedLocks([], [r,structuredClone(r)], [selection], options).accepted,[r]);
 for(const bad of [{...r,betmanIdentity:"wrong"},{...r,capturedAt:start},{...r,capturedAt:now-1},{...r,capturedAt:now+2*M},{...r,marketResults:[]},{...r,result:{homeScore:2,awayScore:1}},{...r,verificationStatus:"VERIFIED"}])
  assert.equal(auditSelectedLocks([], [bad], [selection], options).accepted.length,0);
 assert.equal(auditSelectedLocks([], [r], [], options).accepted.length,0);
 assert.equal(auditSelectedLocks([], [r,{...r,id:"other"}],[selection],options).accepted.length,0);
 assert.equal(auditSelectedLocks([r],[{...r,id:"replacement"}],[selection],options).accepted.length,0);
 assert.equal(auditSelectedLocks([], [r,{...r,marketResults:[{key:"M",pick:"패",probability:60,odds:1.9}]}],[selection],options).accepted.length,0);
});
test("public health distinguishes selected, saved and actually published; never declares no-lock analysis success",()=>{
 const g=officialPreGate(ledger,health,now,{restartApproved:true}),run={runnerDue:4,selected:3,savedIds:["a","b"],rejected:0,analysisCompleted:3,analysisFailed:0};
 assert.equal(finishOfficialPre(g,null,"skipped","success",null).status,"PIPELINE_SKIPPED");
 assert.equal(finishOfficialPre(g,run,"failure","success",{records:[{id:"a"},{id:"b"}]}).status,"PRE_INCOMPLETE");
 assert.equal(finishOfficialPre(g,run,"success","success",{records:[{id:"a"}]}).status,"PUBLICATION_NOT_CONFIRMED");
 const final=finishOfficialPre(g,{...run,selected:2},"success","success",{records:[{id:"a"},{id:"b"}]});
 assert.equal(final.status,"PRE_PARTIAL_DEFERRED");assert.equal(final.saved,2);assert.equal(final.published,2);assert.equal(final.deferred,2);assert.equal(final.analysisCoveragePct,50);assert.equal(final.publicationCoveragePct,50);
 assert.equal(finishOfficialPre(g,{...run,runnerDue:2,selected:2},"success","success",{records:[{id:"a"},{id:"b"}]}).status,"PRE_SAVED");
 assert.equal(finishOfficialPre(g,{...run,savedIds:[]},"success","success",{records:[]}).status,"PRE_INCOMPLETE");
 assert.equal(finishOfficialPre(g,{...run,savedIds:[],reason:"BRIDGE_VERSION_UNCONFIRMED"},"failure","success",{records:[]}).status,"BRIDGE_VERSION_UNCONFIRMED");
 assert.equal(Object.hasOwn(final,"savedIds"),false);
});
test("timeout classification remains incomplete and reports unresolved retry eligibility without claiming queue success",()=>{
 const g=officialPreGate(ledger,health,now,{restartApproved:true});
 const run={runnerDue:5,selected:3,savedIds:["real"],rejected:0,analysisCompleted:1,analysisFailed:0,
  watchdog:{reason:"FIXTURE_PROGRESS_TIMEOUT",elapsedMs:200000,idleMs:180000,budgetMs:480000,idleLimitMs:180000,events:[]},
  unresolved:[{retryStatus:"RETRY_ELIGIBLE_AT_FINISH"},{retryStatus:"NEAR_KICKOFF"}]};
 const final=finishOfficialPre(g,run,"failure","success",{records:[{id:"real"}]});
 assert.equal(final.status,"PRE_INCOMPLETE");assert.equal(final.saved,1);assert.equal(final.published,1);
 assert.equal(final.watchdog.reason,"FIXTURE_PROGRESS_TIMEOUT");assert.equal(final.retryEligibleAtFinish,1);
 assert.equal(final.nearKickoffAtFinish,1);assert.equal(final.kickoffPassedAtFinish,0);assert.equal(final.deferred,2);
});
test("lost or malformed raw archive prevents new PRE even when sample and approval pass",()=>{
 const old={...r,id:"old"};
 const publicHistory={schema:"wisetoto-public-history-v1",records:[summarizeRecord(old)]};
 const ok=assessTrackerRestore({localStorage:{[TRACKER_KEY]:JSON.stringify([old])}},publicHistory);
 assert.equal(ok.ok,true);
 const lost=assessTrackerRestore(null,publicHistory);
 assert.equal(lost.ok,false);assert.equal(lost.missing,1);
 assert.equal(officialPreGate(ledger,health,now,{restartApproved:true,trackerIntegrity:lost}).status,"TRACKER_RESTORE_UNCONFIRMED");
 assert.equal(officialPreGate(ledger,health,now,{restartApproved:true,verifyDue:true,trackerIntegrity:lost}).browserNeeded,false);
 assert.equal(assessTrackerRestore({localStorage:{[TRACKER_KEY]:"invalid"}},publicHistory).status,"TRACKER_RESTORE_INVALID");
 assert.equal(assessTrackerRestore(null,null).status,"PUBLIC_HISTORY_UNAVAILABLE");
 const changed={...old,marketResults:[{...old.marketResults[0],odds:2.1}]};
 const mismatch=assessTrackerRestore({localStorage:{[TRACKER_KEY]:JSON.stringify([changed])}},publicHistory);
 assert.equal(mismatch.ok,false);assert.equal(mismatch.missing,0);assert.equal(mismatch.frozenMismatch,1);
});
test("durable frozen tracker no longer drops history at browser 300-row cap",()=>{
 const past=Array.from({length:320},(_,i)=>({...r,id:"old"+i,capturedAt:now-1000-i}));
 const before=structuredClone(past);
 const result=preserveFrozenRecords(past,[r]);
 assert.equal(result.length,321);assert.deepEqual(result.slice(1),before);assert.deepEqual(past,before);
});
