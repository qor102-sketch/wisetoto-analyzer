import test from "node:test";import assert from "node:assert/strict";import {exposure,contextualExposure,adjustDraw} from "./player-exposure-strength.mjs";
const D=86400000,M=60000,t=Date.UTC(2018,0,1),target={id:"target",competition:"fra.1",home:"h",away:"a",startMs:t+65*M};
const players=["home","away"].flatMap(side=>Array.from({length:11},(_,i)=>({id:side+i,side,starter:true,minutesProxy:90,shots:side==="home"?2:1,goals:0,assists:0,interceptions:2,duelsWon:3})));
const rows=Array.from({length:6},(_,i)=>({...target,id:String(i),startMs:t-(i+3)*D,knownAt:t-D,players}));
test("prior exposure excludes future observations and unknown minutes without assuming zero",()=>{
 const x=exposure(target,rows,t);assert.ok(x);assert.equal(x.features.length,11);assert.ok(x.features[0]>0);assert.equal(x.coverage,1);
 assert.deepEqual(exposure(target,[...rows,{...rows[0],id:"late",knownAt:t+1}],t),x);
 assert.equal(exposure(target,rows,t+1),null);assert.equal(exposure(target,rows.slice(0,4),t),null);
 const bad=rows.map(r=>({...r,players:r.players.map(p=>({...p,minutesProxy:null}))}));assert.equal(exposure(target,bad,t),null);
});

test("reject unknown or invalid evidence timestamps, invalid identity and non-regulation history",()=>{
 for(const value of [null,undefined,NaN,"2017-12-20",t+1]){
  assert.equal(exposure(target,rows.map(r=>({...r,knownAt:value})),t),null);
 }
 assert.equal(exposure(target,rows.map(r=>({...r,knownAt:r.startMs-1})),t),null);
 assert.equal(exposure(target,rows.map(r=>({...r,regulationConfirmed:false})),t),null);
 assert.equal(exposure({...target,away:target.home},rows,t),null);
 assert.equal(exposure({...target,startMs:null},rows,t),null);
 assert.equal(exposure(target,rows.map(r=>({...r,players:r.players.map(p=>({...p,id:null}))})),t),null);
});
test("absence scenario preserves minutes mass and never invents a replacement",()=>{
 const roster=players.map(p=>p.id==="home0"?{...p,shots:10}:p.id==="home10"?{...p,minutesProxy:45}:p);
 roster.push({...players[0],id:"homeReserve",starter:false,minutesProxy:45,shots:0});
 const history=rows.map(r=>({...r,players:roster}));
 const baseline=exposure(target,history,t);
 const scenario=exposure(target,history,t,{scenarioAbsentIds:["home0"]});
 assert.ok(baseline);assert.ok(scenario);
 assert.equal(scenario.scenarioOnly,true);
 assert.equal(scenario.actualAvailabilityVerified,false);
 assert.ok(scenario.features[0]<baseline.features[0]);
 assert.ok(Math.abs(scenario.homeRemovedExposure-scenario.homeReplacementExposure)<1e-8);
 assert.equal(scenario.awayRemovedExposure,0);
 assert.equal(exposure(target,history,t,{scenarioAbsentIds:["unknown"]}),null);
 assert.equal(exposure(target,history,t,{scenarioAbsentIds:["home0","home0"]}),null);
 assert.equal(exposure(target,history,t,{scenarioAbsentIds:["home0","home1"]}),null);
 assert.deepEqual(exposure(target,history,t),baseline);
});

test("fixed draw calibration normalizes all outcomes without changing win/lose ratio",()=>{
 const p={win:.5,draw:.25,lose:.25},q=adjustDraw(p,1.25);
 assert.ok(q.draw>p.draw);assert.ok(Math.abs(q.win+q.draw+q.lose-1)<1e-12);
 assert.ok(Math.abs(q.win/q.lose-2)<1e-12);assert.equal(adjustDraw(p,0),null);
});
test("context uses archived role and only prior opponent evidence",()=>{
 const role=i=>i===0?"GK":i<5?"DF":i<9?"MD":"FW";
 const hist=Array.from({length:12},(_,i)=>{
  const home=i%2===0?"h":"a",away=i%2===0?"a":"h",startMs=t-(i+3)*3*D;
  return {...target,id:"ctx"+i,home,away,startMs,knownAt:startMs+2*D,hs:2,as:1,regulationConfirmed:true,
    players:players.map(p=>({...p,archiveRole:role(Number(p.id.replace(/^(home|away)/,"")))}))};
 });
 const q=contextualExposure(target,hist,t);
 assert.ok(q);assert.equal(q.features.length,12);assert.equal(q.actualMatchPositionVerified,false);
 assert.ok(q.features.every(Number.isFinite));
 assert.deepEqual(contextualExposure(target,[...hist,{...hist[0],id:"future",startMs:t+1,knownAt:t+2,hs:25}],t),q);
 assert.deepEqual(contextualExposure(target,[...hist,{...hist[0],id:"unknown",knownAt:null,hs:25}],t),q);
 assert.equal(contextualExposure(target,hist.map(r=>({...r,players:r.players.map(p=>({...p,archiveRole:null}))})),t),null);
 assert.equal(contextualExposure(target,hist,t+1),null);
});
