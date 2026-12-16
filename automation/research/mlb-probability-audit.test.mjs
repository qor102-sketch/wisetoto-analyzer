import test from "node:test";
import assert from "node:assert/strict";
import {archivedMlb,offlineMlbValidation} from "./mlb-history-training.mjs";
import {mlbProbabilityAudit,SHRINK_WEIGHT} from "./mlb-probability-audit.mjs";
const source=archivedMlb();
test("paired probability audit preserves archived V5 and baseline outcomes",()=>{
 const a=mlbProbabilityAudit(source),original=offlineMlbValidation(source);
 assert.equal(a.eligible,233);assert.equal(a.skipped,0);
 assert.equal(a.cutoffMinutes,65);assert.equal(a.simulatedAvailabilityHours,48);
 assert.equal(SHRINK_WEIGHT,0.5);
 for(const [arm,expected] of [["rawV5",original.model],["priorHome",original.matchedPriorHomeBaseline]]){
  for(const key of ["graded","hits","hitRate","brier","logLoss"])assert.equal(a.summary[arm][key],expected[key]);
 }
 for(const m of Object.values(a.summary)){
  assert.equal(m.graded,233);
  assert.equal(m.reliability.reduce((n,b)=>n+b.n,0),233);
  for(const b of m.reliability){
   if(!b.n){assert.equal(b.meanProbability,null);assert.equal(b.observedHomeWin,null);continue;}
   assert.ok(b.meanProbability>=b.lower&&b.meanProbability<=b.upper);
   assert.ok(b.observedHomeWin>=0&&b.observedHomeWin<=1);
  }
  assert.ok(m.brier>=0&&m.brier<=2);assert.ok(m.logLoss>=0);
 }
 // Independently recalculated from the original archive, not a fitted target.
 assert.equal(a.summary.fixedHalfShrink.hits,135);
 assert.equal(a.summary.fixedHalfShrink.brier,0.483872);
 assert.equal(a.summary.fixedHalfShrink.logLoss,0.676977);
 assert.deepEqual(a.paired,{bothCorrect:130,rawOnly:5,shrinkOnly:5,bothWrong:93});
 assert.equal(Object.values(a.paired).reduce((n,v)=>n+v,0),233);
 assert.equal(a.paired.bothCorrect+a.paired.rawOnly,a.summary.rawV5.hits);
 assert.equal(a.paired.bothCorrect+a.paired.shrinkOnly,a.summary.fixedHalfShrink.hits);
 assert.equal(a.independentHoldout,false);assert.equal(a.retrospective,true);
 assert.equal(a.liveTrainingEnabled,false);assert.equal(a.officialChanged,false);
 assert.equal(a.marketOddsAvailable,false);assert.equal(a.roi,null);
 console.log("MLB_PROBABILITY_AUDIT "+JSON.stringify(a));
});
test("audit rejects modified archive instead of producing metrics",()=>{
 const rows=source.rows.map((r,i)=>i?r:{...r,homeRuns:r.homeRuns+1});
 assert.throws(()=>mlbProbabilityAudit({...source,rows}),/DIGEST/);
});
