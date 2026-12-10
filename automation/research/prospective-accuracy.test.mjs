import test from "node:test";
import assert from "node:assert/strict";
import {lockProspective,prospectiveReport,researchArms,lockReserve,reserveReport} from "./prospective-accuracy.mjs";
import {ingestEvidence,publicEvidence,SCHEMA} from "./evidence.mjs";
import {scoringModel,sparseScoringModel} from "./sport-specific.mjs";
import {fixtureKey} from "./collect-first.mjs";
const M=60000,D=86400000,now=Date.parse("2026-12-07T00:00:00Z");
const f={id:"x",sport:"축구",league:"L",home:"H",away:"A",startMs:now+170*M,firstSeenAt:now-D};
const market={choices:[{side:"win",p:.65,odds:1.4},{side:"draw",p:.2,odds:4.5},{side:"lose",p:.15,odds:6}]},markets=new Map([["x",market]]);
const history=Array.from({length:50},(_,i)=>({sport:"축구",league:"L",home:i%2?"H":"A",away:i%2?"A":"H",startMs:now-(i+1)*D,verifiedAt:now-(i+1)*D+M,verdict:"VERIFIED",resultSource:"TEST",final:{homeScore:2,awayScore:1}}));
test("fixed weights and strict disagreement/coverage gate",()=>{
 const p={win:.65,draw:.2,lose:.15},q={win:.55,draw:.25,lose:.2},model={prob:q,homeN:12,awayN:12,homeVenueN:6,awayVenueN:6};
 const x=researchArms("축구",p,model,q);
 assert.ok(x.consensus);assert.ok(Math.abs(x.goalMix.win-.63)<1e-9);
 assert.equal(researchArms("축구",p,{...model,homeVenueN:4},q).consensus,null);
 assert.equal(researchArms("축구",p,model,{win:.25,draw:.3,lose:.45}).qualification,"MODEL_DISAGREEMENT");
 assert.equal(researchArms("축구",p,null,null).qualification,"INSUFFICIENT_HISTORY");
 assert.equal(researchArms("야구",{win:.65,lose:.35},null,q).legacyGoal,null);
 assert.equal(researchArms("농구",p,model,q),null);
});
test("independent per-sport start, early fallback and immutable late lock, no late/backdated capture",()=>{
 const x={...f,specificV5:{old:true},precisionV4:{old:true}};
 const a=lockProspective([x],markets,history,{},now,now);
 assert.equal(a.locked,1);assert.equal(a.activation["축구"],now);assert.equal(a.activation["야구"],undefined);
 const early=structuredClone(x.prospectiveV6.early);
 assert.equal(lockProspective([x],markets,history,a.activation,now+10*M,now+10*M).locked,0);
 assert.equal(lockProspective([x],markets,history,a.activation,now+50*M,now+50*M).locked,1);
 assert.deepEqual(x.prospectiveV6.early,early);assert.deepEqual(x.specificV5,{old:true});assert.deepEqual(x.precisionV4,{old:true});
 assert.equal(lockProspective([{...f,startMs:now+64*M}],markets,history,a.activation,now,now).locked,0);
 assert.equal(lockProspective([f],markets,history,a.activation,now,now-6*M).locked,0);
 assert.equal(lockProspective([{...f,truth:{winner:"win"}}],markets,history,a.activation,now,now).locked,0);
 assert.equal(lockProspective([{...f,sport:"농구"}],markets,history,{},now,now).locked,0);
 x.truth={winner:"win",verifiedAt:x.startMs+M};
 const report=prospectiveReport({fixtures:[x],prospectiveV6StartedAt:a.activation},x.startMs+M).bySport["축구"];
 assert.equal(report.locked,1);assert.equal(report.earlyFallback,0);assert.equal(report.strategies.market.graded,1);
 assert.equal(report.leadCompare.market.early.graded,1);assert.equal(report.leadCompare.market.standard.graded,1);
 assert.equal(report.strategies.v5.graded,report.strategies.v5.matchedMarket.graded);
 assert.equal(report.strategies.v5.paired.both+report.strategies.v5.paired.marketOnly+report.strategies.v5.paired.candidateOnly+report.strategies.v5.paired.neither,report.strategies.v5.graded);
});
test("fallback only if standard unavailable, exactly T-65 and sport-specific clock",()=>{
 const x={...f},y={...f,id:"y",startMs:now+65*M,sport:"야구"},m=new Map([...markets,["y",{choices:[{side:"win",p:.55,odds:1.7},{side:"lose",p:.45,odds:2.1}]}]]);
 const a=lockProspective([x],m,history,{},now,now);
 const b=lockProspective([y],m,history,a.activation,now,now);
 assert.equal(b.locked,1);assert.equal(y.prospectiveV6.standard.leadMinutes,65);
 const report=prospectiveReport({fixtures:[x,y],prospectiveV6StartedAt:b.activation},now+3*D);
 assert.equal(report.bySport["축구"].earlyFallback,1);assert.equal(report.bySport["축구"].deadline.missed,0);
 assert.equal(report.bySport["야구"].standard,1);
});
test("ingest integration preserves frozen decisions and publishes research-only state",()=>{
 const g={sport:"soccer",league:"L",home:"H",away:"A",gameDateMs:now+160*M,markets:[{type:"moneyline",betName:"축구 승무패",selections:market.choices.map(c=>({side:c.side,label:c.side,odds:c.odds}))}]};
 const state={schema:SCHEMA,fixtures:[],sportFocus:{version:1,sports:["축구","야구"],appliedAt:now}};
 const got=ingestEvidence(state,{ok:true,games:[g]},now,[],now,history);
 assert.equal(got.stats.prospectiveLocked,1);
 const report=publicEvidence(got.state,now).prospectiveAccuracy;
 assert.equal(report.bySport["축구"].early,1);assert.equal(report.bySport["야구"].status,"NOT_STARTED");assert.equal(report.officialChanged,false);assert.equal(report.autoPromote,false);
});

test("sparse arm improves coverage only with enough prior results; frozen V5 stays unchanged",()=>{
 const past=history.slice(0,20);
 assert.equal(scoringModel(f,past,now),null);
 assert.ok(sparseScoringModel(f,past,now)?.prob);
 assert.equal(sparseScoringModel(f,past.slice(0,11),now),null);
 assert.equal(sparseScoringModel(f,past.map(r=>({...r,verifiedAt:now+1})),now),null);
 const x={...f},a=lockProspective([x],markets,past,{},now,now);
 assert.equal(a.locked,1);
 assert.equal(x.prospectiveV6.early.v5,null);assert.ok(x.prospectiveV6.early.sparse);
 assert.equal(x.prospectiveV6.early.coverage.reason,"LEAGUE_SAMPLE_LT_30");
 assert.equal(x.prospectiveV6.early.consensus,null);
});
test("source identity must be established before lock; future verification cannot qualify",()=>{
 const x={...f},key=fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs});
 const future={key,sport:f.sport,league:f.league,home:f.home,away:f.away,startMs:f.startMs,firstSeenAt:now-D,verdict:"PENDING",lineup:{status:"CONFIRMED",source:"ESPN_MATCH_SUMMARY",gameId:"555",capturedAt:now+1}};
 lockProspective([x],markets,[...history,future],{},now,now);
 assert.equal(x.prospectiveV6.early.independentFixtureIdentityProven,false);
 const y={...f};lockProspective([y],markets,[...history,{...future,lineup:{...future.lineup,capturedAt:now-1}}],{},now,now);
 assert.equal(y.prospectiveV6.early.independentFixtureIdentityProven,true);
});

test("reserve captures only fresh 3–48h observations; V6 later selection is untouched",()=>{
 const x={...f,startMs:now+24*60*M},a=lockReserve([x],markets,history,{},now,now);
 assert.equal(a.locked,1);assert.equal(a.activation["축구"],now);assert.equal(x.prospectiveV6,undefined);assert.equal(x.reserveV1.qualification,"RESERVE_RESEARCH_ONLY");
 const saved=structuredClone(x.reserveV1);
 assert.equal(lockReserve([x],markets,history,a.activation,now+M,now+M).locked,0);
 assert.deepEqual(x.reserveV1,saved);
 const late=x.startMs-100*M,v=lockProspective([x],markets,history,{},late,late);assert.equal(v.locked,1);
 assert.deepEqual(x.reserveV1,saved);
 const rep=reserveReport({fixtures:[x],reserveV1StartedAt:a.activation,prospectiveV6StartedAt:v.activation},x.startMs+M).bySport["축구"];assert.equal(rep.withLaterV6,1);assert.equal(rep.reserveOnly,0);
});
test("reserve rejects stale quotes, expired/too-distant fixtures and excluded sports",()=>{
 for(const [x,asOf] of [[{...f,startMs:now+181*M},now-6*M],[{...f,startMs:now+180*M},now],[{...f,startMs:now+2881*M},now],[{...f,startMs:now+181*M,truth:{winner:"win"}},now],[{...f,startMs:now+181*M,sport:"농구"},now]])assert.equal(lockReserve([x],markets,history,{},now,asOf).locked,0);
});
