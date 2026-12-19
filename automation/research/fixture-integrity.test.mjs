import test from "node:test";
import assert from "node:assert/strict";
import {auditDirect,same,directLeague,retainedIdentity,identityAudit,normalizeDirect,matchDirect,applyIdentityAndFinalPlan} from "./fixture-integrity.mjs";
import {mergeProviderFinal,settlement} from "./collect-first.mjs";
import {indexHistory} from "./coverage-shadow.mjs";
const H=3600000,t=Date.parse("2026-11-15T19:45:00Z"),at=t+30*H;
const row={key:"a",sport:"축구",league:"UEFA 네이션스리그",home:"프랑스",away:"튀르키예",startMs:t,firstSeenAt:t-2*H,fixtureId:null,verdict:"PENDING",odds:[]};
const event={id:"123",date:new Date(t).toISOString(),statusName:"STATUS_FULL_TIME",completed:true,competitors:[{homeAway:"home",name:"France",teamId:"1",score:"2"},{homeAway:"away",name:"Türkiye",teamId:"2",score:"1"}]};
test("exact source competition, both teams, orientation and time required",()=>{
 assert.equal(directLeague(row),"uefa.nations");
 assert.equal(directLeague({...row,league:"여자축구 국제친선경기"}),"fifa.friendly.w");
 assert.equal(same("한국_여자","South Korea","fifa.friendly.w","1"),true);
 assert.equal(same("한국","South Korea","fifa.friendly.w","1"),false);
 assert.equal(directLeague({...row,sport:"농구"}),null);
 const x=matchDirect(row,[event],at);assert.equal(x.identity.id,"123");assert.equal(x.final.ok,true);
 assert.equal(matchDirect({...row,home:"독일"},[event],at).identity,undefined);
 assert.equal(matchDirect({...row,startMs:t+3*H},[event],at).identity,undefined);
 assert.equal(matchDirect(row,[event,{...event,id:"124"}],at).reason,"AMBIGUOUS");
 assert.equal(matchDirect(row,[event,{...event,statusName:"STATUS_SCHEDULED"}],at).reason,"CONFLICTING_ID");
 assert.equal(matchDirect(row,[{...event,statusName:"STATUS_FINAL_PEN"}],at).final.ok,false);
 assert.equal(matchDirect(row,[{...event,completed:false}],at).final.ok,false);
});
test("provider payload must explicitly identify competition and two distinct team IDs",()=>{
 const p={leagues:[{slug:"uefa.nations"}],events:[{id:"123",date:event.date,competitions:[{status:{type:{name:"STATUS_FULL_TIME",completed:true}},competitors:event.competitors.map(x=>({homeAway:x.homeAway,score:x.score,team:{id:x.teamId,displayName:x.name}}))}]}]};
 assert.equal(normalizeDirect(p,"uefa.nations").length,1);
 assert.throws(()=>normalizeDirect(p,"fifa.friendly"),/LEAGUE_UNCONFIRMED/);
 p.events[0].competitions[0].competitors[1].team.id="1";
 assert.equal(normalizeDirect(p,"uefa.nations").length,0);
});
test("retained source IDs are not SportsAPI IDs; duplicate source keys are quarantined",()=>{
 const old={...row,verdict:"VERIFIED",final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"ESPN_SCOREBOARD_FINAL",finalProviderGameId:"123",verifiedAt:at};
 assert.equal(retainedIdentity(old,at)[0].provider,"ESPN");
 assert.equal(retainedIdentity(old,at-1).length,0);
 const p={key:"b",...matchDirect({...row,key:"b"},[event],at)};
 const s={records:[old,{...row,key:"b",startMs:t+15*60000}]};
 const x=applyIdentityAndFinalPlan(s,[p],at,mergeProviderFinal);
 assert.equal(x.settled,0);assert.equal(x.after.quarantinedRows,2);
 assert.equal(x.state.records[1].fixtureId,null);assert.deepEqual(x.state.records[0],old);
 assert.equal(identityAudit(x.state.records,at).blocked.size,2);
 const good=applyIdentityAndFinalPlan({records:[row]},[{key:"a",...matchDirect(row,[event],at)}],at,mergeProviderFinal);
 assert.equal(good.settled,1);assert.equal(good.state.records[0].fixtureId,null);
 assert.equal(good.state.records[0].finalProviderGameId,"123");
});

test("new feature history quarantines duplicate IDs; old verified rows remain untouched",()=>{
 const verified={...row,verdict:"VERIFIED",final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"ESPN_SCOREBOARD_FINAL",finalProviderGameId:"123",verifiedAt:at};
 const twin={...verified,key:"b",startMs:t+15*60000};
 const before=structuredClone([verified,twin]);
 assert.equal(indexHistory([verified,twin],at+H).leagues.size,0);
 assert.deepEqual([verified,twin],before);
 const state={sportFocus:{version:1},records:[verified,{...row,key:"b",startMs:t+15*60000}]};
 const result=mergeProviderFinal(state,"b",{ok:true,finalConfirmed:true,source:"ESPN",sourceEvidence:"ESPN_SCOREBOARD_FINAL",gameId:"123",result:{homeScore:2,awayScore:1}},at+H);
 assert.equal(result.records[1].verdict,"PENDING");
 assert.equal(result.records[1].checkReason,"INDEPENDENT_SOURCE_ID_COLLISION");
 assert.deepEqual(result.records[0],verified);
});
test("official JLeague lineup detail and final ID namespaces never conflict",()=>{
 const r={...row,league:"일본 J2리그",verdict:"VERIFIED",verifiedAt:at,resultSource:"JLEAGUE",finalEvidence:"JLEAGUE_OFFICIAL_J2_FULL_TIME",finalProviderGameId:"123456",lineup:{status:"CONFIRMED",source:"JLEAGUE_OFFICIAL_STARTING_XI",gameId:"j2/2026/111501",capturedAt:t-H}};
 assert.equal(identityAudit([r],at).summary.conflictingRows,0);
 assert.equal(retainedIdentity(r,at).length,2);
});

test("source-backed alias requires competition and exact provider team ID",()=>{
 assert.equal(same("스포르팅CP","Sporting CP","uefa.champions","2250"),true);
 assert.equal(same("스포르팅CP","Sporting CP","uefa.champions","999"),false);
 assert.equal(same("스포르팅CP","Sporting CP","uefa.europa","2250"),false);
});
test("adjacent date queries are discovery only, live budget stays bounded",async()=>{
 const calls=[];
 const f=async(url)=>{calls.push(url);return {ok:true,json:async()=>({leagues:[{slug:"uefa.nations"}],events:[]})};};
 const s={records:[{...row,independentAuditPhase:1}]};
 await auditDirect(s,at,{fetchFn:f,maxGroups:4,live:true});assert.equal(calls.length,1);assert.ok(calls[0].includes("dates=20261114"));
 calls.length=0;await auditDirect(s,at,{fetchFn:f,maxGroups:4});assert.equal(calls.length,3);assert.ok(calls.some(x=>x.includes("20261116")));
});

test("same league/team near kickoff with distinct IDs or no ID is held without rewriting rows",()=>{
 const a={...row,fixtureId:111}, b={...row,key:"b",fixtureId:222,startMs:t+15*60000};
 const before=structuredClone([a,b]);
 const audit=identityAudit([a,b],at);
 assert.deepEqual([...audit.blocked].sort(),["a","b"]);
 assert.equal(audit.summary.duplicateGroups,0);assert.equal(audit.summary.newScheduleQuarantinedRows,2);
 assert.equal(audit.summary.scheduleVariantPairs,1);assert.deepEqual([a,b],before);
 assert.equal(identityAudit([a,{...b,fixtureId:null}],at).blocked.size,2);
 assert.equal(identityAudit([a,{...b,league:"프랑스 리그1"}],at).blocked.size,0);
 assert.equal(identityAudit([a,{...b,home:b.away,away:b.home}],at).blocked.size,0);
 assert.equal(identityAudit([a,{...b,startMs:t+121*60000}],at).blocked.size,0);
 assert.equal(identityAudit([a,{...b,firstSeenAt:at+1}],at).blocked.size,0);
 assert.equal(identityAudit([a,{...a}],at).summary.duplicateLedgerKeys,1);
 const x=mergeProviderFinal({sportFocus:{version:1},records:[a,b]},"b",{ok:true,finalConfirmed:true,source:"ESPN",sourceEvidence:"ESPN_SCOREBOARD_FINAL",gameId:"999",result:{homeScore:2,awayScore:1}},at);
 assert.equal(x.records[1].verdict,"PENDING");
});
