// Historical-only player exposure study, no actual future XI or current-season extrapolation.
import {predict} from "./goal-distribution-research.mjs";
import {priorFeatures,fit,apply} from "./wyscout-season-replay.mjs";
import {metric,validProb,blend} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"],fields=["shots","goals","assists","interceptions","duelsWon"];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),top=p=>S.slice().sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
// Hypothetical confirmed absences only: no provider ingestion, no live model or locked output.
export function exposure(target,rows,t,{scenarioAbsentIds=[]}={}){
 if(!F(t)||!F(target?.startMs)||t>target.startMs-65*M||!target.id||!target.home||!target.away||target.home===target.away||!target.competition)return null;
 if(!Array.isArray(scenarioAbsentIds)||scenarioAbsentIds.some(id=>typeof id!=="string"||!id)||new Set(scenarioAbsentIds).size!==scenarioAbsentIds.length)return null;
 const absent=new Set(scenarioAbsentIds),matched=new Set();
 const g=rows.filter(r=>r.competition===target.competition&&r.id&&r.id!==target.id&&F(r.startMs)&&F(r.knownAt)&&r.knownAt>=r.startMs&&r.startMs+2*D<=t&&r.knownAt<=t&&r.startMs>=t-120*D&&r.regulationConfirmed!==false&&Array.isArray(r.players));
 const team=id=>{
  const h=g.filter(r=>r.home===id||r.away===id).sort((a,b)=>b.startMs-a.startMs).slice(0,8);
  if(h.length<5||new Set(h.map(r=>r.id)).size!==h.length)return null;
  const players=new Map(),total=Object.fromEntries(fields.map(k=>[k,0]));let exposure=0,wSum=0,validRows=0,allRows=0;
  for(const r of h){
   const side=r.home===id?"home":"away",ps=r.players.filter(p=>p.side===side),w=2**(-(t-r.startMs)/(30*D));
   if(ps.filter(p=>p.starter===true).length!==11||ps.some(p=>typeof p.id!=="string"||!p.id||typeof p.starter!=="boolean")||new Set(ps.map(p=>p.id)).size!==ps.length)return null;
   wSum+=w;
   for(const p of ps){
    allRows++;
    if(!F(p.minutesProxy)||p.minutesProxy<0||p.minutesProxy>90||!fields.every(k=>F(p[k])&&p[k]>=0))continue;
    validRows++;
    const v=players.get(p.id)??{m:0,starts:0,stats:Object.fromEntries(fields.map(k=>[k,0]))};
    v.m+=w*p.minutesProxy/90;v.starts+=w*Number(p.starter);
    if(p.minutesProxy>0){exposure+=w*p.minutesProxy/90;for(const k of fields){v.stats[k]+=w*p[k];total[k]+=w*p[k];}}
    players.set(p.id,v);
   }
  }
  if(validRows/allRows<.85||exposure<8*wSum||players.size<11)return null;
  const rates=Object.fromEntries(fields.map(k=>[k,total[k]/exposure]));
  // Expected exposure from only prior minutes, not actual next-match availability.
  const p=[...players.values()].filter(v=>v.m>0),weights=p.map(v=>clamp(v.m/wSum,0,1)),mass=weights.reduce((s,v)=>s+v,0);
  if(mass<8||mass>11.01)return null;
  // Keep original historical mass; redistribute only across observed available players, capped at 90 min.
  const ids=[...players.entries()].filter(([,v])=>v.m>0).map(([id])=>id);
  const adjusted=weights.map((w,i)=>{if(!absent.has(ids[i]))return w;matched.add(ids[i]);return 0;});
  const removed=mass-adjusted.reduce((s,w)=>s+w,0);
  if(removed>1e-9){
   const capacity=adjusted.reduce((s,w,i)=>s+(absent.has(ids[i])?0:1-w),0);
   if(capacity+1e-9<removed)return null;
   // Distribute by available minutes capacity rather than inventing a replacement player.
   for(let i=0;i<adjusted.length;i++)if(!absent.has(ids[i]))adjusted[i]+=removed*(1-adjusted[i])/capacity;
  }
  const expected=Object.fromEntries(fields.map(k=>[k,p.reduce((s,v,i)=>s+adjusted[i]*(v.stats[k]+2*rates[k])/(v.m+2),0)/mass]));
  const ranked=adjusted.slice().sort((a,b)=>b-a),continuity=ranked.slice(0,11).reduce((s,v)=>s+v,0)/mass;
  return {expected,rates,continuity,coverage:validRows/allRows,matches:h.length,players:p.length,removedExposure:removed,replacementExposure:adjusted.reduce((s,w,i)=>s+Math.max(0,w-weights[i]),0)};
 };
 const h=team(target.home),a=team(target.away);if(!h||!a||matched.size!==absent.size)return null;
 const delta=k=>h.expected[k]-a.expected[k],relative=k=>(h.expected[k]-h.rates[k])-(a.expected[k]-a.rates[k]);
 return {features:[delta("shots"),4*delta("goals"),4*delta("assists"),delta("interceptions")/3,delta("duelsWon")/5,h.continuity-a.continuity,relative("shots"),4*relative("goals"),4*relative("assists"),relative("interceptions")/3,relative("duelsWon")/5],coverage:Math.min(h.coverage,a.coverage),...(absent.size?{scenarioOnly:true,actualAvailabilityVerified:false,homeRemovedExposure:h.removedExposure,awayRemovedExposure:a.removedExposure,homeReplacementExposure:h.replacementExposure,awayReplacementExposure:a.replacementExposure}:{})};
}

// Archived role is a coarse reference label, never a verified match-day position.
// Venue and opponent strength use only observations available before the historical fixture.
const roles=["GK","DF","MD","FW"];
const scoreKnown=(r,t)=>F(r.startMs)&&F(r.knownAt)&&r.knownAt>=r.startMs&&r.knownAt<=t&&r.startMs+2*D<=t&&r.regulationConfirmed===true&&Number.isInteger(r.hs)&&Number.isInteger(r.as)&&r.hs>=0&&r.as>=0;
export function contextualExposure(target,rows,t){
 if(!F(t)||!F(target?.startMs)||t>target.startMs-65*M||!target.id||!target.competition||!target.home||!target.away||target.home===target.away)return null;
 const league=rows.filter(r=>r.id!==target.id&&r.competition===target.competition&&scoreKnown(r,t)&&r.startMs>=t-120*D);
 if(new Set(league.map(r=>r.id)).size!==league.length)return null;
 const opponent=(r,id)=>{
  const cutoff=r.startMs-65*M,prior=league.filter(x=>x.id!==r.id&&scoreKnown(x,cutoff)&&(x.home===id||x.away===id)).sort((a,b)=>b.startMs-a.startMs).slice(0,5);
  if(prior.length<3)return null;
  const gf=prior.reduce((sum,x)=>sum+(x.home===id?x.hs:x.as),0),ga=prior.reduce((sum,x)=>sum+(x.home===id?x.as:x.hs),0);
  return {attack:clamp((gf+4.5)/(prior.length+3)/1.5,.75,1.25),defense:clamp(1.5/Math.max(.25,(ga+4.5)/(prior.length+3)),.75,1.25)};
 };
 const team=(id,venue)=>{
  const hist=league.filter(r=>Array.isArray(r.players)&&(r.home===id||r.away===id)).sort((a,b)=>b.startMs-a.startMs).slice(0,8);
  if(hist.length<5)return null;
  const group=Object.fromEntries(roles.map(role=>[role,{m:0,a:0,d:0}]));
  let total=0,covered=0,used=0,venueCount=0,weightSum=0;
  for(const r of hist){
   const side=r.home===id?"home":"away",opp=opponent(r,side==="home"?r.away:r.home);
   if(!opp)continue;
   const ps=r.players.filter(p=>p.side===side);
   if(ps.filter(p=>p.starter===true).length!==11||new Set(ps.map(p=>p.id)).size!==ps.length)return null;
   const w=2**(-(t-r.startMs)/(30*D))*(side===venue?1:.65);
   let gameMass=0;
   for(const p of ps){
    if(!F(p.minutesProxy)||p.minutesProxy<=0||p.minutesProxy>90)continue;
    const m=w*p.minutesProxy/90;total+=m;gameMass+=m;
    if(!roles.includes(p.archiveRole)||!fields.every(k=>F(p[k])&&p[k]>=0))continue;
    covered+=m;const g=group[p.archiveRole];g.m+=m;
    // Counts weighted by difficulty, not causal player value or xG.
    g.a+=w*opp.defense*(p.shots+4*p.goals+4*p.assists);
    g.d+=w*opp.attack*(p.interceptions/3+p.duelsWon/5);
   }
   if(gameMass/w<8||gameMass/w>11.01)return null;
   used++;venueCount+=Number(side===venue);weightSum+=w;
  }
  if(used<5||venueCount<2||total<=0||covered/total<.85||roles.some(k=>group[k].m<weightSum*.2))return null;
  const a=roles.reduce((n,k)=>n+group[k].a,0)/covered,d=roles.reduce((n,k)=>n+group[k].d,0)/covered;
  return {v:roles.flatMap(k=>{const g=group[k];return [(g.a+2*a)/(g.m+2),(g.d+2*d)/(g.m+2),g.m/covered];}),coverage:covered/total};
 };
 const h=team(target.home,"home"),a=team(target.away,"away");
 if(!h||!a)return null;
 return {features:h.v.map((v,i)=>v-a.v[i]),coverage:Math.min(h.coverage,a.coverage),archiveRoleOnly:true,actualMatchPositionVerified:false};
}
export function adjustDraw(p,multiplier){
 if(!validProb(p)||!F(multiplier)||multiplier<=0)return null;
 const z=p.win+p.lose+p.draw*multiplier;
 return {win:p.win/z,draw:p.draw*multiplier/z,lose:p.lose/z};
}

export function replay(rows){
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("DUPLICATE");
 const features=[];
 for(const r of rows){const t=r.startMs-65*M,p=predict(r,rows,t,{simulated:true}),b=priorFeatures(r,rows,t),x=exposure(r,rows,t);
  if(!b||!x||!validProb(p?.p120)||!validProb(p?.elo)||!F(r.knownAt)||r.knownAt<r.startMs||!Number.isInteger(r.hs)||!Number.isInteger(r.as)||r.hs<0||r.as<0||![...b.team,...b.player,...x.features].every(F))continue;
  const context=contextualExposure(r,rows,t);
  features.push({context:context?[...b.team,...x.features,...context.features]:null,id:r.id,league:r.competition,startMs:r.startMs,knownAt:r.knownAt,asOf:t,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",base:p.p120,elo:p.elo,team:b.team,legacy:[...b.team,...b.player],exposure:[...b.team,...x.features],coverage:x.coverage});
 }
 const all=[],contextAll=[],contextFolds=[],folds=[],skippedFolds=[],ks=["base","elo50","team25","legacy25","exposure25","exposure50","hybrid"];
 const summary=g=>Object.fromEntries(ks.map(k=>[k,{...metric(g,k),drawCalls:g.filter(r=>top(r[k])==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length}]));
 for(let month=0;month<5;month++){
  const cut=Date.UTC(2018,month,1),end=Date.UTC(2018,month+1,1),train=features.filter(r=>r.startMs+2*D<=cut&&r.knownAt<=cut),models=Object.fromEntries(["team","legacy","exposure"].map(k=>[k,fit(train,k,cut)]));
  if(Object.values(models).some(m=>!m)){skippedFolds.push({month,train:train.length,reason:"INSUFFICIENT_TRAIN"});continue;}
  const g=features.filter(r=>r.startMs>=cut&&r.startMs<end).map(r=>{const q=apply(r,"exposure",models.exposure),elo50=blend(r.base,r.elo,.5);return {...r,elo50,team25:blend(r.base,apply(r,"team",models.team),.25),legacy25:blend(r.base,apply(r,"legacy",models.legacy),.25),exposure25:blend(r.base,q,.25),exposure50:blend(r.base,q,.5),hybrid:blend(elo50,q,.25)};});
  if(g.some(r=>train.some(v=>v.id===r.id)))throw Error("FOLD");
  all.push(...g);folds.push({month,train:train.length,n:g.length,metrics:summary(g)});
  const ct=train.filter(r=>Array.isArray(r.context)),cm=fit(ct,"context",cut);
  // Fit comparison exposure on the same eligible training set for the new context arm.
  const em=fit(ct,"exposure",cut);
  if(!cm||!em){contextFolds.push({month,train:ct.length,n:0,reason:"INSUFFICIENT_CONTEXT_TRAIN"});continue;}
  const cg=g.filter(r=>Array.isArray(r.context)).map(r=>{
   const e=blend(r.base,apply(r,"exposure",em),.5),c=blend(r.base,apply(r,"context",cm),.5);
   return {...r,matchedExposure50:e,context50:c,contextDraw110:adjustDraw(c,1.10),contextDraw125:adjustDraw(c,1.25)};
  });
  contextAll.push(...cg);contextFolds.push({month,train:ct.length,n:cg.length});
 }
 const ck=["base","elo50","matchedExposure50","context50","contextDraw110","contextDraw125"];
 const cs=g=>Object.fromEntries(ck.map(k=>[k,{...metric(g,k),draws:g.filter(r=>r.y==="draw").length,drawCalls:g.filter(r=>top(r[k])==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length}]));
 return {contextResearch:{n:contextAll.length,folds:contextFolds,overall:cs(contextAll),france:cs(contextAll.filter(r=>r.league==="fra.1")),archiveRoleOnly:true,independentHoldout:false,marketComparisonAvailable:false,actualNewLocks:0,autoPromote:false},n:all.length,features:features.length,folds,skippedFolds,overall:summary(all),france:summary(all.filter(r=>r.league==="fra.1")),byLeague:Object.fromEntries([...new Set(all.map(r=>r.league))].map(k=>[k,summary(all.filter(r=>r.league===k))])),confidence:[.5,.55,.6,.65,.7].map(threshold=>{const g=all.filter(r=>Math.max(...Object.values(r.hybrid))>=threshold);return {threshold,coverage:all.length?g.length/all.length:null,...summary(g)};}),paired:Object.fromEntries(ks.slice(1).map(k=>[k,{candidateOnly:all.filter(r=>top(r[k])===r.y&&top(r.base)!==r.y).length,baselineOnly:all.filter(r=>top(r[k])!==r.y&&top(r.base)===r.y).length}])),primary:"hybrid",previouslyExaminedArchive:true,simulated48h:true,actualFutureLineupUsed:false,currentPlayerStrength:false,marketComparisonAvailable:false,officialChanged:false,autoPromote:false,actualHistoricalAvailabilityProven:false};
}
