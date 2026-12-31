import test from "node:test";
import assert from "node:assert/strict";
import {analyzePublishedHistory} from "./official-failure-audit.mjs";
const startMs=1798000000000,base={id:"one",sport:"축구",league:"A",home:"Home",away:"Away",startMs,capturedAt:startMs-1,status:"VERIFIED",result:{homeScore:1,awayScore:1},pre:{expectedHome:1.1,expectedAway:1.1,homeRecentSample:5,awayRecentSample:5},markets:[{key:"1",market:"승무패",pick:"승",actualLabel:"무",resultStatus:"MISS",probability:39,odds:2.2},{key:"2",market:"SUM",pick:"짝",actualLabel:"짝",resultStatus:"HIT",probability:50,odds:1.8}]};
test("includes every confirmed miss/hit in all requested dimensions, preserves source bytes and labels missing data",()=>{
 const h={records:[base,{...base,id:"two",home:"Other",status:"PENDING"}]},before=JSON.stringify(h),r=analyzePublishedHistory(h);
 assert.equal(r.overall.settled,2);assert.equal(r.overall.hit,1);assert.equal(r.overall.miss,1);
 assert.equal(r.dimensions.market.find(x=>x.key==="일반 승무패").drawRecall,0);
 assert.equal(r.quality.recent5Both,1);assert.equal(r.quality.recent10Both,0);assert.equal(r.quality.lineupBoth,null);assert.equal(r.parity.aboveChanceEstablished,false);
 assert.equal(JSON.stringify(h),before);assert.equal(r.excluded.unverified,1);
});
test("duplicates fail closed rather than doubling or excluding an inconvenient outcome",()=>{
 assert.throws(()=>analyzePublishedHistory({records:[base,{...base}]}),/DUPLICATE_FIXTURE/);
 assert.throws(()=>analyzePublishedHistory({records:[{...base,markets:[...base.markets,base.markets[0]]}]}),/DUPLICATE_MARKET/);
});
