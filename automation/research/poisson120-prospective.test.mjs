import test from "node:test";
import assert from "node:assert/strict";
import {lockPoisson,evaluatePoisson,poissonReport,resolvePoisson,readiness,finalProof,recentHistory} from "./poisson120-prospective.mjs";
import {fixtureKey} from "./collect-first.mjs";
const D=86400000,M=60000,now=Date.parse("2026-12-11T07:00:00Z"),a=now-D;
const market={win:.6,draw:.2,lose:.2},v5={win:.3,draw:.2,lose:.5};
const f={id:"x",sport:"축구",league:"잉글랜드 프리미어리그",home:"H",away:"A",startMs:now+100*M,firstSeenAt:now-D,prospectiveV6:{version:"prospective-accuracy-v6",standard:{asOf:now,lockedAt:now,market,v5}}};
const rows=Array.from({length:42},(_,i)=>({id:String(i+1),competition:"eng.1",home:i%2?"2":"1",away:i%2?"1":"2",hs:i%3,as:(i+1)%3,startMs:now-(100-i)*D,knownAt:now-D,regulationConfirmed:true}));
const archive={rows,resolve:n=>({H:"1",A:"2"}[n]),sourceHash:"test",duplicateIds:0};
const quotes=new Map([["x",{choices:Object.entries(market).map(([side,p])=>({side,p,odds:2}))}]]);
const key=fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs}),done=f.startMs+3*60*M;
const result={key,sport:f.sport,league:f.league,home:f.home,away:f.away,startMs:f.startMs,verdict:"VERIFIED",verifiedAt:done-1,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"ESPN_SCOREBOARD_FINAL",finalProviderGameId:"999",independentIdentity:[{provider:"ESPN",id:"999",scope:"축구:eng.1",observedAt:now,evidence:"DIRECT_ESPN_EXACT_IDENTITY"}]};
const capture=x=>lockPoisson([x],quotes,[],undefined,now,now,{}, {archive});
test("fresh same-observation V5 and market, immutable stage and triple outcome comparison",()=>{
 const x=structuredClone(f),before=structuredClone(x.prospectiveV6),p=capture(x);
 assert.equal(p.locked,1);assert.deepEqual(x.prospectiveV6,before);
 assert.equal(x.poisson120V1.standard.v5Source,"SAME_OBSERVATION_V6");assert.deepEqual(x.poisson120V1.standard.v5,v5);
 assert.ok(x.poisson120V1.standard.poisson);
 const saved=structuredClone(x.poisson120V1);
 assert.equal(lockPoisson([x],quotes,[],p.activation,now+M,now+M,{}, {archive}).locked,0);
 assert.deepEqual(x.poisson120V1,saved);
 assert.equal(evaluatePoisson([x],[result],done),1);
 assert.equal(x.truth,undefined);assert.equal(x.poisson120Evaluation.status,"VERIFIED");
 const report=poissonReport({fixtures:[x],poisson120StartedAt:p.activation},done);
 assert.equal(report.tripleMatched,1);assert.equal(report.comparisons.triple.market.hits,1);assert.equal(report.comparisons.triple.v5.hits,0);
 assert.equal(report.autoPromote,false);
 assert.equal(evaluatePoisson([x],[result,{...result,key:"dup"}],done),1);
 assert.equal(x.poisson120Evaluation.status,"QUARANTINED");assert.deepEqual(x.poisson120V1,saved);
});
test("raw final proof survives dedup evidence labels, not missing final evidence or future verification",()=>{
 assert.equal(finalProof(result,done),"win");
 assert.equal(finalProof({...result,finalProviderGameId:null},done),null);
 assert.equal(finalProof({...result,finalEvidence:null},done),null);
 assert.equal(finalProof(result,now),null);
});
test("cutoff, stale feeds, unknown teams, future archive rows and duplicate rows",()=>{
 const x=structuredClone(f);
 assert.equal(lockPoisson([x],quotes,[],a,now,now-6*M,{}, {archive}).locked,0);
 assert.equal(capture({...x,startMs:now+64*M}).locked,0);
 assert.equal(capture({...x,sport:"야구"}).locked,0);
 assert.equal(resolvePoisson({...x,home:"unknown"},now,archive).reason,"TEAM_LINK_UNCONFIRMED");
 assert.equal(resolvePoisson(x,now,{...archive,rows:rows.map(r=>({...r,knownAt:now+1}))}).reason,"INSUFFICIENT_HISTORY");
 assert.throws(()=>lockPoisson([x],quotes,[],a,now,now,{}, {archive:{...archive,duplicateIds:1}}),/DUPLICATES/);
 const ready=readiness([x],now,archive);assert.equal(ready.modeled,1);assert.equal(ready.actualNewLocks,0);assert.equal(x.poisson120V1,undefined);
});
test("earlier observation of V5 cannot be silently substituted for same observation",()=>{
 const x=structuredClone(f);x.prospectiveV6.standard.asOf=now-M;
 assert.equal(capture(x).locked,1);assert.equal(x.poisson120V1.standard.v5,null);
});

test("recent ledger adds only verified nonoverlapping known history and keeps source archive immutable",()=>{
 const startMs=now-3*D,known=now-2*D,record={...result,startMs,verifiedAt:known,key:fixtureKey({...f,gameDateMs:startMs}),independentIdentity:[{provider:"ESPN",id:"999",scope:"축구:eng.1",observedAt:known,evidence:"DIRECT_ESPN_EXACT_IDENTITY"}]};
 const snapshot=structuredClone(rows);
 const x=recentHistory(archive,[record],now);
 assert.equal(x.added.length,1);assert.equal(x.added[0].knownAt,known);assert.equal(x.archive.rows.length,rows.length+1);assert.deepEqual(archive.rows,snapshot);
 assert.equal(recentHistory(archive,[{...record,verifiedAt:now+1}],now).added.length,0);
 assert.equal(recentHistory(archive,[record,record],now).added.length,0);
 assert.equal(recentHistory(archive,[{...record,home:"unknown"}],now).added.length,0);
 assert.equal(recentHistory(archive,[{...record,startMs:rows[0].startMs}],now).added.length,0);
});
