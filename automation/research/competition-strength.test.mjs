import test from "node:test";
import assert from "node:assert/strict";
import {normalizeFinal,dedupFinals,eligible,teamStrength,blend,temperature,fitCalibration,metric} from "./competition-strength.mjs";
const D=86400000,now=Date.parse("2026-12-10T00:00:00Z"),competition="uefa.champions";
const ev={id:"10",date:new Date(now-3*D).toISOString(),completed:true,statusName:"STATUS_FULL_TIME",competitors:[{homeAway:"home",teamId:"1",name:"A",score:"2"},{homeAway:"away",teamId:"2",name:"B",score:"1"}]};
test("exact final normalization and conflicting source IDs are quarantined",()=>{
 const r=normalizeFinal(ev,competition,now);assert.equal(r.home,"1");assert.equal(r.hs,2);
 assert.equal(normalizeFinal({...ev,statusName:"STATUS_FINAL_PEN"},competition,now),null);
 assert.equal(normalizeFinal({...ev,completed:false},competition,now),null);
 assert.deepEqual(dedupFinals([r,r,{...r,hs:3}]).rows,[]);
 assert.equal(dedupFinals([r,r]).rows.length,1);
 assert.equal(eligible(r,now-1),false);assert.equal(eligible(r,now),true);
 assert.equal(eligible(r,now-1,{simulated:true}),true);
});
function sample(){
 const rows=[];
 for(let i=0;i<24;i++)rows.push({id:String(100+i),competition,startMs:now-(30+i)*D,knownAt:now,home:String(3+i%4),away:String(7+i%4),hs:1+i%3,as:i%2});
 for(let i=0;i<16;i++)rows.push({id:String(200+i),competition:"eng.1",startMs:now-(10+i)*D,knownAt:now,home:i%2?"1":"2",away:String(3+i%4),hs:2,as:1});
 return rows;
}
test("cross-competition exact IDs increase coverage; no future evidence or target outcome",()=>{
 const a=sample(),f={id:"999",competition,home:"1",away:"2"},original=structuredClone(a);
 assert.equal(teamStrength(f,a,now,{cross:false}),null);
 const x=teamStrength(f,a,now);assert.ok(x);assert.equal(x.homeOther,8);assert.equal(x.awayOther,8);
 assert.equal(teamStrength(f,a,now-1),null);
 assert.equal(teamStrength({...f,home:"9999"},a,now),null);
 const extra=[{...a[0],id:"999",home:"1",away:"2",hs:30},{...a[0],id:"888",startMs:now-D,home:"1",away:"2",hs:30},{...a[0],id:"777",knownAt:now+1,home:"1",away:"2",hs:30}];
 assert.deepEqual(teamStrength(f,[...a,...extra],now),x);
 assert.deepEqual(a,original);
});
test("calibration uses prior verified rows only; small sample falls back to market",()=>{
 const p={win:.5,draw:.3,lose:.2},q={win:.8,draw:.1,lose:.1},row={market:p,raw:q,y:"win",asOf:now-2*D,verifiedAt:now-D};
 const a=Array.from({length:40},(_,i)=>({...row,id:String(i)})),x=fitCalibration(a,now);
 assert.equal(x.n,40);assert.deepEqual(fitCalibration([...a,{...row,y:"lose",verifiedAt:now}],now),x);
 assert.equal(fitCalibration(a.slice(0,39),now).weight,0);
 assert.deepEqual(blend(p,q,0),p);assert.ok(Math.abs(Object.values(temperature(p,1.1)).reduce((s,x)=>s+x,0)-1)<1e-10);
 assert.equal(metric([{y:"win",p}],"p").hits,1);
});
