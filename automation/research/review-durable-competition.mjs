// Read-only evaluation: actual frozen quotes + permitted archived match data.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {resolveStrength} from "./competition-prospective.mjs";
import {teamStrength,metric,temperature,validProb} from "./competition-strength.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {fixtureKey} from "./collect-first.mjs";
const [lp,rp,jp,out]=process.argv.slice(2),lr=readFileSync(lp),rr=readFileSync(rp),ledger=JSON.parse(lr),state=JSON.parse(rr),a=loadCompetitionArchive(),now=Date.now(),D=86400000,M=60000,F=Number.isFinite;
if(ledger.schema!=="wisetoto-collect-first-v1"||state.schema!=="wisetoto-market-evidence-v1")throw Error("SCHEMA");
const league={"UEFA 챔피언스리그":"uefa.champions","UEFA 유로파리그":"uefa.europa","UEFA 컨퍼런스리그":"uefa.europa.conf","AFC 챔피언스리그 엘리트":"afc.champions","AFC 챔피언스리그2":"afc.cup","일본 FA컵":"jpn.cup"},ks=Object.keys(league),audit=identityAudit(ledger.records,now),rmap=new Map(ledger.records.map(r=>[r.key,r]));
const upcoming=state.fixtures.filter(f=>f.sport==="축구"&&ks.includes(f.league)&&f.startMs>=now+65*M&&f.startMs<=now+7*D).map(f=>{
 const r=rmap.get(fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs})),proof=r&&!audit.blocked.has(r.key)&&retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI");
 const m=resolveStrength(f,now,a);return {id:f.id,league:f.league,startMs:f.startMs,home:f.home,away:f.away,reason:m.reason,baseline:m.baseline??null,independentIdentity:!!proof,eligibleCandidate:m.reason==="MODELED"&&!!proof};
});
const cut=Date.parse("2026-12-01T00:00:00Z"),frozen=[],seen=new Set();
for(const f of state.fixtures){
 if(f.sport!=="축구"||!ks.includes(f.league)||!F(f.truth?.verifiedAt)||f.truth.verifiedAt<=f.startMs||f.truth.verifiedAt>now)continue;
 const k=fixtureKey({sport:f.sport,home:f.home,away:f.away,gameDateMs:f.startMs}),r=rmap.get(k);
 if(!r||r.verdict!=="VERIFIED"||audit.blocked.has(k)||seen.has(k)||!retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI")||!Number.isInteger(r.final?.homeScore)||!Number.isInteger(r.final?.awayScore))continue;
 const y=r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw";if(y!==f.truth.winner)continue;
 const c=[f.prospectiveV6?.standard,f.prospectiveV6?.early,f.specificV5,f.precisionV4,f.earlyShadowV1].filter(c=>c&&F(c.asOf)&&F(c.lockedAt)&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=f.startMs-65*M&&validProb(c.market)).sort((a,b)=>b.lockedAt-a.lockedAt)[0];
 if(!c)continue;seen.add(k);frozen.push({key:k,league:f.league,asOf:c.asOf,verifiedAt:f.truth.verifiedAt,y,market:c.market});
}
function fitTemp(rows,k){
 if(rows.length<40)return {n:rows.length,t:1,reason:"INSUFFICIENT_SAMPLE"};
 let best=null;for(const t of [.85,1,1.1,1.25,1.5]){const m=metric(rows.map(r=>({...r,cal:temperature(r[k],t)})),"cal"),o=m.logLoss+.01*(t-1)**2;if(!best||o<best.objective)best={n:rows.length,t,objective:o,reason:"PRIOR_ONLY"};}return best;
}
const calibration=Object.fromEntries(ks.map(l=>{
 const g=frozen.filter(r=>r.league===l),train=g.filter(r=>r.asOf<cut&&r.verifiedAt<cut),fit=fitTemp(train,"market"),test=g.filter(r=>r.asOf>=cut).map(r=>({...r,cal:temperature(r.market,fit.t)}));
 return [l,{fit,test:metric(test,"market"),calibrated:metric(test,"cal")}];
}));
// Raw score replay has no odds, uses an explicit simulated 48h result lag.
const replay=[],tc=Date.parse("2025-09-01T00:00:00Z");
for(const r of a.rows.filter(r=>r.competition==="uefa.champions")){
 const asOf=r.startMs-D-65*M,p=teamStrength(r,a.rows,asOf,{historyDays:730,pooledBase:true,simulated:true});
 if(p)replay.push({id:r.id,asOf,startMs:r.startMs,y:r.hs>r.as?"win":r.hs===r.as?"draw":"lose",raw:p.prob});
}
const train=replay.filter(r=>r.startMs+2*D<tc),fit=fitTemp(train,"raw"),test=replay.filter(r=>r.asOf>=tc).map(r=>({...r,cal:temperature(r.raw,fit.t)}));
// JFA reviewed score facts only, not a settlement mutation or payout grade.
const j=JSON.parse(readFileSync(jp));if(j.summary?.schema!=="jfa-cup-regulation-review-v1")throw Error("JFA_SCHEMA");
const jfa=[];
for(const p of j.rows){
 const r=rmap.get(p.link?.key);
 if(!r||r.league!=="일본 FA컵"||r.sport!=="축구"||r.startMs!==p.startMs||audit.blocked.has(r.key)||!Number.isInteger(p.hs)||!Number.isInteger(p.as)||p.hs<0||p.as<0||p.hs>30||p.as>30||!Number.isFinite(p.knownAt)||p.knownAt>now)continue;
 const n=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
 if(n(r.home)!==n(p.homeKo)||n(r.away)!==n(p.awayKo))continue;
 const status=r.verdict==="PENDING"?"REGULATION_RESULT_PROPOSED":r.verdict==="VERIFIED"&&r.final?.homeScore===p.hs&&r.final?.awayScore===p.as?"ALREADY_MATCHED":"EXISTING_RESULT_CONFLICT";
 jfa.push({key:r.key,gameId:p.sourceGameId,regulation:{home:p.hs,away:p.as},extraTime:p.extraTime,penalties:!!p.penalties,status,source:p.url,sourceSha256:p.sourceSha256,rule:"https://m.betman.co.kr/main/mainPage/gameguide/proto.do"});
}
const summary={schema:"durable-competition-review-v1",at:new Date(now).toISOString(),archive:{files:a.files,originalMatchLines:a.files.reduce((s,r)=>s+r.total,0),parsedRows:a.archiveRows.length,regulationRows:a.archiveRows.filter(r=>r.regulationConfirmed).length,domesticRows:a.domesticRows.length,eligibleRows:a.rows.length,uniqueClubs:a.clubCount,duplicateIds:a.duplicateIds,sourceHash:a.sourceHash,knownAt:new Date(a.knownAt).toISOString()},upcoming:{total:upcoming.length,modeled:upcoming.filter(r=>r.reason==="MODELED").length,eligible:upcoming.filter(r=>r.eligibleCandidate).length,byLeague:Object.fromEntries(ks.map(k=>[k,{n:upcoming.filter(r=>r.league===k).length,modeled:upcoming.filter(r=>r.league===k&&r.reason==="MODELED").length,eligible:upcoming.filter(r=>r.league===k&&r.eligibleCandidate).length}]))},calibration:{cutoff:new Date(cut).toISOString(),frozen:frozen.length,byLeague:calibration},archiveReplay:{cutoff:new Date(tc).toISOString(),historicalAvailabilitySimulated:true,noOdds:true,fit,raw:metric(test,"raw"),calibrated:metric(test,"cal")},jfa:{linked:jfa.length,pendingProposals:jfa.filter(r=>r.status==="REGULATION_RESULT_PROPOSED").length,conflicts:jfa.filter(r=>r.status==="EXISTING_RESULT_CONFLICT").length,extraTime:jfa.filter(r=>r.extraTime).length,penalties:jfa.filter(r=>r.penalties).length,officialSettlementNotInferred:true},officialChanged:false,autoPromote:false,inputHashes:{ledger:createHash("sha256").update(lr).digest("hex"),research:createHash("sha256").update(rr).digest("hex")}};
writeFileSync(out,JSON.stringify({summary,upcoming,frozen,replayTrain:train,replayTest:test,jfa},null,2)+"\n");console.log("DURABLE_COMPETITION_REVIEW "+JSON.stringify(summary));
