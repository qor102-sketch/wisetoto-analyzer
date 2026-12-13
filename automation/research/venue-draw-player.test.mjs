import test from "node:test";
import assert from "node:assert/strict";
import {venueRates,sharedDraw} from "./venue-draw-research.mjs";
import {lineupProof,priorLineups} from "./venue-player-audit.mjs";
import {scoreProb} from "./goal-distribution-research.mjs";
import {fixtureKey} from "./collect-first.mjs";
const D=86400000,M=60000,t=Date.UTC(2026,11,13),f={id:"f",competition:"fra.1",home:"H",away:"A",startMs:t+65*M};
const hist=Array.from({length:40},(_,i)=>({id:String(i),competition:f.competition,home:i%2?"H":"A",away:i%2?"A":"H",hs:3,as:1,startMs:t-(i+4)*D,knownAt:t-D,regulationConfirmed:true}));
test("venue model uses strictly known earlier matches, separate home and away sample",()=>{
 const p=venueRates(f,hist,t);assert.ok(p);assert.equal(p.homeVenueN,20);assert.equal(p.awayVenueN,20);
 assert.deepEqual(venueRates(f,[...hist,{...hist[0],id:"future",knownAt:t+1,hs:20}],t),p);
 assert.equal(venueRates(f,hist,t+1),null);
});
test("shared component preserves normalized probabilities, increases balanced draw probability",()=>{
 const a=sharedDraw(1.4,1.4,.3),b=scoreProb(1.4,1.4);assert.ok(a.draw>b.draw);
 assert.ok(Math.abs(a.win+a.draw+a.lose-1)<1e-10);assert.ok(Math.abs(a.win-a.lose)<1e-10);
 assert.throws(()=>sharedDraw(1,1,.7));
});
const startMs=t-4*D,known=t-3*D,r={sport:"축구",league:"프랑스 리그1",home:"H",away:"A",startMs,verdict:"VERIFIED",verifiedAt:known,final:{homeScore:2,awayScore:1},resultSource:"ESPN",finalProviderGameId:"123",finalEvidence:"ESPN_SCOREBOARD_FINAL",independentIdentity:[{provider:"ESPN",id:"123",scope:"축구:fra.1",observedAt:startMs-2*D,evidence:"DIRECT_ESPN_EXACT_IDENTITY"}],lineup:{status:"CONFIRMED",source:"ESPN_MATCH_SUMMARY",gameId:"123",capturedAt:startMs-30*M,home:Array.from({length:11},(_,i)=>"H"+i),away:Array.from({length:11},(_,i)=>"A"+i)}};
r.key=fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs});
test("lineup proof requires prior timestamp, exact independent ID, and unique names",()=>{
 assert.ok(lineupProof(r,t));assert.equal(lineupProof(r,startMs-65*M),null);assert.equal(lineupProof({...r,lineup:{...r.lineup,gameId:"999"}},t),null);
 assert.equal(lineupProof({...r,lineup:{...r.lineup,home:Array(11).fill("same")}},t),null);
 const target={...f,sport:r.sport,league:r.league};
 const x=priorLineups(target,[r],t);assert.equal(x.home.matches,1);assert.equal(x.away.matches,1);assert.equal(x.injuryStatusKnown,false);
 assert.equal(priorLineups(target,[r,r],t).home.matches,0);assert.equal(priorLineups(target,[{...r,verifiedAt:t+1}],t).home.matches,0);
});
