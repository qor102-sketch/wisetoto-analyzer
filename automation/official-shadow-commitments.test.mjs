import test from "node:test";
import assert from "node:assert/strict";
import {shadowCommitments,assessShadowCommitments} from "./official-shadow-commitments.mjs";
import {assessTrackerRestore} from "./official-pre-audit.mjs";
import {publishProjection} from "./publish.mjs";
import {TRACKER_KEY} from "./logic.mjs";
const V="official-handicap-three-way-v1",lock={version:V,recordId:"fixture",marketKey:"seq:123",lockedAt:100,startMs:1000,calibrated:{"승":.3,"무":.2,"패":.5}};
const state=locks=>({schema:"wisetoto-auto-v1",localStorage:{[TRACKER_KEY]:"[]"},meta:{officialHandicapShadow:{version:V,locks}}});
test("public hashes protect originally published shadow locks from restore loss or mutation while permitting append",()=>{
 const raw=state([lock]),published=publishProjection(raw);
 assert.equal(published.officialHandicapCommitments.locks.length,1);
 assert.equal(assessTrackerRestore(raw,published).ok,true);
 assert.equal(assessTrackerRestore(state([]),published).ok,false);
 assert.equal(assessTrackerRestore(state([{...lock,calibrated:{"승":.2,"무":.2,"패":.6}}]),published).shadowIntegrity.mismatch,1);
 assert.equal(assessTrackerRestore(state([lock,{...lock,marketKey:"seq:124"}]),published).ok,true);
 assert.equal(assessTrackerRestore(state([lock,lock]),published).ok,false);
 assert.equal(assessShadowCommitments(raw,{officialHandicapCommitments:{version:1,locks:[{id:"bad",digest:"bad"}]}}).ok,false);
 assert.equal(assessTrackerRestore(raw,{...published,officialHandicapCommitments:undefined}).ok,true);
});
test("canonical hashes do not change with object key order",()=>{
 const reordered={...lock,calibrated:{"패":.5,"무":.2,"승":.3}};
 assert.deepEqual(shadowCommitments(state([lock])),shadowCommitments(state([reordered])));
});

test("public reconciliation cannot drop a previously committed shadow after initial restore",async()=>{
 const {reconcilePublishedHistory}=await import("./reconcile-public.mjs");
 const old=publishProjection(state([lock]));
 const next=publishProjection(state([]));
 assert.throws(()=>reconcilePublishedHistory(old,next),/PUBLIC_SHADOW_COMMITMENT_REGRESSION/);
 assert.throws(()=>reconcilePublishedHistory(old,publishProjection(state([{...lock,lockedAt:101}]))),/PUBLIC_SHADOW_COMMITMENT_REGRESSION/);
 assert.equal(reconcilePublishedHistory(old,publishProjection(state([lock,{...lock,marketKey:"seq:124"}]))).data.officialHandicapCommitments.locks.length,2);
});
