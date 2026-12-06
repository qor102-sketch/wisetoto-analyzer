import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {archivedMlb} from "./mlb-history-training.mjs";
import {auditJune} from "./mlb-june-holdout.mjs";
const may=archivedMlb();
// Negative-only fixtures: no synthetic scores are reported as actual outcomes.
const rows=[may.rows[0]];
const envelope=rows=>({schema:"mlb-history-review-v1",source:"https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&startDate=2026-06-01&endDate=2026-06-30",start:"2026-06-01",end:"2026-06-30",retrievedAt:may.retrievedAt,rejected:0,duplicates:0,trainingApproved:false,rows,sha256:createHash("sha256").update(JSON.stringify(rows)).digest("hex")});
test("rejects overlapping archived game IDs and out-of-window records",()=>{
 assert.throws(()=>auditJune(may,envelope(rows)),/JUNE_ROW_IDENTITY/);
 assert.throws(()=>auditJune(may,envelope([{...rows[0],gamePk:999999999}])),/JUNE_ROW_IDENTITY/);
});
test("rejects untrusted metadata and corrupted archive",()=>{
 const j=envelope(rows);
 assert.throws(()=>auditJune(may,{...j,trainingApproved:true}),/JUNE_METADATA/);
 assert.throws(()=>auditJune(may,{...j,duplicates:-1}),/JUNE_METADATA/);
 assert.throws(()=>auditJune(may,{...j,duplicates:1}),/JUNE_ROW_IDENTITY/);
 assert.throws(()=>auditJune(may,{...j,sha256:"0".repeat(64)}),/JUNE_DIGEST/);
 assert.throws(()=>auditJune(may,{...j,retrievedAt:Date.parse("2026-06-15")}),/JUNE_METADATA/);
});
