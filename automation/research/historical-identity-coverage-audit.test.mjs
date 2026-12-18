import test from "node:test";
import assert from "node:assert/strict";
import {classifyResearchCoverage,investigateHistoricalGaps} from "./historical-identity-coverage-audit.mjs";
const start=1797451200000,now=start+6*3600000,base={sport:"축구",league:"이탈리아 FA컵",home:"SSC나폴리",away:"ACF피오렌티나",startMs:start,firstSeenAt:start-3600000,verifiedAt:now-1,verdict:"VERIFIED",resultSource:"NAVER",finalEvidence:"NAVER_SCHEDULE_FINAL",final:{homeScore:2,awayScore:1}};
const row=(key,extra={})=>({...base,key,...extra});
const shot=(win)=>["win","draw","lose"].map((side,n)=>({market:"축구 승무패",side,odds:[win,4,6][n]}));
const t=start-1800000,id="401912251";
const proof={provider:"ESPN",id,scope:"축구:ita.coppa_italia",observedAt:start-3600000,evidence:"DIRECT_ESPN_EXACT_IDENTITY",sourceKickoffAt:start};
const competitors=[{homeAway:"home",team:{id:"1",displayName:"Napoli"},score:"2",linescores:[{period:1,value:1},{period:2,value:1}]},{homeAway:"away",team:{id:"2",displayName:"Fiorentina"},score:"1",linescores:[{period:1,value:0},{period:2,value:1}]}];
const competition={id,date:new Date(start).toISOString(),status:{type:{name:"STATUS_FULL_TIME",completed:true}},competitors};
const scoreboard={leagues:[{slug:"ita.coppa_italia"}],events:[{id,date:competition.date,competitions:[competition]}]};
const summary={header:{id,competitions:[competition]}};
const fetchFn=async url=>({ok:true,json:async()=>url.includes("scoreboard")?scoreboard:summary});
test("missing study is classified without generating a historical prediction",()=>{
 const rows=[row("one",{odds:shot(1.02),latestOdds:shot(1.02),firstOddsAt:t,latestOddsAt:t}),row("two",{startMs:start+60000,odds:[],latestOdds:[]}),row("three",{startMs:start+120000,odds:shot(1.65),latestOdds:shot(1.65),firstOddsAt:t,latestOddsAt:t}),row("four",{startMs:start+180000,odds:[{market:"축구 핸디캡",side:"win",odds:2}],latestOdds:[],firstOddsAt:t})];
 const q=classifyResearchCoverage({records:rows},{fixtures:[],archivedFixtures:0},now);
 assert.deepEqual(q.summary,{EXCLUDED_EXISTING_ODDS_GUARD:1,NO_RETAINED_PREGAME_ODDS:1,PREGAME_EVIDENCE_REVIEW_REQUIRED:1,NO_ORDINARY_1X2:1});
 assert.ok(q.gaps.every(x=>!x.canBackfillPrediction&&!x.canTrain));
 assert.equal(classifyResearchCoverage({records:[rows[0]]},{fixtures:[],archivedFixtures:1},now).gaps[0].status,"ARCHIVE_LOOKUP_REQUIRED");
});
test("direct unique identity and independently matched 90-minute result yield a proposal only",async()=>{
 const ledger={records:[row("cup")]},research={fixtures:[]},before=JSON.stringify([ledger,research]);
 const q=await investigateHistoricalGaps(ledger,research,now,{fetchFn});
 assert.equal(q.discovery[0].status,"IDENTITY_RECOVERY_CANDIDATE");assert.equal(q.discovery[0].identity.id,id);assert.equal(q.discovery[0].requiresSeparateApproval,true);
 assert.deepEqual(q.requests,{scoreboard:3,summary:1});assert.equal(q.actualLedgerWrites,0);assert.equal(JSON.stringify([ledger,research]),before);
});
test("shared ESPN ID remains quarantined even when one kickoff exactly matches",async()=>{
 const ledger={records:[row("a",{independentIdentity:[proof]}),row("b",{independentIdentity:[proof],startMs:start+15*60000})]};
 const q=await investigateHistoricalGaps(ledger,{fixtures:[]},now,{fetchFn});
 assert.equal(q.duplicateGroups,1);assert.equal(q.collisions[0].status,"DUPLICATE_SOURCE_ID_HOLD");assert.equal(q.collisions[0].automaticResolution,false);assert.equal(q.collisions[0].checks[0].kickoffDeltaMinutes,0);assert.equal(q.discovery.length,0);
});
test("mismatched final or existing other owner prevents recovery candidate",async()=>{
 const q=await investigateHistoricalGaps({records:[row("cup",{final:{homeScore:0,awayScore:0}})]},{fixtures:[]},now,{fetchFn});
 assert.equal(q.discovery[0].status,"MISMATCH");
 const d=await investigateHistoricalGaps({records:[row("cup"),row("different",{home:"다른 팀",independentIdentity:[proof]})]},{fixtures:[]},now,{fetchFn});
 assert.equal(d.discovery[0].status,"SOURCE_ID_ALREADY_ASSOCIATED");
});
test("rate limit stops additional provider requests",async()=>{
 let calls=0;const q=await investigateHistoricalGaps({records:[row("cup")]},{fixtures:[]},now,{fetchFn:async()=>{calls++;return {ok:false,status:429}}});
 assert.equal(calls,1);assert.equal(q.haltReason,"SOURCE_THROTTLED_OR_DENIED");assert.equal(q.actualResearchWrites,0);
});
test("legacy external pass is separate from cup review and is fail closed",async()=>{
 const {auditLegacyExternal}=await import("./historical-identity-coverage-audit.mjs");
 const legacy=row("legacy",{league:"스페인 라리가",home:"FC바르셀로나",away:"레알마드리드",independentIdentity:[{...proof,scope:"축구:esp.1"}]});
 // Wrong source team correspondence cannot certify the persisted final.
 const q=await auditLegacyExternal({records:[legacy,row("cup")]},now,{fetchFn,pauseMs:0});
 assert.equal(q.legacyRows,1);assert.equal(q.eligible,1);assert.equal(q.queried,1);assert.equal(q.summary.TEAM_MISMATCH,1);assert.equal(q.actualLedgerWrites,0);
 const d=await auditLegacyExternal({records:[legacy]},now,{fetchFn:async()=>({ok:false,status:429}),pauseMs:0});assert.equal(d.haltReason,"SOURCE_THROTTLED_OR_DENIED");
});
