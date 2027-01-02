import test from "node:test";
import assert from "node:assert/strict";
import {scoreGridCandidates,freezeScoreGrid,compareScoreGridRows} from "./score-grid-candidates.mjs";
const M=60000,now=1800000000000;
const input={sport:"축구",recordId:"fixture-1",marketKey:"H-1",startMs:now+65*M,sourceCapturedAt:now-2*M,expectedHome:1.5,expectedAway:1.1,kind:"threeWay",line:-1,market:{"승":.35,"무":.3,"패":.35}};
test("score grid normalizes, signed home handicap and DC low score effects hold",()=>{
 for(const line of [-2,-1,0,1,2]){
  const v=scoreGridCandidates({...input,line});assert.ok(v);
  for(const p of Object.values(v))assert.ok(Math.abs(Object.values(p).reduce((s,x)=>s+x,0)-1)<1e-10);
 }
 const m=scoreGridCandidates({...input,line:0});
 assert.ok(m.dixonColes["무"]>m.poisson["무"]);
 const h=scoreGridCandidates({...input,line:-1});assert.ok(h.poisson["승"]<m.poisson["승"]);
 const swapped=scoreGridCandidates({...input,line:1,expectedHome:1.1,expectedAway:1.5});
 assert.ok(Math.abs(swapped.dixonColes["패"]-h.dixonColes["승"])<1e-12);
 const tot=scoreGridCandidates({...input,kind:"total",line:2.5,market:{"언더":.52,"오버":.48}});
 assert.ok(Math.abs(tot.poisson["언더"]-Math.exp(-2.6)*(1+2.6+2.6**2/2))<1e-10);
 assert.equal(scoreGridCandidates({...input,kind:"total",line:2,market:{"언더":.5,"오버":.5}}),null);
 assert.equal(scoreGridCandidates({...input,expectedHome:null}),null);
 assert.equal(scoreGridCandidates({...input,market:{"승":.5,"패":.5}}),null);
});
test("frozen candidate requires timely live input, valid soccer and no post-match fields",()=>{
 const lock=freezeScoreGrid(input,{now});assert.equal(lock.researchOnly,true);assert.equal(lock.autoPromote,false);
 for(const change of [{startMs:now+64*M},{sourceCapturedAt:now+1},{sourceCapturedAt:now-6*M},{sport:"야구"},{actual:"무"},{result:null},{line:-1.5},{marketKey:""}]){
  assert.equal(freezeScoreGrid({...input,...change},{now}),null);
 }
 assert.equal(freezeScoreGrid(input,{now:input.startMs+M}),null);
});
test("paired score metrics count losses, extra hits and draws; reject duplicate evidence",()=>{
 const c=scoreGridCandidates({...input,line:0});const r={recordId:"1",marketKey:"m",kind:"threeWay",actual:"무",officialPick:"승",candidates:c};
 const s=compareScoreGridRows([r]);assert.equal(s.dixonColes.n,1);assert.equal(s.dixonColes.actualDraws,1);
 assert.ok(s.dixonColes.brier>=0&&s.dixonColes.logLoss>=0);
 assert.throws(()=>compareScoreGridRows([r,r]),/DUPLICATE/);
 assert.deepEqual(compareScoreGridRows([]),{});
});
