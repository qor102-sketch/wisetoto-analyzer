import test from "node:test";
import assert from "node:assert/strict";
import {parseSummary,priorPlayerFeatures} from "./player-identity-minutes.mjs";
const D=86400000,t=Date.UTC(2026,11,13),startMs=t-4*D;
const names=s=>Array.from({length:11},(_,i)=>s+i);
const r={sport:"축구",league:"프랑스 리그1",home:"H",away:"A",startMs,verdict:"VERIFIED",verifiedAt:startMs+3*3600000,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalProviderGameId:"123",finalEvidence:"ESPN_SCOREBOARD_FINAL",independentIdentity:[{provider:"ESPN",id:"123",scope:"축구:fra.1",observedAt:startMs-D,evidence:"DIRECT_ESPN_EXACT_IDENTITY"}],lineup:{status:"CONFIRMED",source:"ESPN_MATCH_SUMMARY",gameId:"123",capturedAt:startMs-30*60000,home:names("H"),away:names("A")}};
const p={header:{id:"123",league:{slug:"fra.1"},competitions:[{date:new Date(startMs).toISOString(),status:{type:{completed:true,name:"STATUS_FULL_TIME"}},competitors:[{homeAway:"home",team:{id:"1"},score:"2"},{homeAway:"away",team:{id:"2"},score:"1"}]}]},rosters:["H","A"].map((s,j)=>({team:{id:String(j+1)},roster:names(s).map((n,i)=>({starter:true,athlete:{id:String(100*j+i+10),displayName:n},stats:[{name:"minutes",value:90},{name:"goals",value:0},{name:"assists",value:0}]}))}))};
test("exact event, independent XI, unique ID and explicit minutes only",()=>{
 const a=parseSummary(p,r,t);assert.equal(a.reason,"VERIFIED");assert.equal(a.players.length,22);assert.equal(a.players[0].minutes,90);
 const q=structuredClone(p);q.rosters[0].roster[0].stats=[];assert.equal(parseSummary(q,r,t).players[0].minutes,null);
 q.rosters[0].roster[0].athlete.displayName="wrong";assert.equal(parseSummary(q,r,t).reason,"STARTER_NAME_MISMATCH");
 assert.equal(parseSummary(p,{...r,final:{homeScore:0,awayScore:0}},t).reason,"SCORE_MISMATCH");
});
test("observed date is mandatory and no assumed historical availability",()=>{
 const a=parseSummary(p,r,t);assert.equal(priorPlayerFeatures([a],"1",t-1).matches,0);assert.equal(priorPlayerFeatures([a],"1",t).players[0].minutes,90);
 assert.equal(priorPlayerFeatures([a,a],"1",t),null);
});
