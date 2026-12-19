import test from "node:test";
import assert from "node:assert/strict";
import {auditOfficialLeagueHistory,compareOfficialFinal} from "./official-league-history-audit.mjs";
import {parseJleagueJ2Final} from "./jleague-j2-final.mjs";
import {parseOfficialKLeagueFinal} from "./kleague-official-final.mjs";
const T=Date.parse("2026-11-03T05:00:00Z"),M=60000,N=T+6*3600000;
const j=(key,extra={})=>({key,sport:"축구",league:"일본 J2리그",home:"카탈레 도야마",away:"베갈타 센다이",startMs:T,firstSeenAt:T-60*M,verifiedAt:N-1,verdict:"VERIFIED",resultSource:"JLEAGUE",finalProviderGameId:"2026/110307",finalEvidence:"JLEAGUE_OFFICIAL_J2_FULL_TIME",final:{homeScore:1,awayScore:0},...extra});
const k=(key,extra={})=>({key,sport:"축구",league:"K리그1",home:"포항",away:"제주",startMs:T,firstSeenAt:T-60*M,verifiedAt:N-1,verdict:"VERIFIED",resultSource:"KLEAGUE",finalProviderGameId:"2026/1/1/201",finalEvidence:"KLEAGUE_OFFICIAL_FE_Y_MATCH",final:{homeScore:1,awayScore:1},...extra});
const card=(extra={})=>({id:"2026110307",state:"game-over",detailHref:"/match/j2/2026/110307",time:"14:00",homeTeam:{fullName:"Kataller Toyama",score:1},awayTeam:{fullName:"Vegalta Sendai",score:0},...extra});
const html=(cards=[card()],day="2026-11-03")=>'<html><script>self.__next_f.push([1,'+JSON.stringify('"matchDate":"$D'+day+'T00:00:00.000Z","matches":'+JSON.stringify(cards))+'])</script></html>';
const game=(extra={})=>({year:2026,leagueId:1,meetSeq:1,gameId:201,gameDate:"2026.11.03",gameTime:"14:00",homeTeamName:"POHANG",awayTeamName:"JEJU",gameStatus:"FE",endYn:"Y",homeGoal:1,awayGoal:1,...extra});
const payload=(games=[game()])=>({data:{scheduleList:games}});
const fixture=r=>({sport:r.sport,league:r.league,home:r.home,away:r.away,startMs:r.startMs,truth:{winner:"win"},unifiedEvaluation:{status:"VERIFIED",winner:"win"}});
const fetchFn=async url=>({ok:true,status:200,text:async()=>html(),json:async()=>payload()});
test("source replays compare both scores, original ID and research truth without writes",async()=>{
 const jr=j("j"),kr=k("k"),ledger={records:[jr,kr]},research={fixtures:[fixture(jr),{...fixture(kr),truth:{winner:"draw"},unifiedEvaluation:{status:"VERIFIED",winner:"win"}}]},before=JSON.stringify([ledger,research]);
 const q=await auditOfficialLeagueHistory(ledger,research,N,{fetchFn,pauseMs:0});
 assert.deepEqual(q.summary,{MATCH:2});assert.deepEqual(q.requests,{JLEAGUE:1,KLEAGUE:1});
 assert.equal(q.researchSummary.truth_CHECKED,2);assert.equal(q.researchMismatches.length,1);assert.equal(q.researchMismatches[0].key,"k");
 assert.equal(q.actualLedgerWrites,0);assert.equal(JSON.stringify([ledger,research]),before);
});
test("same score with different ID or source basis is never certified; real score mismatch reported",()=>{
 const r=j("j"),p=parseJleagueJ2Final(html(),r,{now:N}),owners=new Map();
 assert.equal(compareOfficialFinal({...r,finalProviderGameId:"2026/110308"},p,owners).status,"SOURCE_ID_MISMATCH");
 assert.equal(compareOfficialFinal({...r,resultSource:"NAVER"},p,owners).status,"STORED_SOURCE_BASIS_MISMATCH");
 const q=compareOfficialFinal({...r,final:{homeScore:0,awayScore:1}},p,owners);assert.equal(q.status,"MISMATCH");assert.equal(q.changedOutcome,true);
 assert.equal(compareOfficialFinal({...r,final:{homeScore:null,awayScore:0}},p,owners).status,"STORED_SCORE_INVALID");
});
test("pending J2 time shift diagnoses official kickoff but refuses retrospective correction",async()=>{
 const r=j("pending",{verdict:"PENDING",final:null,finalProviderGameId:null,resultSource:null,verifiedAt:null});
 const q=await auditOfficialLeagueHistory({records:[r]},{fixtures:[]},N,{pauseMs:0,fetchFn:async()=>({ok:true,status:200,text:async()=>html([card({time:"15:00"})])})});
 assert.equal(q.pending[0].status,"SOURCE_UNCONFIRMED");assert.equal(q.pending[0].scheduleStatus,"OFFICIAL_SCHEDULE_DIFFERENCE");assert.equal(q.pending[0].scheduleCandidates[0].deltaMinutes,60);assert.equal(q.pending[0].canAutoSettle,false);
});
test("source identity collision blocks pending candidate and preserves prior verified match",async()=>{
 const r=j("j"),p=j("pending",{startMs:T+5*M,verdict:"PENDING",final:null,verifiedAt:null,resultSource:null,finalProviderGameId:null});
 const q=await auditOfficialLeagueHistory({records:[r,p]},{fixtures:[]},N,{fetchFn,pauseMs:0});
 assert.deepEqual(q.summary,{LEDGER_IDENTITY_CONFLICT:1});assert.equal(q.pending[0].status,"LEDGER_IDENTITY_CONFLICT");assert.equal(q.requests.JLEAGUE,0);assert.equal(r.verdict,"VERIFIED");assert.deepEqual(r.final,{homeScore:1,awayScore:0});
});
test("provider 429 halts only its new requests; other league is still independently checked",async()=>{
 const q=await auditOfficialLeagueHistory({records:[j("j"),j("j2",{startMs:T+24*3600000,finalProviderGameId:"2026/110407"}),k("k")]},{fixtures:[]},N+48*3600000,{pauseMs:0,fetchFn:async(url)=>url.includes("jleague.jp")?{ok:false,status:429}:{ok:true,status:200,json:async()=>payload()}});
 assert.deepEqual(q.requests,{JLEAGUE:1,KLEAGUE:1});assert.equal(q.halt.JLEAGUE,"HTTP_429");assert.deepEqual(q.summary,{SOURCE_UNCONFIRMED:2,MATCH:1});
});
test("official parsers reject coercion, invalid source IDs and non-finite fixture clocks",()=>{
 for(const score of [true,false,[],{},'1e0','0x1',' 1 ']){
  assert.equal(parseJleagueJ2Final(html([card({homeTeam:{fullName:"Kataller Toyama",score}})]),j("j"),{now:N}).ok,false);
  assert.equal(parseOfficialKLeagueFinal(payload([game({homeGoal:score})]),k("k"),{now:N}).ok,false);
 }
 for(const bad of [true,[],{},'1e0','0x1',' 1 '])assert.equal(parseOfficialKLeagueFinal(payload([game({gameId:bad})]),k("k"),{now:N}).ok,false);
 assert.equal(parseJleagueJ2Final(html([card({time:"24:00"})]),j("j"),{now:N}).ok,false);
 assert.equal(parseJleagueJ2Final(html(),j("j",{startMs:NaN}),{now:N}).ok,false);
 assert.equal(parseOfficialKLeagueFinal(payload(),k("k",{startMs:NaN}),{now:N}).ok,false);
});
test("only a retained pre-kickoff J2 lineup ID permits an exact detail diagnostic",async()=>{
 const {retainedJ2DetailUrl}=await import("./official-league-history-audit.mjs");
 const r=j("pending",{verdict:"PENDING",final:null,finalProviderGameId:null,resultSource:null,verifiedAt:null,lineup:{status:"CONFIRMED",source:"JLEAGUE_OFFICIAL_STARTING_XI",capturedAt:T-30*M,gameId:"j2/2026/110307"}});
 assert.equal(retainedJ2DetailUrl(r,N),"https://www.jleague.jp/en/match/j2/2026/110307/");
 assert.equal(retainedJ2DetailUrl({...r,lineup:{...r.lineup,capturedAt:T+1}},N),null);
 assert.equal(retainedJ2DetailUrl({...r,lineup:{...r.lineup,gameId:"j2/2026/110407"}},N),null);
 assert.equal(retainedJ2DetailUrl({...r,lineup:{...r.lineup,gameId:"../evil"}},N),null);
 const q=await auditOfficialLeagueHistory({records:[r]},{fixtures:[]},N,{pauseMs:0,fetchFn:async url=>({ok:true,status:200,text:async()=>url.includes("/match/j2/2026/110307/")?"<html><title>Official test details</title><body>"+("Match information ".repeat(20))+"Full Time 1-0</body></html>":html([])})});
 assert.equal(q.pending[0].retainedDetail.status,"DETAIL_READ_REVIEW_REQUIRED");assert.equal(q.pending[0].retainedDetail.diagnosticOnly,true);assert.equal(q.pending[0].canAutoSettle,false);
});
test("generic loading detail cannot prove a result; Japanese route is bounded to same ID",async()=>{
 const r=j("pending",{verdict:"PENDING",final:null,finalProviderGameId:null,resultSource:null,verifiedAt:null,lineup:{status:"CONFIRMED",source:"JLEAGUE_OFFICIAL_STARTING_XI",capturedAt:T-30*M,gameId:"j2/2026/110307"}});
 const seen=[];
 const q=await auditOfficialLeagueHistory({records:[r]},{fixtures:[]},N,{pauseMs:0,fetchFn:async url=>{seen.push(url);return {ok:true,status:200,text:async()=>url.includes("/en/match/")?"<html><title>Official portal</title><body>"+("Loading ".repeat(50))+"</body></html>":url.includes("/match/j2/2026/110307/")?"<html><title>Official Japan test detail</title><body>"+("fixture ".repeat(30))+"試合終了 1-0</body></html>":html([])};}});
 assert.equal(q.pending[0].retainedDetail.status,"DETAIL_LOADING_OR_UNCONFIRMED");
 assert.equal(q.pending[0].retainedDetail.headerExcerpt,undefined);
 assert.equal(q.pending[0].retainedDetailJapanese.status,"DETAIL_READ_REVIEW_REQUIRED");assert.equal(q.pending[0].canAutoSettle,false);
 assert.ok(seen.includes("https://www.jleague.jp/match/j2/2026/110307/"));
});
