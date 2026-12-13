import test from "node:test";
import assert from "node:assert/strict";
import {teamFeatures,selectDepth} from "./player-depth-impact.mjs";
import {validateReport} from "./pregame-player-evidence.mjs";
const D=86400000,M=60000,t=Date.UTC(2026,11,13);
const players=Array.from({length:22},(_,i)=>({side:i<11?"home":"away",teamId:i<11?"1":"2",playerId:String(i+1),starter:true,shotsOnTarget:1,goals:0,assists:0,regulationMinutesProxy:90}));
const g=Array.from({length:5},(_,i)=>({event:String(i),home:"H",away:"A",startMs:t-(i+4)*D,verifiedAt:t-(i+3)*D,observedAt:t,scoreConsistent:true,players}));
test("depth requires five independently dated matches and strict observation time outside simulation",()=>{
 assert.equal(teamFeatures(g,"H",t).games,5);assert.equal(teamFeatures(g,"H",t-1),null);
 assert.equal(teamFeatures(g,"H",t-1,{simulated:true}).games,5);
 assert.equal(teamFeatures(g.slice(0,4),"H",t),null);assert.equal(teamFeatures(g.map(x=>({...x,event:"dup"})),"H",t),null);
 assert.equal(teamFeatures(g.map((x,i)=>i?x:{...x,verifiedAt:t+1}),"H",t,{simulated:true}),null);
 assert.throws(()=>selectDepth([],t,97));
});
test("report review fails closed on time, source and unverified lineup identity",()=>{
 const f={id:"game",league:"fra.1",homeTeamId:"1",awayTeamId:"2",startMs:t+65*M};
 const p={url:"https://ligue1.com/fr/articles/example",publishedAt:t-D,observedAt:t,reviewed:true,fixtureId:f.id,league:f.league,homeTeamId:"1",awayTeamId:"2",kind:"EXPECTED_XI",playerIds:Array.from({length:11},(_,i)=>String(i+1))};
 assert.equal(validateReport(p,f,t).ok,true);assert.equal(validateReport(p,f,t).canUseForLivePrediction,false);
 assert.equal(validateReport({...p,observedAt:t+1},f,t).ok,false);
 assert.equal(validateReport({...p,url:"https://ligue1.com.evil.example/articles/a"},f,t).ok,false);
 assert.equal(validateReport({...p,playerIds:Array(11).fill("1")},f,t).ok,false);
 assert.equal(validateReport({...p,awayTeamId:"3"},f,t).ok,false);
});
