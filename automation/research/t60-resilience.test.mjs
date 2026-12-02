import test from "node:test";
import assert from "node:assert/strict";
import {lockResilience,resilienceReport,dueAudit,calibrated,basketballAudit} from "./t60-resilience.mjs";
const M=60000,D=86400000,now=Date.parse("2026-12-01T12:00:00Z"),pilot={startedAt:now-34*D};
const f={id:"f",sport:"축구",league:"L",home:"H",away:"A",startMs:now+110*M,firstSeenAt:now-D,advancedEarlyV2:{old:true},earlyShadowV1:{old:true}};
const market={choices:[{side:"win",p:.65,odds:1.4},{side:"draw",p:.2,odds:4.5},{side:"lose",p:.15,odds:6}]};
const hist=Array.from({length:12},(_,i)=>({sport:"축구",league:"L",home:i<3?"H":"B",away:i<3?"A":"C",startMs:now-(i+1)*D,verifiedAt:now-(i+1)*D+M,verdict:"VERIFIED",resultSource:"TEST",final:{homeScore:2,awayScore:0}}));
test("wider fresh window and sparse history without legacy mutation",()=>{
 const x={...f},rows=[x],m=new Map([["f",market]]);
 assert.equal(lockResilience(rows,m,hist,pilot,now,now,now),1);
 assert.equal(x.resilienceV3.leadMinutes,110);assert.ok(x.resilienceV3.sportMix);assert.equal(x.resilienceV3.qualified,false);
 assert.deepEqual(x.advancedEarlyV2,{old:true});assert.deepEqual(x.earlyShadowV1,{old:true});
 const snapshot=JSON.stringify(x.resilienceV3);assert.equal(lockResilience(rows,m,hist,pilot,now,now+M,now+M),0);assert.equal(JSON.stringify(x.resilienceV3),snapshot);
 assert.equal(lockResilience([{...f,startMs:now+59*M}],m,hist,pilot,now,now,now),0);
 assert.equal(lockResilience([{...f}],m,hist,pilot,now-10*M,now,now-6*M),0);
 const report=resilienceReport({pilot,resilienceStartedAt:now,fixtures:rows},now+60*M);
 assert.equal(report.locked,1);assert.equal(report.deadline.missed,0);assert.equal(report.officialChanged,false);
});
test("audit labels retained evidence not fabricated cause",()=>{
 const x={...f,startMs:now,firstSeenAt:now-80*M,snapshots:[{at:now-75*M}]};delete x.earlyShadowV1;
 const r=dueAudit([x],now-D,now,"earlyShadowV1");
 assert.equal(r.missed,1);assert.equal(r.causes.WINDOW_QUOTE_RETAINED_LOCK_ABSENT,1);
});
test("calibration refuses future or insufficient truth; basketball remains pending",()=>{
 const p={win:.65,draw:.2,lose:.15};
 const rows=Array.from({length:30},(_,i)=>({sport:"축구",startMs:now-D-i*D,resilienceV3:{market:p,sportMix:p,lockedAt:now-D-i*D-80*M},truth:{winner:"win",verifiedAt:now+M}}));
 assert.equal(calibrated(p,rows,"축구",now).prob,null);
 for(const r of rows)r.truth.verifiedAt=r.startMs+M;
 assert.equal(calibrated(p,rows,"축구",now).n,30);
 assert.ok(calibrated(p,rows,"축구",now).prob.win>.65);
 const a=basketballAudit([{sport:"농구",league:"WKBL",startMs:now-D,verdict:"PENDING",checkReason:"NO_PROVIDER"}],now);
 assert.equal(a.WKBL.overdue6h,1);assert.equal(a.WKBL.verified,0);
});
