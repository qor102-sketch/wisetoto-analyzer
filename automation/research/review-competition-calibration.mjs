import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {temperature,validProb,metric,teamStrength} from "./competition-strength.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
const [lp,rp,ap,out]=process.argv.slice(2),ledger=JSON.parse(readFileSync(lp)),state=JSON.parse(readFileSync(rp)),raw=readFileSync(ap),previous=JSON.parse(raw),now=Date.now(),D=86400000,M=60000,F=Number.isFinite;
const sides=["win","draw","lose"],cutoff=Date.parse("2026-12-01T00:00:00Z"),archiveCutoff=Date.parse("2026-10-01T00:00:00Z");
const tempGrid=[.85,1,1.1,1.25,1.5],ids=identityAudit(ledger.records,now),records=new Map(ledger.records.map(r=>[r.key,r]));
function fitTemp(g,k){if(g.length<40)return {n:g.length,t:1,reason:"INSUFFICIENT_SAMPLE"};let best=null;for(const t of tempGrid){const m=metric(g.map(r=>({...r,cal:temperature(r[k],t)})),"cal"),obj=m.logLoss+.01*(t-1)**2;if(!best||obj<best.objective)best={n:g.length,t,objective:obj,reason:"PRIOR_ONLY"};}return best;}
const frozen=[],seen=new Set();
for(const f of state.fixtures){
 if(f.sport!=="축구"||!F(f.truth?.verifiedAt)||f.truth.verifiedAt<=f.startMs||f.truth.verifiedAt>now||!sides.includes(f.truth.winner))continue;
 const k=fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs}),r=records.get(k);
 if(!r||ids.blocked.has(k)||r.verdict!=="VERIFIED"||!retainedIdentity(r,now).length||r.final?.homeScore==null||r.final?.awayScore==null)continue;
 const y=r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw";
 if(y!==f.truth.winner)continue;
 const c=[f.prospectiveV6?.standard,f.prospectiveV6?.early,f.specificV5,f.precisionV4,f.earlyShadowV1].filter(c=>c&&F(c.asOf)&&F(c.lockedAt)&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=f.startMs-65*M&&validProb(c.market)).sort((a,b)=>b.lockedAt-a.lockedAt)[0];
 if(!c||seen.has(k))continue;seen.add(k);frozen.push({key:k,league:f.league,asOf:c.asOf,verifiedAt:f.truth.verifiedAt,startMs:f.startMs,y,market:c.market});
}
const train=frozen.filter(r=>r.asOf<cutoff&&r.verifiedAt<cutoff),fit=fitTemp(train,"market"),test=frozen.filter(r=>r.asOf>=cutoff).map(r=>({...r,cal:temperature(r.market,fit.t)}));
const targeted=previous.replay.filter(r=>r.asOf>=cutoff).map(r=>({...r,calMarket:temperature(r.market,fit.t)}));
// Raw-score calibration has no bookmaker odds. Time-split simulations use
// only past event results with an explicit 48h assumed availability delay.
const archived=[];
for(const r of previous.archive){
 if(!["uefa.champions","uefa.europa","uefa.europa.conf","afc.champions","afc.cup"].includes(r.competition))continue;
 const asOf=r.startMs-65*M,m=teamStrength(r,previous.archive,asOf,{simulated:true,cross:true});
 if(!m)continue;const y=r.hs>r.as?"win":r.hs<r.as?"lose":"draw";
 archived.push({id:r.id,competition:r.competition,startMs:r.startMs,asOf,y,raw:m.prob});
}
const atrain=archived.filter(r=>r.startMs+2*D<archiveCutoff),afit=fitTemp(atrain,"raw"),atest=archived.filter(r=>r.asOf>=archiveCutoff).map(r=>({...r,cal:temperature(r.raw,afit.t)}));
const compare=(a,k1,k2)=>({original:metric(a,k1),calibrated:metric(a,k2)});
const report={schema:"competition-calibration-followup-v1",at:new Date(now).toISOString(),archiveInputSha256:createHash("sha256").update(raw).digest("hex"),notBlind:true,market:{cutoff:new Date(cutoff).toISOString(),fit,all:compare(test,"market","cal"),targeted:compare(targeted,"market","calMarket")},archiveOnly:{cutoff:new Date(archiveCutoff).toISOString(),fit:afit,test:compare(atest,"raw","cal"),historicalAvailabilitySimulated:true,noOdds:true},officialChanged:false,autoPromote:false};
writeFileSync(out,JSON.stringify({report,marketTrain:train,marketTest:test,targeted,archiveTrain:atrain,archiveTest:atest},null,2)+"\n");
console.log("CALIBRATION_FOLLOWUP "+JSON.stringify(report));
