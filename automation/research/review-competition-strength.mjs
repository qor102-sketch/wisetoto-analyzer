// Bounded source collection and explicitly retrospective replay, not a live prediction.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {fetchDirectRange,matchDirect,directLeague,retainedIdentity,identityAudit,same} from "./fixture-integrity.mjs";
import {competitionSet,normalizeFinal,dedupFinals,teamStrength,validProb,blend,temperature,metric,fitCalibration} from "./competition-strength.mjs";
const D=86400000,M=60000,H=3600000,now=Date.now(),F=Number.isFinite;
const [lp,rp,out]=process.argv.slice(2),lr=readFileSync(lp),rr=readFileSync(rp),ledger=JSON.parse(lr),study=JSON.parse(rr);
if(ledger.schema!=="wisetoto-collect-first-v1"||study.schema!=="wisetoto-market-evidence-v1"||!Array.isArray(ledger.records)||!Array.isArray(study.fixtures))throw Error("SCHEMA");
const comp=r=>r.sport==="축구"&&r.league==="일본 FA컵"?"jpn.cup":directLeague(r);
const domestic=["eng.1","esp.1","ita.1","ger.1","fra.1","jpn.1","chn.1","ned.1","aus.1"];
const allComp=[...competitionSet,...domestic],sources=[],errors=[],events=[],tasks=[];
const date=t=>new Date(t).toISOString().slice(0,10);
const targetRows=ledger.records.filter(r=>r.sport==="축구"&&allComp.includes(comp(r)));
for(const c of allComp){
 const target=competitionSet.has(c),dates=new Set();
 const local=targetRows.filter(r=>comp(r)===c).sort((a,b)=>b.startMs-a.startMs);
 for(const r of local){if(r.startMs<now-450*D||r.startMs>now+3*D)continue;dates.add(date(r.startMs));}
 const priority=[...dates].slice(0,target?24:9),supp=new Set(priority);
 if(target){
  const weekday=c==="uefa.champions"?[2,3]:c.startsWith("uefa.")?[4]:c.startsWith("afc.")?[1,2,3,4]:[3,6,0];
  // Fixed bounded discovery subset, not a complete competition season.
  for(const [lo,hi,cap] of [["2026-02-01","2026-04-30",16],["2026-08-01","2026-12-10",38]]){
   let n=0;for(let t=Date.parse(hi);t>=Date.parse(lo)&&n<cap;t-=D)if(t<=now&&weekday.includes(new Date(t).getUTCDay())&&!supp.has(date(t))){supp.add(date(t));n++;}
  }
 }
 for(const d of [...supp].slice(0,target?54:9))tasks.push({c,d});
}
if(tasks.length>405)throw Error("QUERY_BUDGET");
for(let i=0;i<tasks.length;i+=4)await Promise.all(tasks.slice(i,i+4).map(async({c,d})=>{
 try{const t=Date.parse(d+"T00:00:00Z"),x=await fetchDirectRange(c,t,t);sources.push({competition:c,date:d,url:x.url,rawCount:x.rawCount});for(const e of x.events)events.push({...e,competition:c});}
 catch(e){errors.push({competition:c,date:d,reason:String(e.message??e).slice(0,120)});}
}));
const at=Date.now(),archive=dedupFinals(events.map(e=>normalizeFinal(e,e.competition,at)).filter(Boolean)),rows=archive.rows;
const byComp=Object.fromEntries(allComp.map(c=>[c,{requests:tasks.filter(x=>x.c===c).length,successful:sources.filter(x=>x.competition===c).length,finals:rows.filter(x=>x.competition===c).length,teams:new Set(rows.filter(x=>x.competition===c).flatMap(r=>[r.home,r.away])).size}]));
const identities=identityAudit(ledger.records,at),links=[],unlinked=[];
const grouped=new Map();for(const e of events){const a=grouped.get(e.competition)??[];a.push(e);grouped.set(e.competition,a);}
for(const r of targetRows.filter(x=>competitionSet.has(comp(x)))){
 if(identities.blocked.has(r.key)){unlinked.push({key:r.key,reason:"QUARANTINED_LEDGER_ID"});continue;}
 const c=comp(r),pool=grouped.get(c)??[];
 // Existing source IDs must agree if present; names still checked independently.
 let match;
 if(c==="jpn.cup"){
  const g=pool.filter(e=>Math.abs(Date.parse(e.date)-r.startMs)<=2*H&&["home","away"].every(side=>{const t=e.competitors.find(x=>x.homeAway===side);return t&&[t.name,t.shortName].some(n=>same(r[side],n,c,t.teamId));}));
  const u=new Map(g.map(e=>[e.id,e]));if(u.size===1)match=[...u.values()][0];
 }else{const x=matchDirect(r,pool,at);if(x.identity)match=pool.find(e=>e.id===x.identity.id);}
 if(!match||archive.conflicts.includes(match.id)){unlinked.push({key:r.key,reason:"NO_UNIQUE_EXACT_SOURCE_MATCH"});continue;}
 const known=retainedIdentity(r,at).filter(x=>x.provider==="ESPN");
 if(known.some(x=>x.id!==match.id)){unlinked.push({key:r.key,reason:"EXISTING_SOURCE_ID_CONFLICT"});continue;}
 const h=match.competitors.find(t=>t.homeAway==="home"),a=match.competitors.find(t=>t.homeAway==="away");
 if(r.verdict==="VERIFIED"&&match.completed&&["STATUS_FULL_TIME","STATUS_FINAL"].includes(match.statusName)&&(Number(h.score)!==r.final?.homeScore||Number(a.score)!==r.final?.awayScore)){unlinked.push({key:r.key,reason:"SCORE_CONFLICT"});continue;}
 links.push({key:r.key,competition:c,id:match.id,startMs:r.startMs,home:r.home,away:r.away,homeId:h.teamId,awayId:a.teamId,observedAt:at});
}
const dup=new Set(links.filter((r,i)=>links.some((x,j)=>j!==i&&x.id===r.id)).map(r=>r.id)),safe=links.filter(r=>!dup.has(r.id)),byKey=new Map(safe.map(r=>[r.key,r]));
const coverage=safe.map(l=>{const f={competition:l.competition,id:l.id,home:l.homeId,away:l.awayId};const a=teamStrength(f,rows,at,{cross:false}),b=teamStrength(f,rows,at,{cross:true});return {...l,sameCompetition:!!a,crossCompetition:!!b,homeOther:b?.homeOther??0,awayOther:b?.awayOther??0,upcoming:l.startMs>=at+65*M};});
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
const map=new Map(safe.map(l=>[JSON.stringify([l.startMs,norm(l.home),norm(l.away)]),l])),replay=[],seen=new Set();
for(const f of study.fixtures){
 if(f.sport!=="축구"||!competitionSet.has(comp(f)))continue;
 const l=map.get(JSON.stringify([f.startMs,norm(f.home),norm(f.away)]));
 if(!l||seen.has(l.id)||!F(f.truth?.verifiedAt)||f.truth.verifiedAt<=f.startMs||f.truth.verifiedAt>at||!["win","draw","lose"].includes(f.truth.winner))continue;
 const final=rows.find(r=>r.id===l.id);if(!final||(final.hs>final.as?"win":final.hs===final.as?"draw":"lose")!==f.truth.winner)continue;
 const c=[f.prospectiveV6?.standard,f.prospectiveV6?.early,f.specificV5,f.precisionV4,f.earlyShadowV1].find(c=>c&&F(c.asOf)&&F(c.lockedAt)&&c.asOf<=c.lockedAt&&c.lockedAt-c.asOf<=5*M&&c.lockedAt<=f.startMs-65*M&&validProb(c.market));
 if(!c)continue;
 const target={competition:l.competition,id:l.id,home:l.homeId,away:l.awayId},a=teamStrength(target,rows,c.asOf,{simulated:true,cross:false}),b=teamStrength(target,rows,c.asOf,{simulated:true,cross:true});
 if(!b)continue;seen.add(l.id);
 replay.push({id:l.id,key:l.key,competition:l.competition,asOf:c.asOf,verifiedAt:f.truth.verifiedAt,startMs:f.startMs,y:f.truth.winner,market:c.market,same:a?.prob??null,raw:b.prob,mix20:blend(c.market,b.prob,.2),history:{home:b.homeN,away:b.awayN,homeOther:b.homeOther,awayOther:b.awayOther}});
}
replay.sort((a,b)=>a.asOf-b.asOf||a.id.localeCompare(b.id));
const cutoff=Date.parse("2026-11-20T00:00:00Z"),fit=fitCalibration(replay,cutoff),test=replay.filter(r=>r.asOf>=cutoff).map(r=>({...r,calibrated:temperature(blend(r.market,r.raw,fit.weight),fit.t)}));
const summary={schema:"competition-strength-review-v1",retrievedAt:new Date(at).toISOString(),historicalPublicationVerified:false,trainingApproved:false,notCompleteSeason:true,retrospectiveOnly:true,requests:tasks.length,successful:sources.length,errors:errors.length,byCompetition:byComp,finals:rows.length,teams:new Set(rows.flatMap(r=>[r.home,r.away])).size,conflicts:archive.conflicts.length,linked:safe.length,unlinked:unlinked.length,duplicateLinked:dup.size,coverage:{same:coverage.filter(x=>x.sameCompetition).length,cross:coverage.filter(x=>x.crossCompetition).length,withOther:coverage.filter(x=>x.homeOther+x.awayOther>0).length,upcoming:coverage.filter(x=>x.upcoming).length,upcomingCross:coverage.filter(x=>x.upcoming&&x.crossCompetition).length},replayMatched:replay.length,calibrationCutoff:new Date(cutoff).toISOString(),calibration:fit,test:{market:metric(test,"market"),raw:metric(test,"raw"),mix20:metric(test,"mix20"),calibrated:metric(test,"calibrated")},sameCohort:{same:metric(test.filter(r=>r.same),"same"),cross:metric(test.filter(r=>r.same),"raw"),market:metric(test.filter(r=>r.same),"market")},officialChanged:false,autoPromote:false,inputHashes:{ledger:createHash("sha256").update(lr).digest("hex"),research:createHash("sha256").update(rr).digest("hex")}};
writeFileSync(out,JSON.stringify({summary,archive:rows,sources,errors,links:safe,unlinked,coverage,replay,test},null,2)+"\n");
console.log("COMPETITION_STRENGTH_REVIEW "+JSON.stringify(summary));
