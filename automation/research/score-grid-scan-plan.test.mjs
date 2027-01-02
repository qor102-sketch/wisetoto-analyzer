import test from "node:test";import assert from "node:assert/strict";
import {planScan,marketAudit,formFailure} from "./score-grid-scan-plan.mjs";
const t=1798880000000,M=60000;
const g=(key,lead,sport="soccer")=>({key,sport,league:"호주 A리그",home:"시드니FC",away:"브리즈번 로어",gameDateMs:t+lead*M});
test("nine eligible games: enumerate all, batch three rather than drop six; include near-cutoff and explicit cap",()=>{
 const rows=Array.from({length:9},(_,i)=>g("g"+i,75+i));const p=planScan([...rows,g("near",64),g("old",100),g("dup",100),g("dup",100),g("basket",100,"basketball")],[{sourceFixtureId:"old"}],t);
 assert.equal(p.eligible,9);assert.deepEqual(p.batches.map(x=>x.length),[3,3,3]);assert.equal(p.observations.filter(x=>x.reason==="DUPLICATE_OR_INVALID_FEED_KEY").length,2);
 assert.equal(p.observations.find(x=>x.g.key==="near").reason,"CUTOFF_ALREADY_PASSED");
 assert.equal(p.observations.find(x=>x.g.key==="old").reason,"ALREADY_LOCKED");assert.equal(p.observations.some(x=>x.g.key==="basket"),false);
 const q=planScan(rows,[],t,{max:4});assert.equal(q.observations.filter(x=>x.reason==="DEFERRED_RUN_CAP").length,5);assert.deepEqual(q.batches.map(x=>x.length),[3,1]);
});
test("65 minute boundary, independent failure labels and market conflict",()=>{
 assert.equal(planScan([g("edge",65)],[],t).eligible,1);
 assert.equal(formFailure("TEAM_SAMPLE_LT5"),"FORM_INSUFFICIENT");assert.equal(formFailure("FORM_HTTP_429"),"FORM_SOURCE_FAILURE");assert.equal(formFailure("TimeoutError"),"FORM_TIME_LIMIT");
 const a=marketAudit({markets:[{matchSeq:1,type:"moneyline"},{matchSeq:1,type:"moneyline"}]},270002);
 assert.deepEqual(a,{supported:2,normal:0,invalid:2,conflict:true});
});
