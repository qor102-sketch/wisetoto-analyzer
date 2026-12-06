import test from "node:test";import assert from "node:assert/strict";
import {archivedMlb,validateMlbSnapshot,offlineMlbValidation,previewMlbFeatures} from "./mlb-history-training.mjs";
const source=archivedMlb();
test("exact 419-row permanent artifact and all 30 canonical team identities",()=>{
 const audit=validateMlbSnapshot(source);assert.equal(audit.rows,419);assert.equal(audit.teams,30);assert.equal(audit.uniqueGameIds,419);assert.equal(audit.teamGamesMin,26);assert.equal(audit.teamGamesMax,29);
 assert.equal(audit.liveMappingApproved,false);assert.equal(source.trainingApproved,false);
 assert.throws(()=>validateMlbSnapshot({...source,rows:source.rows.map((r,i)=>i? r:{...r,homeRuns:r.homeRuns+1})}),/DIGEST/);
});
test("offline walk-forward validation is paired, not real market or ROI",()=>{
 const r=offlineMlbValidation(source);assert.equal(r.eligible,233);assert.equal(r.model.graded,233);assert.equal(r.model.hits,135);assert.equal(r.matchedPriorHomeBaseline.hits,116);
 assert.equal(r.model.brier,0.520913);assert.equal(r.matchedPriorHomeBaseline.brier,0.505841);assert.equal(r.model.logLoss,0.737629);assert.equal(r.matchedPriorHomeBaseline.logLoss,0.699004);
 assert.equal(r.model.graded,r.matchedPriorHomeBaseline.graded);assert.equal(r.marketOddsAvailable,false);assert.equal(r.roi,null);assert.equal(r.simulatedPriorAvailability,true);assert.equal(r.liveTrainingEnabled,false);
});
test("prospective preview rejects time leakage, fuzzy team identity and other leagues",()=>{
 const f={sport:"야구",league:"MLB",home:"Washington Nationals",away:"San Diego Padres"},at=source.retrievedAt;
 assert.equal(previewMlbFeatures(source,f,at-1),null);assert.equal(previewMlbFeatures(source,{...f,league:"KBO"},at),null);
 assert.equal(previewMlbFeatures(source,{...f,home:"워싱턴"},at),null);
 const p=previewMlbFeatures(source,f,at);assert.equal(p.rows.length,419);assert.ok(p.rows.every(r=>r.knownAt===at&&r.featureDateOnly));assert.equal(p.reviewOnly,true);
 assert.equal(previewMlbFeatures(source,f,at+500*86400000).rows.length,0);
});
