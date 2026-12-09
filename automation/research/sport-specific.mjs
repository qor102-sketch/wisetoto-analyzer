// Independent, strictly prospective football/baseball experiment.
import {readFileSync} from "node:fs";
import {combinedHistory,advancedRatings,decision} from "./early-advanced.mjs";
const D=86400000,M=60000,F=Number.isFinite,V="sport-specific-v5",sports=["축구","야구"];
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
const key=f=>JSON.stringify([f.sport,norm(f.league)]);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),round=x=>F(x)?Number(x.toFixed(6)):null;
const best=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const mix=(p,q,w)=>Object.fromEntries(Object.keys(p).map(k=>[k,(1-w)*p[k]+w*q[k]]));
const bundles=["epl","laliga","seriea","bundesliga","ligue1"].map(n=>JSON.parse(readFileSync(new URL("./history/openfootball-"+n+".json",import.meta.url),"utf8")));
export function activateSpecific(state,now){return F(state.specificStartedAt)?state.specificStartedAt:state.sportFocus?.version===1?now:null;}
function scoringHistory(f,rows,asOf){
 return rows.filter(r=>r.sport===f.sport&&key(r)===key(f)&&F(r.startMs)&&r.startMs<asOf&&r.startMs>=asOf-450*D&&
   (r.featureDateOnly?r.startMs+2*D<=asOf&&F(r.knownAt)&&r.knownAt<=asOf:F(r.verifiedAt)&&r.verifiedAt>r.startMs&&r.verifiedAt<asOf)&&
   [r.final?.homeScore,r.final?.awayScore].every(x=>Number.isInteger(x)&&x>=0));
}
export function scoringCoverage(f,rows,asOf){
 if(!sports.includes(f.sport)||!F(asOf)||!norm(f.home)||!norm(f.away)||norm(f.home)===norm(f.away))return {reason:"INVALID_FIXTURE"};
 const g=scoringHistory(f,rows,asOf),n=name=>g.filter(r=>norm(r.home)===norm(name)||norm(r.away)===norm(name)).length;
 const w=r=>Math.pow(.5,(asOf-r.startMs)/(f.sport==="축구"?90*D:60*D)),total=g.reduce((a,r)=>a+w(r),0);
 const homeN=n(f.home),awayN=n(f.away),leagueN=g.length;
 const lh=total?g.reduce((a,r)=>a+w(r)*r.final.homeScore,0)/total:0,la=total?g.reduce((a,r)=>a+w(r)*r.final.awayScore,0)/total:0;
 const reason=leagueN<30?"LEAGUE_SAMPLE_LT_30":total<8?"RECENCY_WEIGHT_LT_8":lh<.15||la<.15?"LOW_LEAGUE_SCORING":homeN<5&&awayN<5?"BOTH_TEAMS_LT_5":homeN<5?"HOME_TEAM_LT_5":awayN<5?"AWAY_TEAM_LT_5":"MODELED";
 return {reason,leagueN,homeN,awayN,weightedN:round(total),imported:g.filter(r=>r.featureDateOnly).length};
}
export function scoringModel(f,rows,asOf){return scoreProfile(f,rows,asOf,{leagueMin:30,weightMin:8,teamMin:5,shrink:6});}
// Exploratory separate sparse-history arm; stronger shrink and minimum data, never changes V5.
export function sparseScoringModel(f,rows,asOf){return scoreProfile(f,rows,asOf,{leagueMin:12,weightMin:5,teamMin:3,shrink:12});}
function scoreProfile(f,rows,asOf,{leagueMin,weightMin,teamMin,shrink}){
 if(!sports.includes(f.sport)||!F(asOf)||!norm(f.home)||!norm(f.away)||norm(f.home)===norm(f.away))return null;
 // Same eligible history and thresholds as V5; no model change.
 const g=scoringHistory(f,rows,asOf);
 if(g.length<leagueMin)return null;
 const weighted=g.map(r=>({...r,w:Math.pow(.5,(asOf-r.startMs)/(f.sport==="축구"?90*D:60*D))}));
 const total=weighted.reduce((n,r)=>n+r.w,0);if(total<weightMin)return null;
 const lh=weighted.reduce((n,r)=>n+r.w*r.final.homeScore,0)/total,la=weighted.reduce((n,r)=>n+r.w*r.final.awayScore,0)/total;
 if(lh<.15||la<.15)return null;
 const team=(name,venue)=>{
  const n=norm(name),all=weighted.filter(r=>norm(r.home)===n||norm(r.away)===n),home=venue==="home";
  const here=all.filter(r=>norm(r[venue])===n);
  const factor=(arr,attack,prior)=>{let sum=0,w=0;
   for(const r of arr){const h=norm(r.home)===n,actual=attack?(h?r.final.homeScore:r.final.awayScore):(h?r.final.awayScore:r.final.homeScore);
    const baseline=attack?(h?lh:la):(h?la:lh);sum+=r.w*actual/baseline;w+=r.w;}
   return (sum+shrink*prior)/(w+shrink);};
  return {n:all.length,venueN:here.length,attack:factor(here,true,factor(all,true,1)),defense:factor(here,false,factor(all,false,1))};
 };
 const h=team(f.home,"home"),a=team(f.away,"away");if(Math.min(h.n,a.n)<teamMin)return null;
 const base=f.neutral===true?(lh+la)/2:null,cap=f.sport==="축구"?5:12;
 const lambdaHome=clamp((base??lh)*h.attack*a.defense,.15,cap),lambdaAway=clamp((base??la)*a.attack*h.defense,.15,cap);
 const poisson=l=>{const p=[Math.exp(-l)];for(let i=1;i<=40;i++)p.push(p[i-1]*l/i);const z=p.reduce((x,y)=>x+y,0);return p.map(x=>x/z);};
 const x=poisson(lambdaHome),y=poisson(lambdaAway),p={win:0,draw:0,lose:0};
 for(let i=0;i<x.length;i++)for(let j=0;j<y.length;j++)p[i>j?"win":i===j?"draw":"lose"]+=x[i]*y[j];
 let prob;
 if(f.sport==="축구"){
  // League-level empirical draw shrink, capped; not a fitted Dixon-Coles model.
  const drawRate=weighted.reduce((n,r)=>n+r.w*Number(r.final.homeScore===r.final.awayScore),0)/total;
  const target=clamp((total*drawRate+30*.25)/(total+30),.12,.40);
  const d=clamp(p.draw+.25*(target-p.draw),.05,.55);
  prob={win:p.win*(1-d)/(1-p.draw),draw:d,lose:p.lose*(1-d)/(1-p.draw)};
 }else{
  // Two-way moneyline only. Conditional decisive result, no predicted tie settlement.
  const z=p.win+p.lose;prob={win:p.win/z,lose:p.lose/z};
 }
 return {prob,lambdaHome,lambdaAway,leagueHome:lh,leagueAway:la,leagueN:g.length,homeN:h.n,awayN:a.n,homeVenueN:h.venueN,awayVenueN:a.venueN,imported:g.filter(r=>r.featureDateOnly).length};
}
export function lockSpecific(fixtures,markets,records,activation,now,asOf){
 const end=activation+28*D;
 if(![activation,now,asOf].every(F)||asOf<activation||asOf>now||now-asOf>5*M||now>=end)return 0;
 const due=fixtures.filter(f=>sports.includes(f.sport)&&!f.specificV5&&!f.truth&&markets.has(f.id)&&f.startMs-now>=65*M&&f.startMs-now<=120*M&&f.startMs<end);
 if(!due.length)return 0;
 const history=combinedHistory(records,asOf,activation,bundles),cache=new Map();let count=0;
 for(const f of due){
  const k=key(f),rows=history.groups.get(k)??[];
  if(!cache.has(k))cache.set(k,advancedRatings(rows,f.sport,asOf));
  const c=decision({...f,advancedEarlyV2:null},markets.get(f.id),history,cache.get(k),now,asOf,activation,end,{maxLead:120,minTeam:3});
  if(!c)continue;
  const model=scoringModel(f,rows,asOf),prob=model?.prob??null;
  const w=model?Math.min(model.homeN,model.awayN)/(Math.min(model.homeN,model.awayN)+10):0;
  f.specificV5={version:V,asOf,lockedAt:now,market:c.market,odds:c.odds,legacyGoal:c.goals,model:prob,features:model,
   mix20:prob?mix(c.market,prob,.20*w):null,mix50:prob?mix(c.market,prob,.50*w):null,reason:prob?"MODELED":"INSUFFICIENT_HISTORY",coverageDiagnostic:scoringCoverage(f,rows,asOf),officialChanged:false};
  count++;
 }
 return count;
}
const arms=["market","legacyGoal","model","mix20","mix50"];
function metric(rows,arm){
 let hits=0,brier=0,roi=0,loss=0;
 for(const f of rows){const c=f.specificV5,p=c[arm],y=f.truth.winner,s=best(p);hits+=Number(s===y);roi+=s===y?c.odds[s]-1:-1;
 brier+=Object.keys(p).reduce((n,k)=>n+(p[k]-Number(k===y))**2,0);loss-=Math.log(Math.max(1e-6,p[y]));}
 const n=rows.length;return {graded:n,hits,hitRate:n?round(hits/n):null,brier:n?round(brier/n):null,unitROI:n?round(roi/n):null,logLoss:n?round(loss/n):null};
}
export function specificDeadline(fixtures,a,now){
 if(!F(a))return null;
 const end=a+28*D,due=(fixtures??[]).filter(f=>sports.includes(f.sport)&&F(f.firstSeenAt)&&f.firstSeenAt<=f.startMs-60*M&&f.startMs-60*M>=a&&f.startMs-60*M<=now&&f.startMs<end);
 return {due:due.length,missed:due.filter(f=>!f.specificV5).length};
}
// New diagnostic, preserving existing locks and the legacy report denominator.
export function strictSpecificDeadline(fixtures,a,now){
 if(![a,now].every(F))return null;
 const end=a+28*D,due=(fixtures??[]).filter(f=>sports.includes(f.sport)&&F(f.firstSeenAt)&&F(f.startMs)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<end);
 const valid=f=>{const c=f.specificV5;return c?.version===V&&F(c.asOf)&&F(c.lockedAt)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt<=now&&c.lockedAt<=f.startMs-65*M;};
 return {cutoffMinutes:65,due:due.length,missed:due.filter(f=>!valid(f)).length};
}
function coverageSummary(rows){
 const byLeague={},byReason={};
 for(const f of rows){
  const c=f.specificV5,k=key(f),reason=c.model?"MODELED":c.coverageDiagnostic?.reason??"LEGACY_UNDIAGNOSED";
  const l=byLeague[k]??={sport:f.sport,league:f.league,locked:0,modeled:0,reasons:{}};
  l.locked++;l.modeled+=Number(!!c.model);l.reasons[reason]=(l.reasons[reason]??0)+1;byReason[reason]=(byReason[reason]??0)+1;
 }
 return {byReason,byLeague:Object.values(byLeague),retrospectiveDiagnostics:false};
}
export function specificReport(state,now){
 const a=state.specificStartedAt;if(!F(a))return {version:V,status:"NOT_STARTED"};
 const end=a+28*D,rows=(state.fixtures??[]).filter(f=>{const c=f.specificV5;return sports.includes(f.sport)&&c?.version===V&&F(c.asOf)&&F(c.lockedAt)&&c.asOf>=a&&c.asOf<=c.lockedAt&&c.lockedAt<=now&&c.lockedAt<=f.startMs-65*M&&f.startMs<end;});
 const compare=g=>Object.fromEntries(arms.map(arm=>{const selected=g.filter(f=>f.specificV5[arm]),graded=selected.filter(f=>F(f.truth?.verifiedAt)&&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<=now&&Object.hasOwn(f.specificV5.market,f.truth.winner));return [arm,{selected:selected.length,...metric(graded,arm),matchedMarket:metric(graded,"market"),matchedLegacyGoal:metric(graded.filter(f=>f.specificV5.legacyGoal),"legacyGoal"),sameLegacySubset:metric(graded.filter(f=>f.specificV5.legacyGoal),arm)}];}));
 return {version:V,status:now<end?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:end,locked:rows.length,modeled:rows.filter(f=>f.specificV5.model).length,deadline:specificDeadline(state.fixtures,a,now),strictDeadline:strictSpecificDeadline(state.fixtures,a,now),coverage:coverageSummary(rows),strategies:compare(rows),bySport:Object.fromEntries(sports.map(s=>[s,compare(rows.filter(f=>f.sport===s))])),officialChanged:false,autoPromote:false,note:"Fixed prospective score model. Baseball team-run baseline only; no pitcher or bullpen effects claimed."};
}
