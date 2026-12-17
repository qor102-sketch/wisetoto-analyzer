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
