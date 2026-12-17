import test from "node:test";import assert from "node:assert/strict";import {exposure} from "./player-exposure-strength.mjs";
const D=86400000,M=60000,t=Date.UTC(2018,0,1),target={id:"target",competition:"fra.1",home:"h",away:"a",startMs:t+65*M};
const players=["home","away"].flatMap(side=>Array.from({length:11},(_,i)=>({id:side+i,side,starter:true,minutesProxy:90,shots:side==="home"?2:1,goals:0,assists:0,interceptions:2,duelsWon:3})));
const rows=Array.from({length:6},(_,i)=>({...target,id:String(i),startMs:t-(i+3)*D,knownAt:t-D,players}));
test("prior exposure excludes future observations and unknown minutes without assuming zero",()=>{
 const x=exposure(target,rows,t);assert.ok(x);assert.equal(x.features.length,11);assert.ok(x.features[0]>0);assert.equal(x.coverage,1);
 assert.deepEqual(exposure(target,[...rows,{...rows[0],id:"late",knownAt:t+1}],t),x);
 assert.equal(exposure(target,rows,t+1),null);assert.equal(exposure(target,rows.slice(0,4),t),null);
 const bad=rows.map(r=>({...r,players:r.players.map(p=>({...p,minutesProxy:null}))}));assert.equal(exposure(target,bad,t),null);
});
