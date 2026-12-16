import test from "node:test";
import assert from "node:assert/strict";
import {regulationSummary,safeApply} from "./independent-recovery.mjs";
const t=Date.UTC(2026,11,12,17),now=t+4*3600000;
const r={key:"r",sport:"축구",league:"FIFA 인터컨티넨탈컵",home:"SE파우메이라스",away:"마멜로디 선다운스",startMs:t,verdict:"PENDING"};
const id={provider:"ESPN",id:"123",scope:"축구:fifa.intercontinental_cup",observedAt:now,evidence:"DIRECT_ESPN_EXACT_IDENTITY"};
const p={header:{id:"123",competitions:[{date:new Date(t).toISOString(),status:{type:{completed:true,name:"STATUS_FINAL_PEN"}},competitors:[{homeAway:"home",team:{id:"1",displayName:"Palmeiras"},linescores:[{period:1,value:0},{period:2,value:0},{period:3,value:1}]},{homeAway:"away",team:{id:"2",displayName:"Mamelodi Sundowns"},linescores:[{period:1,value:0},{period:2,value:0},{period:3,value:1}]}]}]}};
test("explicit regulation halves only, never shootout or ambiguous linescores",()=>{
 const a=regulationSummary(p,r,id,now);assert.deepEqual(a.result,{homeScore:0,awayScore:0});
 const q=structuredClone(p);delete q.header.competitions[0].competitors[0].linescores[0].period;assert.equal(regulationSummary(q,r,id,now),null);
 assert.equal(regulationSummary(p,r,{...id,id:"999"},now),null);
 assert.equal(regulationSummary(p,r,id,t+3600000),null);
});
test("approved existing finals and duplicate identities cannot be overwritten",()=>{
 const f=regulationSummary(p,r,id,now),state={sportFocus:{version:1},records:[r]},z=safeApply(state,[{key:r.key,identity:id,final:f}],now);
 assert.equal(z.changes.length,1);assert.equal(z.state.records[0].verdict,"VERIFIED");assert.equal(state.records[0].verdict,"PENDING");
 const x={...r,key:"other",verdict:"VERIFIED",resultSource:"ESPN",finalEvidence:"ESPN_SCOREBOARD_FINAL",finalProviderGameId:"123",verifiedAt:now,final:{homeScore:1,awayScore:0}};
 const b=safeApply({...state,records:[r,x]},[{key:r.key,identity:id,final:f}],now);assert.equal(b.changes.length,0);assert.equal(b.state.records[0].verdict,"PENDING");
});
