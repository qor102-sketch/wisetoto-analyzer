import {reservedFocusDays} from "../sport-focus.mjs";
// Separate prospective research lane. Never mutate V1/V2 or official predictions.
import {readFileSync} from "node:fs";
import {withoutNba} from "../nba-policy.mjs";
import {combinedHistory,importedHistory,advancedRatings,decision} from "./early-advanced.mjs";
import {confirmedLineup} from "./sport-shadow.mjs";
const M=60000,D=86400000,F=Number.isFinite,V="t60-resilience-v3",sports=["축구","농구","배구","야구"];
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
const leagueKey=f=>JSON.stringify([f.sport,norm(f.league)]);
const fixtureKey=f=>JSON.stringify([leagueKey(f),f.startMs,norm(f.home),norm(f.away)]);
const best=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const round=x=>F(x)?Number(x.toFixed(6)):null;
const bundles=["openfootball-epl.json","openfootball-laliga.json"].map(p=>JSON.parse(readFileSync(new URL("./history/"+p,import.meta.url),"utf8")));
const end=p=>F(p?.startedAt)&&p.startedAt>0?p.startedAt+56*D:null;
export function activateResilience(state,pilot,now){
 const e=end(pilot);return F(state.resilienceStartedAt)?state.resilienceStartedAt:F(e)&&now>=e-28*D&&now<e?now:null;
}
export function dueAudit(fixtures,activation,now,field,maxLead=85){
 const rows=withoutNba(fixtures).filter(f=>sports.includes(f.sport)&&F(f.startMs)&&F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-60*M&&f.startMs-60*M>=activation&&f.startMs-60*M<=now);
 const missed=rows.filter(f=>!f[field]),causes={};
 const details=missed.map(f=>{
  const obs=(f.snapshots??[]).filter(s=>F(s.at)&&s.at<=f.startMs-60*M);
  const window=obs.some(s=>s.at>=f.startMs-maxLead*M&&s.at<=f.startMs-65*M);
  const reason=f.firstSeenAt>f.startMs-65*M?"FIRST_SEEN_AFTER_LOCK_WINDOW":window?"WINDOW_QUOTE_RETAINED_LOCK_ABSENT":obs.length?"NO_RETAINED_WINDOW_QUOTE":"NO_RETAINED_PREDEADLINE_QUOTE";
  causes[reason]=(causes[reason]??0)+1;
  return {id:f.id,sport:f.sport,league:f.league,startMs:f.startMs,firstSeenAt:f.firstSeenAt,reason};
 });
 return {due:rows.length,missed:missed.length,causes,details:details.slice(0,100),note:"Retained snapshots are sampled every 30m and may be compacted; diagnostic evidence, not proven root cause."};
}
function regularity(f,history,cutoff){
 const current=history.base.current.get(fixtureKey(f))??[],l=current.length===1?confirmedLineup(current[0],cutoff):null;
 if(!l)return {status:"UNKNOWN"};
 const prior=history.base.leagues.get(leagueKey(f))?.rows??[];
 function team(side){
  const t=norm(f[side]),past=prior.filter(r=>norm(r.home)===t||norm(r.away)===t).sort((a,b)=>b.startMs-a.startMs).map(r=>{
   const x=confirmedLineup(r,r.startMs-1);return x?(norm(r.home)===t?x.home:x.away):null;
  }).filter(Boolean).slice(0,5);
  if(past.length<3)return {sample:past.length,regularCount:null,regularNotStarting:null};
  const counts=new Map();for(const names of past)for(const n of names)counts.set(n,(counts.get(n)??0)+1);
  const regular=[...counts].filter(([,n])=>n>=3&&n/past.length>=.6).map(([n])=>n);
  return {sample:past.length,regularCount:regular.length,regularNotStarting:regular.filter(n=>!l[side].includes(n)).length};
 }
 return {status:"CONFIRMED",home:team("home"),away:team("away"),note:"Starting continuity only; not injury or player value."};
}
function validTruth(f,cutoff){return F(f.truth?.verifiedAt)&&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<cutoff&&Object.hasOwn(f.resilienceV3.market,f.truth.winner);}
export function calibrated(p,rows,sport,asOf){
 const s=best(p),v=p[s],bucket=Math.floor(v*5);
 const g=rows.filter(f=>f.sport===sport&&f.resilienceV3?.sportMix&&f.resilienceV3.lockedAt<f.startMs-60*M&&validTruth(f,asOf)&&Math.floor(Math.max(...Object.values(f.resilienceV3.sportMix))*5)===bucket);
 if(g.length<30)return {prob:null,n:g.length};
 const hits=g.filter(f=>best(f.resilienceV3.sportMix)===f.truth.winner).length;
 const q=(hits+30*v)/(g.length+30);
 return {n:g.length,prob:Object.fromEntries(Object.keys(p).map(k=>[k,k===s?q:p[k]*(1-q)/(1-v)]))};
}
export function lockResilience(fixtures,markets,records,pilot,activation,now,asOf){
 const e=end(pilot);if(!F(activation)||!F(e)||now>=e||asOf<activation||now-asOf>5*M||asOf>now)return 0;
 const all=withoutNba(fixtures),prior=all.filter(f=>f.resilienceV3),due=all.filter(f=>!f.resilienceV3&&markets.has(f.id)&&f.startMs-now>=65*M&&f.startMs-now<=120*M);
 if(!due.length)return 0;
 const history=combinedHistory(records,asOf,activation,bundles),cache=new Map(),locked=[];
 for(const f of due){
  const k=leagueKey(f);if(!cache.has(k))cache.set(k,advancedRatings(history.groups.get(k)??[],f.sport,asOf));
  // Passing a copy disables only the older lane's already-locked guard.
  const c=decision({...f,advancedEarlyV2:null},markets.get(f.id),history,cache.get(k),now,asOf,activation,e,{maxLead:120,minTeam:3});
  if(!c)continue;
  const n=Math.min(c.home.n,c.away.n),shrink=n/(n+8),sparse=c.raw?Object.fromEntries(Object.keys(c.market).map(s=>[s,(1-shrink)*c.market[s]+shrink*c.raw[s]])):null;
  const cal=sparse?calibrated(sparse,prior,f.sport,asOf):{prob:null,n:0};
  const lineup=regularity(f,history,asOf),p=cal.prob??sparse,side=p?best(p):null;
  const sorted=p?Object.values(p).sort((a,b)=>b-a):[];
  const qualified=!!p&&n>=5&&p[side]>=.60&&sorted[0]-sorted[1]>=.10;
  f.resilienceV3={...c,version:V,raw:c.raw,sportMix:sparse,calibrated:cal.prob,calibrationN:cal.n,lineup,qualified,top1:false,
   reason:!sparse?"INSUFFICIENT_HISTORY":qualified?"QUALIFIED":"NO_PICK",rank:qualified?round(p[side]-0.12/Math.sqrt(n)):null};
  locked.push(f);
 }
 const day=f=>new Date(f.startMs+9*3600000).toISOString().slice(0,10);
 const used=new Set([...reservedFocusDays(pilot,"resilienceV3"),...all.filter(f=>f.resilienceV3?.top1).map(day)]);
 for(const f of locked.filter(f=>f.resilienceV3.qualified).sort((a,b)=>b.resilienceV3.rank-a.resilienceV3.rank||a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const d=day(f);if(!used.has(d)){f.resilienceV3.top1=true;used.add(d);}
 }
 return locked.length;
}
const arms={market:c=>c.market,sparseElo:c=>c.raw,sampleWeighted:c=>c.sportMix,calibrated:c=>c.calibrated,qualified:c=>c.qualified?(c.calibrated??c.sportMix):null,top1:c=>c.top1?(c.calibrated??c.sportMix):null};
function metric(rows,fn){let hits=0,brier=0,roi=0,loss=0;
 for(const f of rows){const c=f.resilienceV3,p=fn(c),s=best(p),y=f.truth.winner;hits+=Number(s===y);roi+=s===y?c.odds[s]-1:-1;brier+=Object.keys(p).reduce((a,k)=>a+(p[k]-Number(k===y))**2,0);loss-=Math.log(Math.max(.000001,p[y]));}
 const n=rows.length;return {graded:n,hits,hitRate:n?round(hits/n):null,unitROI:n?round(roi/n):null,brier:n?round(brier/n):null,logLoss:n?round(loss/n):null};}
function compare(rows,now){return Object.fromEntries(Object.entries(arms).map(([k,p])=>{const selected=rows.filter(f=>p(f.resilienceV3)),g=selected.filter(f=>validTruth(f,now+1));return [k,{selected:selected.length,coverage:rows.length?round(selected.length/rows.length):null,...metric(g,p),matchedMarket:metric(g,c=>c.market)}];}));}
export function basketballAudit(records,now){
 const rows=withoutNba(records).filter(r=>r.sport==="농구"),groups={};
 for(const r of rows){const k=String(r.league??"UNKNOWN"),g=groups[k]??{total:0,verified:0,pending:0,overdue6h:0,reasons:{}};
 g.total++;if(r.verdict==="VERIFIED")g.verified++;else{g.pending++;if(F(r.startMs)&&now-r.startMs>=6*3600000){g.overdue6h++;const reason=String(r.checkReason??"UNKNOWN").split(":")[0].slice(0,100);g.reasons[reason]=(g.reasons[reason]??0)+1;}}groups[k]=g;}
 return groups;
}
export function resilienceReport(state,now){
 const activation=state.resilienceStartedAt,e=end(state.pilot);if(!F(activation)||!F(e))return {status:"NOT_STARTED",version:V};
 const all=withoutNba(state.fixtures),rows=all.filter(f=>{const c=f.resilienceV3;return c?.version===V&&c.asOf>=activation&&c.asOf<=c.lockedAt&&c.lockedAt<=now&&c.lockedAt<=f.startMs-60*M&&f.startMs<e;});
 return {version:V,status:now<e?"COLLECTING":"REVIEW_REQUIRED",startedAt:activation,endsAt:e,locked:rows.length,deadline:dueAudit(all,activation,Math.min(now,e),"resilienceV3",120),
 legacyDeadline:F(state.coverageV4StartedAt)?dueAudit(all,state.coverageV4StartedAt,Math.min(now,e),"earlyShadowV1"):null,
 sources:bundles.map(b=>({league:b.league,commit:b.commit,available:importedHistory(b,now,activation).length})),
 fixturesWithImported:rows.filter(f=>f.resilienceV3.importedLeague>0).length,basketball:state.resilienceBasketball??{},
 strategies:compare(rows,now),bySport:Object.fromEntries(sports.map(s=>[s,compare(rows.filter(f=>f.sport===s),now)])),officialChanged:false,autoPromote:false,
 note:"First fresh quote T-120..T-65, no late or retrospective pick. Daily first qualifying batch, not global hindsight TOP1. Calibration begins only after 30 same-sport/bucket strictly prior outcomes."};
}
