import test from "node:test";
import assert from "node:assert/strict";
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {loadLongArchive} from "./extended-history-replay.mjs";
import {predict} from "./goal-distribution-research.mjs";
test("extended archive retains verified hashes and unique non-overlapping rows",()=>{
 const a=loadCompetitionArchive(),before=JSON.stringify(a.rows),b=loadLongArchive(a.rows);
 assert.equal(b.stats.length,7);assert.ok(b.added.length>2000);assert.equal(JSON.stringify(a.rows),before);assert.equal(new Set(b.rows.map(r=>r.id)).size,b.rows.length);
 assert.ok(b.added.every(r=>r.startMs<Date.UTC(2025,7,1)&&r.knownAt>r.startMs));
});
test("new source observations cannot leak into actual earlier predictions",()=>{
 const a=loadCompetitionArchive(),b=loadLongArchive(a.rows),r=a.rows.find(x=>x.competition==="eng.1"&&x.startMs>Date.UTC(2026,0,1));
 const t=r.startMs-65*60000;
 assert.deepEqual(predict(r,b.rows,t),predict(r,a.rows,t));
});
