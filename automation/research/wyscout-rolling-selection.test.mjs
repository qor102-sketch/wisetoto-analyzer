import test from "node:test";
import assert from "node:assert/strict";
import {candidates,choose} from "./wyscout-rolling-selection.mjs";
const p={win:.5,draw:.3,lose:.2},q={win:.2,draw:.3,lose:.5};
test("candidate mixtures normalize and preserve baseline when fit is unavailable",()=>{
 const r={base:p,elo:q,team:[1],player:[1],draw:[1],y:"lose"},a=candidates(r,{team:null,player:null,draw:null});
 assert.ok(Math.abs(a.elo50.win-.35)<1e-12);
 assert.deepEqual(a.player50,p);
 for(const k of ["elo25","elo50","elo75","team25","team50","player25","player50","draw25","draw50","combined"])assert.ok(Math.abs(Object.values(a[k]).reduce((s,x)=>s+x,0)-1)<1e-9);
 assert.equal(choose([a],"accuracy"),"base");
 assert.equal(choose(Array(100).fill(a),"accuracy"),"elo75");
});
