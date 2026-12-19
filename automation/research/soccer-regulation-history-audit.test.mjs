import test from "node:test";
import assert from "node:assert/strict";
import {inspectSummary,auditRegulation} from "./soccer-regulation-history-audit.mjs";
const start=1797451200000,now=start+6*3600000;
const i={provider:"ESPN",id:"401912251",scope:"축구:ita.coppa_italia",observedAt:start-3600000,evidence:"DIRECT_ESPN_EXACT_IDENTITY",sourceKickoffAt:start};
const r={key:"cup",sport:"축구",league:"이탈리아 FA컵",home:"SSC나폴리",away:"ACF피오렌티나",startMs:start,verdict:"VERIFIED",verifiedAt:now-1,resultSource:"ESPN",finalProviderGameId:i.id,finalEvidence:"ESPN_SCOREBOARD_FINAL",final:{homeScore:2,awayScore:1},independentIdentity:[i]};
const payload=(status="STATUS_FINAL_AET",periods=[[0,1,1],[1,0,0]])=>({header:{id:i.id,competitions:[{id:i.id,date:new Date(start).toISOString(),status:{type:{name:status,completed:true}},competitors:["home","away"].map((s,j)=>({homeAway:s,team:{id:String(j+1),displayName:j?"Fiorentina":"Napoli"},score:String(2-j),linescores:periods[j].map((value,k)=>({period:k+1,value}))}))}]}});
test("detect AET winner mistakenly graded as regulation winner, never invent missing 90-minute score",()=>{
 const q=inspectSummary(payload(),r,i,now);
 assert.equal(q.status,"MISMATCH");assert.equal(q.changedOutcome,true);assert.deepEqual(q.regulation,{homeScore:1,awayScore:1});
 assert.equal(inspectSummary(payload("STATUS_FINAL_PEN",[[],[]]),r,i,now).status,"REGULATION_UNCONFIRMED");
 assert.equal(inspectSummary(payload("STATUS_FULL_TIME",[[1,1],[0,1]]),r,i,now).status,"MATCH");
});
test("audit is read-only and excludes identity conflicts from direct query",async()=>{
 const ledger={records:[r]},research={fixtures:{cup:{id:"cup",truth:{winner:"win"}}}},before=JSON.stringify([ledger,research]);
 const q=await auditRegulation(ledger,research,now,{fetchFn:async()=>({ok:true,json:async()=>payload()})});
 assert.equal(q.summary.MISMATCH,1);assert.equal(q.actualLedgerWrites,0);assert.equal(JSON.stringify([ledger,research]),before);
 const dup=await auditRegulation({records:[r,{...r,key:"dup"}]},research,now,{fetchFn:()=>{throw Error("no request")}});
 assert.equal(dup.queried,0);
});

test("canonical join checks research truth and verified evaluations; ambiguity fails closed",async()=>{
 const f={sport:r.sport,home:r.home,away:r.away,league:r.league,startMs:r.startMs,truth:{winner:"draw"},unifiedEvaluation:{status:"VERIFIED",winner:"win"},marketDrawEvaluation:{status:"PENDING",winner:"draw"},poisson120Evaluation:{status:"VERIFIED",y:"win"}};
 const q=await auditRegulation({records:[r]},{fixtures:{differentKey:f}},now,{limit:0});
 assert.deepEqual(q.researchJoin,{MATCHED:1});assert.equal(q.researchEvaluation.truth.mismatch,1);assert.equal(q.researchEvaluation.unifiedEvaluation.mismatch,0);assert.equal(q.researchEvaluation.poisson120Evaluation.checked,1);assert.equal(q.researchEvaluation.marketDrawEvaluation,undefined);
 const d=await auditRegulation({records:[r]},{fixtures:{a:f,b:{...f}}},now,{limit:0});
 assert.deepEqual(d.researchJoin,{AMBIGUOUS_OR_INVALID:1});assert.equal(d.researchTruthMismatch.length,0);
});
test("risk coverage includes league cups, MLS playoffs and explicit Japanese 90-minute markers",async()=>{
 const rows=[{...r,key:"mls",league:"MLS"},{...r,key:"conference",league:"UEFA 컨퍼런스리그"},{...r,key:"nations",league:"UEFA 네이션스리그"},{...r,key:"jp",league:"일본 리그컵",finalEvidence:"JLEAGUE_CUP_OFFICIAL_90MIN_FINAL"}];
 const q=await auditRegulation({records:rows},{},now,{limit:0});
 assert.equal(q.risk.CUP_REGULATION_REVIEW,3);assert.equal(q.risk.EXPLICIT_REGULATION_EVIDENCE,1);
});
test("throttle stops new requests, and deadline leaves eligible records unqueried",async()=>{
 const rows=Array.from({length:6},(_,j)=>({...r,key:"cup"+j,home:"Distinct home "+j,startMs:start+j*60000,independentIdentity:[{...i,id:String(401912251+j),sourceKickoffAt:start+j*60000}],finalProviderGameId:String(401912251+j)}));
 let calls=0;
 const q=await auditRegulation({records:rows},{},now,{fetchFn:async()=>{calls++;return {ok:false,status:429}},pauseMs:0});
 assert.equal(calls,4);assert.equal(q.haltReason,"SOURCE_THROTTLED_OR_DENIED");assert.equal(q.unqueriedEligible,2);
 const d=await auditRegulation({records:rows},{},now,{fetchFn:async()=>{throw Error("unexpected")},deadlineMs:0});
 assert.equal(d.queried,0);assert.equal(d.haltReason,"DEADLINE");
});
test("completed status alone is insufficient, and invalid stored score is not a mismatch",()=>{
 assert.equal(inspectSummary(payload("STATUS_COMPLETED"),r,i,now).status,"FINAL_UNCONFIRMED");
 assert.equal(inspectSummary(payload(),{...r,final:{homeScore:null,awayScore:1}},i,now).status,"STORED_SCORE_INVALID");
});
