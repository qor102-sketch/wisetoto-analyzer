import test from "node:test";
import assert from "node:assert/strict";
import {lockGapAudit} from "./lock-gap-review.mjs";
const M=60000,now=Date.parse("2026-12-09T00:00:00Z"),a=now-86400000,start=now-3600000;
const market={choices:[{side:"win",p:.5,odds:1.9},{side:"draw",p:.3,odds:3},{side:"lose",p:.2,odds:4.5}]};
const f={id:"a",sport:"축구",league:"L",home:"H",away:"A",startMs:start,firstSeenAt:start-240*M};
test("stored standard or early quote is not a valid frozen prediction",()=>{
 const state={specificStartedAt:a,fixtures:[{...f,snapshots:[{at:start-65*M,market}]},{...f,id:"b",snapshots:[{at:start-180*M,market}]},{...f,id:"c",snapshots:[{at:start-64*M,market}]},{...f,id:"d",snapshots:[],specificV5:{version:"sport-specific-v5",asOf:start-66*M,lockedAt:start-65*M}}]};
 const original=structuredClone(state),r=lockGapAudit(state,now);
 assert.equal(r.due,4);assert.equal(r.locked,1);assert.equal(r.missed,3);
 assert.equal(r.reasons.STORED_QUOTE_IN_STANDARD_WINDOW,1);assert.equal(r.reasons.STORED_QUOTE_IN_EARLY_WINDOW_ONLY,1);assert.equal(r.reasons.NO_RETAINED_VALID_PRE_CUTOFF_QUOTE,1);assert.deepEqual(state,original);
});
test("late and stale frozen records do not count toward T65 compliance",()=>{
 for(const c of [{asOf:start-64*M,lockedAt:start-64*M},{asOf:start-80*M,lockedAt:start-65*M}])assert.equal(lockGapAudit({specificStartedAt:a,fixtures:[{...f,specificV5:{version:"sport-specific-v5",...c}}]},now).missed,1);
});
