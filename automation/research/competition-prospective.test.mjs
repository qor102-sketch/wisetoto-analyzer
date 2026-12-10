import test from "node:test";
import assert from "node:assert/strict";
import {parseCompetition,loadCompetitionArchive} from "./competition-cc0.mjs";
import {lockCompetition,competitionReport,updateCompetitionEvaluation} from "./competition-prospective.mjs";
import {fixtureKey} from "./collect-first.mjs";
const now=Date.parse("2026-12-10T13:00:00Z"),M=60000,D=86400000;
test("retained source blobs, license, stage semantics, duplicates",()=>{
 const a=loadCompetitionArchive();assert.equal(a.files.length,7);assert.equal(a.files.reduce((s,r)=>s+r.total,0),1050);assert.ok(a.rows.length>1000);assert.ok(a.archiveRows.some(r=>!r.regulationConfirmed));assert.ok(a.rows.every(r=>r.regulationConfirmed));
 const p=parseCompetition("▪ League, Matchday 1\nTue Sep 16 2025\n18:45  A (ENG) v B (GER) 2-1\n▪ Finals\nWed May 6 2026\nA (ENG) v B (GER) 4-3","uefa.champions",2025,now);
 assert.equal(p.rows[0].regulationConfirmed,true);assert.equal(p.rows[1].regulationConfirmed,false);
});
const f={id:"a",sport:"축구",league:"UEFA 챔피언스리그",home:"A",away:"B",startMs:now+100*M,firstSeenAt:now-D};
const markets=new Map([["a",{choices:[{side:"win",p:.5},{side:"draw",p:.3},{side:"lose",p:.2}]}]]);
const k=fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
const archive={knownAt:now-1,sourceHash:"x",resolve:()=>null,rows:[]};
const record={key:k,sport:f.sport,league:f.league,home:f.home,away:f.away,startMs:f.startMs,verdict:"PENDING",independentIdentity:[{provider:"ESPN",id:"99",scope:"축구:uefa.champions",observedAt:now-1,evidence:"DIRECT_ESPN_EXACT_IDENTITY"}]};
test("immutable fresh T65 lock; unlinked club not fabricated",()=>{
 const x={...f};assert.equal(lockCompetition([x],markets,[record],null,now,now-6*M,{archive}).locked,0);
 assert.equal(lockCompetition([x],markets,[record],null,now,now,{archive}).locked,1);
 assert.equal(x.competitionV1.raw,null);assert.equal(x.competitionV1.model.reason,"AMBIGUOUS_OR_MISSING_TEAM_LINK");
 const snap=structuredClone(x.competitionV1);assert.equal(lockCompetition([x],markets,[record],now,now+M,now+M,{archive}).locked,0);assert.deepEqual(x.competitionV1,snap);
 assert.equal(competitionReport({fixtures:[x],competitionV1StartedAt:now},f.startMs).deadline.missed,0);
});
test("actual verified result required; later duplicate quarantines evaluation without changing lock",()=>{
 const x={...f};lockCompetition([x],markets,[record],null,now,now,{archive});const original=structuredClone(x.competitionV1),at=f.startMs+3*60*M;
 x.truth={winner:"win",verifiedAt:at-1,untrained:true};
 const rr={...record,verdict:"VERIFIED",verifiedAt:at-1,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"FINAL",finalProviderGameId:"99"};
 assert.equal(updateCompetitionEvaluation([x],[rr],at),1);assert.equal(x.competitionV1Evaluation.status,"VERIFIED");
 assert.equal(competitionReport({fixtures:[x],competitionV1StartedAt:now},at).byLeague[f.league].strategies.market.n,1);
 updateCompetitionEvaluation([x],[rr,{...rr,key:"duplicate"}],at+1);assert.equal(x.competitionV1Evaluation.status,"QUARANTINED_IDENTITY");assert.deepEqual(x.competitionV1,original);
});
