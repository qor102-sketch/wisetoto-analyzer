// Historical-only player exposure study, no actual future XI or current-season extrapolation.
import {predict} from "./goal-distribution-research.mjs";
import {priorFeatures,fit,apply} from "./wyscout-season-replay.mjs";
import {metric,validProb,blend} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"],fields=["shots","goals","assists","interceptions","duelsWon"];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),top=p=>S.slice().sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
export function exposure(target,rows,t){
 if(!F(t)||t>target.startMs-65*M)return null;
 const g=rows.filter(r=>r.competition===target.competition&&r.id!==target.id&&r.startMs+2*D<=t&&r.knownAt<=t&&r.startMs>=t-120*D&&Array.isArray(r.players));
 const team=id=>{
  const h=g.filter(r=>r.home===id||r.away===id).sort((a,b)=>b.startMs-a.startMs).slice(0,8);
  if(h.length<5||new Set(h.map(r=>r.id)).size!==h.length)return null;
  const players=new Map(),total=Object.fromEntries(fields.map(k=>[k,0]));let exposure=0,wSum=0,validRows=0,allRows=0;
  for(const r of h){
   const side=r.home===id?"home":"away",ps=r.players.filter(p=>p.side===side),w=2**(-(t-r.startMs)/(30*D));
   if(ps.filter(p=>p.starter).length!==11||new Set(ps.map(p=>p.id)).size!==ps.length)return null;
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
  if(mass<8)return null;
  const expected=Object.fromEntries(fields.map(k=>[k,p.reduce((s,v,i)=>s+weights[i]*(v.stats[k]+2*rates[k])/(v.m+2),0)/mass]));
  const ranked=weights.slice().sort((a,b)=>b-a),continuity=ranked.slice(0,11).reduce((s,v)=>s+v,0)/mass;
  return {expected,rates,continuity,coverage:validRows/allRows,matches:h.length,players:p.length};
 };
 const h=team(target.home),a=team(target.away);if(!h||!a)return null;
 const delta=k=>h.expected[k]-a.expected[k],relative=k=>(h.expected[k]-h.rates[k])-(a.expected[k]-a.rates[k]);
 return {features:[delta("shots"),4*delta("goals"),4*delta("assists"),delta("interceptions")/3,delta("duelsWon")/5,h.continuity-a.continuity,relative("shots"),4*relative("goals"),4*relative("assists"),relative("interceptions")/3,relative("duelsWon")/5],coverage:Math.min(h.coverage,a.coverage)};
}
export function replay(rows){
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("DUPLICATE");
 const features=[];
 for(const r of rows){const t=r.startMs-65*M,p=predict(r,rows,t,{simulated:true}),b=priorFeatures(r,rows,t),x=exposure(r,rows,t);
  if(!b||!x||!validProb(p?.p120)||!validProb(p?.elo))continue;
  features.push({id:r.id,league:r.competition,startMs:r.startMs,asOf:t,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",base:p.p120,elo:p.elo,team:b.team,legacy:[...b.team,...b.player],exposure:[...b.team,...x.features],coverage:x.coverage});
 }
 const all=[],folds=[],ks=["base","elo50","team25","legacy25","exposure25","exposure50","hybrid"];
 const summary=g=>Object.fromEntries(ks.map(k=>[k,{...metric(g,k),drawCalls:g.filter(r=>top(r[k])==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length}]));
 for(let month=0;month<5;month++){
  const cut=Date.UTC(2018,month,1),end=Date.UTC(2018,month+1,1),train=features.filter(r=>r.startMs+2*D<=cut),models=Object.fromEntries(["team","legacy","exposure"].map(k=>[k,fit(train,k,cut)]));
  const g=features.filter(r=>r.startMs>=cut&&r.startMs<end).map(r=>{const q=apply(r,"exposure",models.exposure),elo50=blend(r.base,r.elo,.5);return {...r,elo50,team25:blend(r.base,apply(r,"team",models.team),.25),legacy25:blend(r.base,apply(r,"legacy",models.legacy),.25),exposure25:blend(r.base,q,.25),exposure50:blend(r.base,q,.5),hybrid:blend(elo50,q,.25)};});
  if(g.some(r=>train.some(v=>v.id===r.id)))throw Error("FOLD");
  all.push(...g);folds.push({month,train:train.length,n:g.length,metrics:summary(g)});
 }
 return {n:all.length,features:features.length,folds,overall:summary(all),france:summary(all.filter(r=>r.league==="fra.1")),byLeague:Object.fromEntries([...new Set(all.map(r=>r.league))].map(k=>[k,summary(all.filter(r=>r.league===k))])),confidence:[.5,.55,.6,.65,.7].map(threshold=>{const g=all.filter(r=>Math.max(...Object.values(r.hybrid))>=threshold);return {threshold,coverage:all.length?g.length/all.length:null,...summary(g)};}),paired:Object.fromEntries(ks.slice(1).map(k=>[k,{candidateOnly:all.filter(r=>top(r[k])===r.y&&top(r.base)!==r.y).length,baselineOnly:all.filter(r=>top(r[k])!==r.y&&top(r.base)===r.y).length}])),primary:"hybrid",previouslyExaminedArchive:true,simulated48h:true,actualFutureLineupUsed:false,currentPlayerStrength:false,marketComparisonAvailable:false,officialChanged:false};
}
