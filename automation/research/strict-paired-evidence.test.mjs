import test from "node:test";
import assert from "node:assert/strict";
import {strictAudit,paired,exactPairedP,freshness} from "./strict-paired-evidence.mjs";
import {fixtureKey} from "./collect-first.mjs";
const M=60000,D=86400000,now=Date.parse("2026-12-11T02:00:00Z"),start=now-3*60*M,a=now-2*D;
const p={win:.6,draw:.2,lose:.2},q={win:.1,draw:.2,lose:.7};
const f={id:"test",sport:"축구",league:"UEFA 챔피언스리그",home:"H",away:"A",firstSeenAt:start-D,startMs:start,prospectiveV6:{version:"prospective-accuracy-v6",standard:{market:p,v5:q,asOf:start-90*M,lockedAt:start-90*M}}};
const state={prospectiveV6StartedAt:{"축구":a},fixtures:[f]};
const r={key:fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:start}),sport:f.sport,league:f.league,home:f.home,away:f.away,startMs:start,verdict:"VERIFIED",verifiedAt:now-1,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalEvidence:"FINAL",finalProviderGameId:"999"};
test("actual final provenance, same fixture comparison and immutable input",()=>{
 const input=structuredClone([state,[r]]);
 const s=strictAudit(state,[r],now).bySport["축구"];
 assert.equal(s.covered,1);assert.equal(s.graded,1);assert.equal(s.matched,1);
 assert.equal(s.comparisons["0.1"].marketHits,1);
 assert.deepEqual([state,[r]],input);
 assert.equal(strictAudit(state,[{...r,finalProviderGameId:null}],now).bySport["축구"].graded,0);
});
test("duplicated ledger key and fixture key are quarantined",()=>{
 assert.equal(strictAudit(state,[r,{...r}],now).bySport["축구"].covered,0);
 assert.equal(strictAudit({...state,fixtures:[f,{...f,id:"other"}]},[r],now).bySport["축구"].covered,0);
});
test("lock before fixture observation is excluded",()=>{
 const s=strictAudit({...state,fixtures:[{...f,firstSeenAt:start-80*M}]},[r],now).bySport["축구"];
 assert.equal(s.covered,0);assert.equal(s.reasons.LOCK_BEFORE_FIRST_SEEN,1);
});
test("paired discordance is not inferred from marginal rates",()=>{
 assert.equal(exactPairedP(0,0),1);assert.ok(Math.abs(exactPairedP(5,0)-.0625)<1e-10);
 const a=paired([{market:{win:.49,lose:.51},raw:{win:.9,lose:.1},y:"win"},{market:{win:.49,lose:.51},raw:{win:.9,lose:.1},y:"lose"}],.2);
 assert.equal(a.wins,1);assert.equal(a.losses,1);assert.equal(a.accuracyDelta,0);
 assert.equal(a.autoPromote,false);
});
test("freshness excludes future-known rows and distinguishes unknown teams",()=>{
 const archive={resolve:n=>({H:"h",A:"a"}[n]),rows:Array.from({length:5},(_,i)=>({home:"h",away:"a",regulationConfirmed:true,knownAt:now+1,startMs:now-(3+i)*D}))};
 const g=freshness([{...f,startMs:now+M},{...f,home:"unknown",startMs:now+M}],archive,now).byLeague[f.league];
 assert.equal(g.staleOrSparse,1);assert.equal(g.unresolved,1);assert.equal(g.recentBoth,0);
});
