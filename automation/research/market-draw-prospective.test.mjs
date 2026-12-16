import test from "node:test";import assert from "node:assert/strict";
import {lockMarketDraw,evaluateMarketDraw,marketDrawReport,drawAdjust} from "./market-draw-prospective.mjs";
import {refreshModelResultsWithoutFeed} from "./model-lock-reserve.mjs";
import {projection} from "./collect-first.mjs";
import {fixtureKey} from "./collect-first.mjs";
const M=60000,D=86400000,t=Date.UTC(2026,11,16),market={win:.6,draw:.2,lose:.2};
const f={id:"x",sport:"축구",league:"잉글랜드 프리미어리그",home:"H",away:"A",startMs:t+240*M,firstSeenAt:t-D};
const rows=Array.from({length:42},(_,i)=>({id:String(i+1),competition:"eng.1",home:i%2?"2":"1",away:i%2?"1":"2",hs:i%3,as:(i+1)%3,startMs:t-(100-i)*D,knownAt:t-D,regulationConfirmed:true}));
const archive={rows,resolve:n=>({H:"1",A:"2"}[n]),sourceHash:"test",duplicateIds:0},quotes=new Map([["x",{choices:Object.entries(market).map(([side,p])=>({side,p,odds:2}))}]]),done=f.startMs+180*M;
const final={key:fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs}),sport:f.sport,league:f.league,home:f.home,away:f.away,startMs:f.startMs,verdict:"VERIFIED",verifiedAt:done-1,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"ESPN_SCOREBOARD_FINAL",finalProviderGameId:"999",independentIdentity:[{provider:"ESPN",id:"999",scope:"축구:eng.1",observedAt:t,evidence:"DIRECT_ESPN_EXACT_IDENTITY"}]};
const lock=(fs,a,now=t,asOf=now)=>lockMarketDraw(fs,quotes,[],a,now,asOf,{archive});
test("draw25 fixed normalized candidate, independent reserve and primary never overwritten",()=>{
 const x=structuredClone(f),p=lock([x],undefined);
 assert.equal(p.locked,1);assert.equal(p.activation,t);assert.ok(x.marketDrawV1.reserve.draw25);const saved=structuredClone(x.marketDrawV1.reserve);
 assert.equal(lock([x],t,t+M).locked,0);assert.deepEqual(x.marketDrawV1.reserve,saved);
 assert.equal(lock([x],t,t+70*M).locked,1);assert.deepEqual(x.marketDrawV1.reserve,saved);assert.ok(x.marketDrawV1.primary.draw25);
 assert.equal(x.poisson120V1,undefined);assert.equal(x.poissonEloV1,undefined);assert.equal(x.modelLongLeadV1,undefined);
 const q=x.marketDrawV1.primary;assert.deepEqual(q.draw25,drawAdjust(q.mix20,1.25));assert.ok(Math.abs(Object.values(q.draw25).reduce((a,b)=>a+b,0)-1)<1e-10);
 const state={fixtures:[x],marketDrawStartedAt:t,sportFocus:{version:1},updatedAt:t};
 const z=refreshModelResultsWithoutFeed(state,[final],done);assert.equal(z.stats.draw,1);assert.deepEqual(z.state.fixtures[0].marketDrawV1,x.marketDrawV1);
 const r=marketDrawReport(z.state,done);assert.equal(r.primary.graded,1);assert.equal(r.reserve.graded,1);assert.equal(r.uniqueFixtures,1);assert.equal(r.primary.matched.draw25.n,1);
 assert.equal(evaluateMarketDraw(z.state.fixtures,[final,final],done),1);assert.equal(marketDrawReport(z.state,done).primary.graded,0);
});
test("no late, stale, duplicate or post-cohort locks",()=>{
 for(const lead of [64,2881,-1])assert.equal(lock([{...f,startMs:t+lead*M}],undefined).locked,0);
 assert.equal(lock([structuredClone(f)],undefined,t,t-6*M).locked,0);
 assert.deepEqual(lock([structuredClone(f),structuredClone(f)],undefined),{activation:undefined,locked:0});
 assert.equal(lock([structuredClone(f)],t-29*D).locked,0);
 assert.equal(lock([{...f,firstSeenAt:t+1}],undefined).locked,0);
 assert.equal(lock([{...f,sport:"야구"}],undefined).locked,0);
});
test("projection preserves old strict proof count separately from new corroborations",()=>{
 const r={...final,odds:[],resultSource:"NAVER",finalProviderGameId:"naver",independentFinalCorroborationV1:{version:"independent-final-corroboration-v1",source:"ESPN",gameId:"999",observedAt:done,score:final.final,sourceEvidence:"ESPN_SCOREBOARD_FINAL",sourceKickoffAt:f.startMs}};
 const p=projection({records:[r]},done);
 assert.equal(p.strictIndependentCorroborated.legacyStrict,0);assert.equal(p.strictIndependentCorroborated.additional,1);
});
