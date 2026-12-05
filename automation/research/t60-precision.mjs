import {reservedFocusDays} from "../sport-focus.mjs";
// Prospective precision lane: do not overwrite any legacy decision or truth.
import {readFileSync} from "node:fs";
import {withoutNba} from "../nba-policy.mjs";
import {combinedHistory,importedHistory,advancedRatings,decision} from "./early-advanced.mjs";
const M=60000,D=86400000,F=Number.isFinite,V="t60-precision-v4",sports=["축구","농구","배구","야구"];
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
const leagueKey=f=>JSON.stringify([f.sport,norm(f.league)]);
const best=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const round=x=>F(x)?Number(x.toFixed(6)):null;
const bundles=["openfootball-epl.json","openfootball-laliga.json","openfootball-seriea.json","openfootball-bundesliga.json","openfootball-ligue1.json"].map(p=>JSON.parse(readFileSync(new URL("./history/"+p,import.meta.url),"utf8")));
const end=p=>F(p?.startedAt)&&p.startedAt>0?p.startedAt+56*D:null;
const blend=(m,p,w)=>Object.fromEntries(Object.keys(m).map(k=>[k,(1-w)*m[k]+w*p[k]]));
const brier=(p,y)=>Object.keys(p).reduce((a,k)=>a+(p[k]-Number(k===y))**2,0);
const fixed=["mix10","mix20","mix35"];
export function activatePrecision(state,pilot,now){const e=end(pilot);return F(state.precisionStartedAt)?state.precisionStartedAt:F(e)&&now>=e-28*D&&now<e?now:null;}
function valid(f,activation,asOf){
 const c=f.precisionV4;
 return c?.version===V&&F(c.asOf)&&F(c.lockedAt)&&c.asOf>=activation&&c.asOf<=c.lockedAt&&c.lockedAt<=f.startMs-65*M&&
  F(f.truth?.verifiedAt)&&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<asOf&&Object.hasOwn(c.market,f.truth.winner);
}
export function chooseWeight(rows,sport,activation,asOf){
 // Compare fixed arms on EXACTLY the same strictly prior graded fixtures.
 const g=rows.filter(f=>f.sport===sport&&valid(f,activation,asOf)&&fixed.every(k=>f.precisionV4[k]));
 if(g.length<30)return {arm:"market",n:g.length,reason:"INSUFFICIENT_PAIRED_HISTORY",scores:{}};
 const scores={};
 for(const k of fixed){
  const diff=g.map(f=>brier(f.precisionV4.market,f.truth.winner)-brier(f.precisionV4[k],f.truth.winner));
  const mean=diff.reduce((a,b)=>a+b,0)/diff.length;
  const se=Math.sqrt(diff.reduce((a,b)=>a+(b-mean)**2,0)/(diff.length-1)/diff.length);
  // Conservative heuristic guard, not a formal multiplicity-corrected test.
  scores[k]={gain:round(mean),lower:round(mean-2*se)};
 }
 const arm=fixed.filter(k=>scores[k].lower>.005).sort((a,b)=>scores[b].lower-scores[a].lower||fixed.indexOf(a)-fixed.indexOf(b))[0]??"market";
 return {arm,n:g.length,reason:arm==="market"?"NO_CLEAR_PAIRED_GAIN":"PRIOR_PAIRED_GAIN",scores};
}
export function calibrate(p,rows,sport,arm,activation,asOf){
 const side=best(p),v=p[side],bucket=Math.floor(v*5);
 const g=rows.filter(f=>f.sport===sport&&valid(f,activation,asOf)&&f.precisionV4[arm]&&
  Math.floor(Math.max(...Object.values(f.precisionV4[arm]))*5)===bucket);
 if(g.length<30)return {prob:null,n:g.length};
 const hits=g.filter(f=>best(f.precisionV4[arm])===f.truth.winner).length;
 // Estimate observed minus predicted confidence rather than forcing empirical hit rate onto every item.
 const avg=g.reduce((n,f)=>n+Math.max(...Object.values(f.precisionV4[arm])),0)/g.length;
 const adjustment=Math.max(-.08,Math.min(.08,(hits/g.length-avg)*g.length/(g.length+40)));
 const q=Math.max(.01,Math.min(.99,v+adjustment));
 return {n:g.length,prob:Object.fromEntries(Object.keys(p).map(k=>[k,k===side?q:p[k]*(1-q)/(1-v)]))};
}
// Compare independent scoring and Elo signals without treating agreement as proof.
export function goalSignals(c,n){
 const shrink=n/(n+8),goal=c.goals??null;
 const goalMix20=goal?blend(c.market,goal,.20*shrink):null;
 const goalMix35=goal?blend(c.market,goal,.35*shrink):null;
 const ensemble=c.raw&&goal?blend(c.market,blend(c.raw,goal,.5),.35*shrink):null;
 const agreement=!!c.raw&&!!goal&&best(c.market)===best(c.raw)&&best(c.market)===best(goal);
 return {goalMix20,goalMix35,ensemble,agreement};
}
export function lockPrecision(fixtures,markets,records,pilot,activation,now,asOf){
 const e=end(pilot);
 if(!F(activation)||!F(e)||!F(asOf)||!F(now)||asOf<activation||asOf>now||now-asOf>5*M||now>=e)return {locked:0,observed:0};
 const all=withoutNba(fixtures),prior=all.filter(f=>f.precisionV4),due=all.filter(f=>!f.precisionV4&&!f.truth&&sports.includes(f.sport)&&f.startMs<e&&f.startMs-now>=65*M&&f.startMs-now<=120*M);
 if(!due.length)return {locked:0,observed:0};
 let observed=0;
 for(const f of due){
  // Only current successful fresh-feed observations, no claim about missing runner ticks.
  const old=f.precisionWindow??{first:now,last:null,scans:0,marketPresent:0};
  if(old.last===now)continue;
  f.precisionWindow={...old,last:now,scans:old.scans+1,marketPresent:old.marketPresent+Number(markets.has(f.id))};observed++;
 }
 const candidates=due.filter(f=>markets.has(f.id));if(!candidates.length)return {locked:0,observed};
 const history=combinedHistory(records,asOf,activation,bundles),cache=new Map(),locked=[],choices=new Map();
 for(const f of candidates){
  const k=leagueKey(f);if(!cache.has(k))cache.set(k,advancedRatings(history.groups.get(k)??[],f.sport,asOf));
  const c=decision({...f,advancedEarlyV2:null},markets.get(f.id),history,cache.get(k),now,asOf,activation,e,{maxLead:120,minTeam:3});
  if(!c)continue;
  const n=Math.min(c.home.n,c.away.n),shrink=n/(n+8);
  // Fixed arms cap model influence even with large team histories.
  const arms=Object.fromEntries(fixed.map((k,i)=>[k,c.raw?blend(c.market,c.raw,[.10,.20,.35][i]*shrink):null]));
  if(!choices.has(f.sport))choices.set(f.sport,chooseWeight(prior,f.sport,activation,asOf));
  const learned=choices.get(f.sport),arm=c.raw?learned.arm:"market",p=arm==="market"?c.market:arms[arm];
  const goal=goalSignals(c,n);
  const cal=calibrate(p,prior,f.sport,arm,activation,asOf),adjusted=cal.prob??p;
  const side=best(adjusted),marketSide=best(c.market),values=Object.values(adjusted).sort((a,b)=>b-a);
  // Research candidate only. No forced pick, no claim of positive expected return.
  const qualified=!!c.raw&&n>=5&&side===marketSide&&adjusted[side]>=.60&&values[0]-values[1]>=.10;
  const rank=qualified?round(Math.min(adjusted[side],c.market[side])-.12/Math.sqrt(n)):null;
  f.precisionV4={version:V,lockedAt:now,asOf,leadMinutes:c.leadMinutes,market:c.market,odds:c.odds,raw:c.raw,...arms,
   adaptive:p,arm,learning:learned,calibrated:cal.prob,calibrationN:cal.n,homeN:c.home.n,awayN:c.away.n,
   importedLeague:c.importedLeague,lineup:c.lineup,qualified,top1:false,rank,goalModel:c.goals,...goal,
   strictConsensus:qualified&&goal.agreement&&side===best(c.market),strictEloAgreement:qualified&&!!c.raw&&best(c.raw)===side};
  locked.push(f);
 }
 const day=f=>new Date(f.startMs+9*3600000).toISOString().slice(0,10);
 const used=new Set([...reservedFocusDays(pilot,"precisionV4"),...all.filter(f=>f.precisionV4?.top1).map(day)]);
 for(const f of locked.filter(f=>f.precisionV4.qualified).sort((a,b)=>b.precisionV4.rank-a.precisionV4.rank||a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const d=day(f);if(!used.has(d)){f.precisionV4.top1=true;used.add(d);}
 }
 return {locked:locked.length,observed};
}
const arms={market:c=>c.market,rawElo:c=>c.raw,goalModel:c=>c.goalModel,goalMix20:c=>c.goalMix20,goalMix35:c=>c.goalMix35,ensemble:c=>c.ensemble,mix10:c=>c.mix10,mix20:c=>c.mix20,mix35:c=>c.mix35,adaptive:c=>c.adaptive,adaptiveWithHistory:c=>c.raw?c.adaptive:null,
 strictConsensus:c=>c.strictConsensus?(c.calibrated??c.adaptive):null,strictEloAgreement:c=>c.strictEloAgreement?(c.calibrated??c.adaptive):null,
 calibrated:c=>c.calibrated,qualified:c=>c.qualified?(c.calibrated??c.adaptive):null,top1:c=>c.top1?(c.calibrated??c.adaptive):null};
function metric(rows,fn){let hits=0,bs=0,loss=0,roi=0;
 for(const f of rows){const p=fn(f.precisionV4),y=f.truth.winner;const side=best(p);hits+=Number(side===y);roi+=side===y?f.precisionV4.odds[side]-1:-1;bs+=brier(p,y);loss-=Math.log(Math.max(.000001,p[y]));}
 const n=rows.length,r=n?hits/n:0,z=1.6448536269514722,d=1+z*z/Math.max(1,n),mid=(r+z*z/(2*Math.max(1,n)))/d,half=z*Math.sqrt(r*(1-r)/Math.max(1,n)+z*z/(4*Math.max(1,n)**2))/d;
 return {graded:n,hits,hitRate:n?round(r):null,hitInterval90:n?[round(Math.max(0,mid-half)),round(Math.min(1,mid+half))]:null,unitROI:n?round(roi/n):null,brier:n?round(bs/n):null,logLoss:n?round(loss/n):null};}
function compare(rows,activation,now){return Object.fromEntries(Object.entries(arms).map(([k,p])=>{const selected=rows.filter(f=>p(f.precisionV4)),g=selected.filter(f=>valid(f,activation,now+1));const m=metric(g,p),market=metric(g,c=>c.market);return [k,{selected:selected.length,coverage:rows.length?round(selected.length/rows.length):null,...m,matchedMarket:market,pairedBrierGain:m.graded?round(market.brier-m.brier):null}];}));}
export function deadlinePrecision(fixtures,activation,now,e){
 const due=withoutNba(fixtures).filter(f=>sports.includes(f.sport)&&F(f.startMs)&&F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-60*M&&f.startMs-60*M>=activation&&f.startMs<e&&f.startMs-60*M<=now);
 const missed=due.filter(f=>!f.precisionV4),causes={};
 for(const f of missed){const w=f.precisionWindow,k=!w?.scans?"NO_FRESH_SCAN_OBSERVED_IN_WINDOW":!w.marketPresent?"FRESH_SCAN_NO_VALID_MARKET":"MARKET_PRESENT_BUT_LOCK_ABSENT";causes[k]=(causes[k]??0)+1;}
 return {due:due.length,missed:missed.length,causes,note:"Fresh scans only; no evidence of cause during unobserved or failed scans. Unseen fixtures excluded."};
}
export function precisionReport(state,now){
 const activation=state.precisionStartedAt,e=end(state.pilot);if(!F(activation)||!F(e))return {version:V,status:"NOT_STARTED"};
 const all=withoutNba(state.fixtures),rows=all.filter(f=>{const c=f.precisionV4;return c?.version===V&&F(c.asOf)&&F(c.lockedAt)&&c.asOf>=activation&&c.asOf<=c.lockedAt&&c.lockedAt<=now&&c.lockedAt<=f.startMs-65*M&&f.startMs<e;});
 return {version:V,status:now<e?"COLLECTING":"REVIEW_REQUIRED",startedAt:activation,endsAt:e,locked:rows.length,deadline:deadlinePrecision(all,activation,now,e),
 sources:bundles.map(b=>({league:b.league,commit:b.commit,available:importedHistory(b,now,activation).length})),fixturesWithImported:rows.filter(f=>f.precisionV4.importedLeague>0).length,
 armCounts:Object.fromEntries(["market",...fixed].map(k=>[k,rows.filter(f=>f.precisionV4.arm===k).length])),
 historyCoverage:Object.fromEntries([...new Set(rows.map(f=>f.league))].map(l=>{const g=rows.filter(f=>f.league===l);return [l,{locked:g.length,modeled:g.filter(f=>f.precisionV4.raw).length,imported:g.filter(f=>f.precisionV4.importedLeague>0).length,insufficientHistory:g.filter(f=>!f.precisionV4.raw).length}]})),
 strategies:compare(rows,activation,now),bySport:Object.fromEntries(sports.map(s=>[s,compare(rows.filter(f=>f.sport===s),activation,now)])),
 officialChanged:false,autoPromote:false,note:"Independent prospective experiment. Fixed capped model arms, market fallback, strictly prior paired learning and calibration. Daily first qualifying batch only."};
}
