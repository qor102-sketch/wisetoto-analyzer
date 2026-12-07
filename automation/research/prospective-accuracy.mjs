// Separate prospective research lane; no changes to official PRE, TOP1 or V5 locks.
import {readFileSync} from "node:fs";
import {combinedHistory,advancedRatings,decision} from "./early-advanced.mjs";
import {scoringModel} from "./sport-specific.mjs";
const M=60000,D=86400000,F=Number.isFinite,V="prospective-accuracy-v6";
const SPORTS=["축구","야구"],WINDOW=28*D;
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
const key=f=>JSON.stringify([f.sport,norm(f.league)]);
const bundles=["epl","laliga","seriea","bundesliga","ligue1"].map(n=>JSON.parse(readFileSync(new URL("./history/openfootball-"+n+".json",import.meta.url),"utf8")));
const round=x=>F(x)?Number(x.toFixed(6)):null;
const best=p=>Object.keys(p).sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const blend=(p,q,w)=>Object.fromEntries(Object.keys(p).map(k=>[k,(1-w)*p[k]+w*q[k]]));
const sides=s=>s==="축구"?["win","draw","lose"]:["win","lose"];
export function validProb(p,s){
 const ks=sides(s);return !!p&&Object.keys(p).length===ks.length&&ks.every(k=>F(p[k])&&p[k]>0&&p[k]<1)&&Math.abs(ks.reduce((n,k)=>n+p[k],0)-1)<1e-5;
}
export function researchArms(s,market,model,goals){
 if(!SPORTS.includes(s)||!validProb(market,s))return null;
 const v5=validProb(model?.prob,s)?model.prob:null,legacy=s==="축구"&&validProb(goals,s)?goals:null;
 // Fixed ex-ante weights, exploratory, no optimization against future results.
 const goalMix=legacy?blend(market,legacy,.20):null;
 const v5Mix=v5?blend(market,v5,.20):null;
 const order=Object.values(market).sort((a,b)=>b-a);
 const enough=!!v5&&Math.min(model.homeN,model.awayN)>=10&&Math.min(model.homeVenueN,model.awayVenueN)>=5;
 const agrees=!!v5&&best(market)===best(v5)&&(!legacy||best(legacy)===best(market));
 const gate=order[0]>=.60&&order[0]-order[1]>=.10&&enough&&agrees;
 return {market,v5,legacyGoal:legacy,goalMix,v5Mix,consensus:gate?v5Mix:null,
  qualification:!v5?"INSUFFICIENT_HISTORY":!enough?"INSUFFICIENT_VENUE_HISTORY":!agrees?"MODEL_DISAGREEMENT":!gate?"LOW_MARKET_CONFIDENCE":"RESEARCH_CONSENSUS"};
}
export function lockProspective(fixtures,markets,records,previous,now,asOf){
 const activation={...(previous??{})};let locked=0,activated=0;
 if(!F(now)||!F(asOf)||asOf>now||now-asOf>5*M)return {activation,locked,activated};
 const due=fixtures.filter(f=>SPORTS.includes(f.sport)&&!f.truth&&F(f.startMs)&&markets.has(f.id)&&f.startMs-now>=65*M&&f.startMs-now<=180*M);
 for(const s of SPORTS)if(!F(activation[s])&&due.some(f=>f.sport===s)){activation[s]=asOf;activated++;}
 const historyBySport=new Map(),cache=new Map();
 for(const f of due){
  const a=activation[f.sport],end=a+WINDOW;
  if(!F(a)||asOf<a||f.startMs>=end||now>=end)continue;
  const stage=f.startMs-now>120*M?"early":"standard",old=f.prospectiveV6;
  if(old?.[stage])continue;
  if(old&&old.version!==V)continue;
  if(!historyBySport.has(f.sport))historyBySport.set(f.sport,combinedHistory(records.filter(r=>r.sport===f.sport),asOf,a,bundles));
  const history=historyBySport.get(f.sport),k=key(f),rows=history.groups.get(k)??[];
  if(!cache.has(k))cache.set(k,advancedRatings(rows,f.sport,asOf));
  const c=decision({...f,advancedEarlyV2:null},markets.get(f.id),history,cache.get(k),now,asOf,a,end,{maxLead:180,minTeam:3});
  if(!c)continue;
  const model=scoringModel(f,rows,asOf),arms=researchArms(f.sport,c.market,model,c.goals);
  if(!arms)continue;
  f.prospectiveV6={...(old??{version:V}),[stage]:{asOf,lockedAt:now,leadMinutes:round((f.startMs-now)/M),...arms,
    leagueN:model?.leagueN??null,homeN:model?.homeN??null,awayN:model?.awayN??null,
    homeVenueN:model?.homeVenueN??null,awayVenueN:model?.awayVenueN??null,
    lineup:c.lineup,independentFixtureIdentityProven:false,officialChanged:false}};
  locked++;
 }
 return {activation,locked,activated};
}
const ARMS=["market","v5","legacyGoal","goalMix","v5Mix","consensus"];
function validLock(f,c,a,now,stage){
 if(!c||!F(a)||!F(c.asOf)||!F(c.lockedAt)||c.asOf<a||c.asOf>c.lockedAt||c.lockedAt-c.asOf>5*M||c.lockedAt>now||f.startMs>=a+WINDOW||!validProb(c.market,f.sport))return false;
 const lead=(f.startMs-c.lockedAt)/M;return stage==="early"?lead>120&&lead<=180:lead>=65&&lead<=120;
}
function metrics(rows,arm){
 let hits=0,brier=0,loss=0;for(const {f,c} of rows){const p=c[arm],y=f.truth.winner;hits+=Number(best(p)===y);brier+=Object.keys(p).reduce((n,k)=>n+(p[k]-Number(k===y))**2,0);loss-=Math.log(p[y]);}
 const n=rows.length,z=1.6448536269514722,r=n?hits/n:0,d=n?1+z*z/n:1,mid=n?(r+z*z/(2*n))/d:0,half=n?z*Math.sqrt(r*(1-r)/n+z*z/(4*n*n))/d:0;
 return {graded:n,hits,hitRate:n?round(r):null,hitInterval90:n?[round(Math.max(0,mid-half)),round(Math.min(1,mid+half))]:null,brier:n?round(brier/n):null,logLoss:n?round(loss/n):null};
}
const grade=({f,c},now)=>F(f.truth?.verifiedAt)&&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<=now&&Object.hasOwn(c.market,f.truth.winner);
function compare(rows,now){
 return Object.fromEntries(ARMS.map(arm=>{
  const selected=rows.filter(({f,c})=>validProb(c[arm],f.sport)),g=selected.filter(x=>grade(x,now));
  let both=0,marketOnly=0,candidateOnly=0,neither=0;
  for(const {f,c} of g){const m=best(c.market)===f.truth.winner,p=best(c[arm])===f.truth.winner;if(m&&p)both++;else if(m)marketOnly++;else if(p)candidateOnly++;else neither++;}
  return [arm,{selected:selected.length,coverage:rows.length?round(selected.length/rows.length):null,...metrics(g,arm),matchedMarket:metrics(g,"market"),paired:{both,marketOnly,candidateOnly,neither}}];
 }));
}
export function prospectiveReport(state,now){
 const activation=state.prospectiveV6StartedAt??{},all=state.fixtures??[];
 return {version:V,officialChanged:false,autoPromote:false,windowDays:28,cutoffMinutes:65,bySport:Object.fromEntries(SPORTS.map(s=>{
  const a=activation[s];if(!F(a))return [s,{status:"NOT_STARTED"}];
  const fs=all.filter(f=>f.sport===s&&f.prospectiveV6?.version===V);
  const early=fs.filter(f=>validLock(f,f.prospectiveV6.early,a,now,"early")).map(f=>({f,c:f.prospectiveV6.early}));
  const standard=fs.filter(f=>validLock(f,f.prospectiveV6.standard,a,now,"standard")).map(f=>({f,c:f.prospectiveV6.standard}));
  const sm=new Map(standard.map(x=>[x.f.id,x])),em=new Map(early.map(x=>[x.f.id,x]));
  const primary=[...standard,...early.filter(x=>!sm.has(x.f.id))];
  const due=all.filter(f=>f.sport===s&&F(f.firstSeenAt)&&F(f.startMs)&&f.firstSeenAt<=f.startMs-65*M&&f.startMs-65*M>=a&&f.startMs-65*M<=now&&f.startMs<a+WINDOW);
  const paired=standard.filter(x=>em.has(x.f.id)&&grade(x,now)&&grade(em.get(x.f.id),now));
  const leadCompare=Object.fromEntries(ARMS.map(arm=>{
   const p=paired.filter(x=>validProb(x.c[arm],s)&&validProb(em.get(x.f.id).c[arm],s));
   return [arm,{early:metrics(p.map(x=>em.get(x.f.id)),arm),standard:metrics(p,arm)}];
  }));
  const reasons={};for(const {c} of primary)reasons[c.qualification]=(reasons[c.qualification]??0)+1;
  return [s,{status:now<a+WINDOW?"COLLECTING":"REVIEW_REQUIRED",startedAt:a,endsAt:a+WINDOW,locked:primary.length,early:early.length,standard:standard.length,earlyFallback:primary.length-standard.length,deadline:{due:due.length,missed:due.filter(f=>!sm.has(f.id)&&!em.has(f.id)).length},reasons,strategies:compare(primary,now),leadCompare}];
 }))};
}
