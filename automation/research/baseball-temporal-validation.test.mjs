import test from "node:test";
import assert from "node:assert/strict";
import {canonicalPlayerId,eligiblePrior,linkBoxes,fit,predict,makeFeatures} from "./baseball-temporal-validation.mjs";
import {repairOne,exceptional} from "./npb-delay-repair.mjs";
const D=86400000,M=60000,t={id:"target",league:"NPB",date:"2026-06-04",start:Date.parse("2026-06-04T09:00:00Z")};
test("strict cutoff and no target or same-date record",()=>{
 const cutoff=t.start-65*M-2*D,r={id:"prior",league:"NPB",date:"2026-06-02",start:cutoff};
 assert.equal(eligiblePrior(r,t),true);assert.equal(eligiblePrior({...r,start:cutoff+1},t),false);
 assert.equal(eligiblePrior({...r,id:t.id},t),false);assert.equal(eligiblePrior({...r,league:"MLB"},t),false);
 assert.equal(eligiblePrior({...r,date:t.date},t),false);
});
test("unknown, duplicate and wrong-date boxes are rejected, not zero-filled",()=>{
 const g={...t,h:1,a:2,hs:3,as:2};
 const b={gameId:g.id,date:g.date,reportedStart:new Date(g.start).toISOString(),availability:"POSTGAME_ONLY",historicalPregameLineupProven:false};
 assert.equal(linkBoxes([g],[b,b]).rejected.BOX_DUPLICATE_OR_UNKNOWN,1);
 assert.equal(linkBoxes([g],[b]).rejected.BOX_TEAM,1);
 assert.equal(linkBoxes([g],[{...b,date:"2026-06-03"}]).rejected.BOX_GAME,1);
 assert.equal(linkBoxes([g],[{...b,gameId:"other"}]).rejected.BOX_DUPLICATE_OR_UNKNOWN,1);
});
test("fit uses only 2025, refuses missing or later samples",()=>{
 const rows=Array.from({length:100},(_,i)=>({id:String(i),season:2025,y:i%2,team:[i%2,0]}));
 const model=fit(rows,"team");assert.equal(model.trainN,100);assert.ok(predict(model,rows[1])>predict(model,rows[0]));
 assert.equal(fit([...rows,{...rows[0],season:2026}],"team"),null);
 assert.equal(fit(rows.slice(0,99),"team"),null);
 assert.equal(fit([...rows,{...rows[0],team:null}],"team"),null);
});
test("future scores and target box cannot affect features",()=>{
 const start=Date.parse("2025-06-01T09:00:00Z"),g=Array.from({length:40},(_,i)=>({id:String(i),league:"NPB",season:2025,date:new Date(start+i*D).toISOString().slice(0,10),start:start+i*D,h:i%2?1:2,a:i%2?2:1,hs:4+i%3,as:2+i%2}));
 const target={...g[39],id:"target"},base=makeFeatures(target,g,new Map());
 assert.ok(base);const altered=g.map(r=>r.start>=target.start-65*M-2*D?{...r,hs:40,as:0}:r);
 assert.deepEqual(makeFeatures(target,altered,new Map([["target",{home:{},away:{}}]])),base);
 assert.equal(base.player,null);
});
test("unverified delay is rejected; scheduled time is distinct from actual",()=>{
 assert.ok(Date.parse(exceptional.scheduledStart)<Date.parse(exceptional.actualStart));
 assert.throws(()=>repairOne({rows:[]},{corrected:{rows:[]}},[],[],""),/UNEXPECTED_ORIGINAL_GAP/);
});

test("NPB integer CSV formatting is exact, namespace-specific and never fuzzy",()=>{
 assert.equal(canonicalPlayerId("900056.0","NPB"),"900056");
 assert.equal(canonicalPlayerId("900056.00","NPB"),"900056");
 assert.equal(canonicalPlayerId("900056.1","NPB"),null);
 assert.equal(canonicalPlayerId("9e5","NPB"),null);
 assert.equal(canonicalPlayerId("900056.0","MLB"),null);
 assert.equal(canonicalPlayerId("9007199254740992","NPB"),null);
 assert.equal(canonicalPlayerId("0","NPB"),null);
});
