import test from "node:test";
import assert from "node:assert/strict";
import {validFeed} from "./feed.mjs";
import {focusRows,focusFeed,focusLedger,splitFocusStorage,restoreFocusStorage} from "./sport-focus.mjs";
const rows=[{id:"s",sport:"축구"},{id:"b",sport:"야구"},{id:"k",sport:"농구",frozenCandidate:{side:"win"},startMs:1796370000000},{id:"v",sport:"배구",truth:{winner:"win"}}];
test("only football and baseball are in active scope",()=>{
 assert.deepEqual(focusRows(rows).map(r=>r.id),["s","b"]);
 const p=focusFeed({ok:true,games:rows.slice(2)});assert.equal(p.games.length,0);assert.equal(p.scopeExcludedCount,2);assert.equal(validFeed(p),true);assert.equal(validFeed({ok:true,games:[]}),false);
});
test("scope migration preserves excluded rows exactly and is idempotent",()=>{
 const state={fixtures:rows,pilot:{startedAt:1},archivedFixtures:3};
 const a=focusLedger(state,"fixtures",5);assert.equal(a.changed,true);
 assert.deepEqual(a.state.focusLegacy.rows,rows.slice(2));assert.deepEqual(a.state.fixtures,rows.slice(0,2));
 assert.equal(a.state.focusLegacy.archivedFixtures,3);assert.equal(a.state.pilot.startedAt,1);
 assert.equal(a.state.pilot.nbaExcludedShadowDates.length,1);
 assert.equal(focusLedger(a.state,"fixtures",6).changed,false);
 assert.deepEqual(state.fixtures,rows);
 const b=focusLedger({records:rows,archiveCounts:{collected:8},operationalEffect:{old:true}},"records",5);
 assert.deepEqual(b.state.focusLegacy.archiveCounts,{collected:8});assert.deepEqual(b.state.archiveCounts,{});assert.equal(b.state.operationalEffect,null);
});
test("browser scope and excluded official rows restored exactly",()=>{
 const k="wisetoto_v13_8_1_live_tracker",a="wisetoto_v13_8_66_live_tracker_append_only",storage={[k]:JSON.stringify(rows),[a]:JSON.stringify({records:rows,version:2})};
 const x=splitFocusStorage(storage);assert.deepEqual(JSON.parse(x.active[k]),rows.slice(0,2));
 const back=restoreFocusStorage(x.active,x.legacy);assert.deepEqual(JSON.parse(back[k]),rows);assert.deepEqual(JSON.parse(back[a]),{records:rows,version:2});
});

test("reserve only the actual excluded TOP1 date per research lane",()=>{
 const at=1796370000000,day=new Date(at+9*3600000).toISOString().slice(0,10);
 const x={sport:"농구",startMs:at,precisionV4:{top1:true},resilienceV3:{top1:false},earlyShadowV1:{top1:true}};
 const {state}=focusLedger({fixtures:[x],pilot:{startedAt:1}},"fixtures",at);
 assert.deepEqual(state.pilot.focusExcludedTop1Days.precisionV4,[day]);
 assert.deepEqual(state.pilot.focusExcludedTop1Days.earlyShadowV1,[day]);
 assert.deepEqual(state.pilot.focusExcludedTop1Days.resilienceV3,[]);
 assert.deepEqual(state.focusLegacy.rows,[x]);
});
