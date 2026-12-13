// Historical-only rolling study on previously examined Wyscout 2017/18 archive.
import {predict} from "./goal-distribution-research.mjs";
import {priorFeatures,fit,apply} from "./wyscout-season-replay.mjs";
import {metric,validProb,blend} from "./competition-strength.mjs";
const D=86400000,M=60000,S=["win","draw","lose"],F=Number.isFinite;
const top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const keys=["base","elo25","elo50","elo75","team25","team50","player25","player50","draw25","draw50","combined"];
const trainKeys=["team","player","draw"];
const models=(g,t)=>Object.fromEntries(trainKeys.map(k=>[k,fit(g,k,t)]));
export function candidates(r,f){
 const p=apply(r,"team",f.team),q=apply(r,"player",f.player),d=apply(r,"draw",f.draw);
 return {...r,elo25:blend(r.base,r.elo,.25),elo50:blend(r.base,r.elo,.5),elo75:blend(r.base,r.elo,.75),team25:blend(r.base,p,.25),team50:blend(r.base,p,.5),player25:blend(r.base,q,.25),player50:blend(r.base,q,.5),draw25:blend(r.base,d,.25),draw50:blend(r.base,d,.5),combined:blend(blend(r.base,r.elo,.5),q,.25)};
}
export function choose(g,objective,min=100){
 if(g.length<min)return "base";
 const m=Object.fromEntries(keys.map(k=>[k,metric(g,k)]));
 return [...keys].sort((a,b)=>objective==="accuracy"?m[b].hits-m[a].hits||m[a].logLoss-m[b].logLoss||keys.indexOf(a)-keys.indexOf(b):m[a].logLoss-m[b].logLoss||keys.indexOf(a)-keys.indexOf(b))[0];
}
function summary(g,ks){return Object.fromEntries(ks.map(k=>{const m=metric(g,k);return [k,{...m,draws:g.filter(r=>r.y==="draw").length,drawCalls:g.filter(r=>top(r[k])==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length}];}));}
export function rolling(rows){
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("DUPLICATE");
 const feature=[];
 for(const r of [...rows].sort((a,b)=>a.startMs-b.startMs||a.id.localeCompare(b.id))){
  const t=r.startMs-65*M,p=predict(r,rows,t,{simulated:true}),f=priorFeatures(r,rows,t);
  if(!validProb(p?.p120)||!validProb(p?.elo)||!f)continue;
  feature.push({id:r.id,startMs:r.startMs,asOf:t,league:r.competition,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",base:p.p120,elo:p.elo,team:f.team,player:[...f.team,...f.player],draw:[...f.team,...f.player,...f.draw]});
 }
 const all=[],folds=[];
 for(let month=0;month<5;month++){
  const cut=Date.UTC(2018,month,1),next=Date.UTC(2018,month+1,1),inner=cut-60*D;
  const train=feature.filter(r=>r.startMs+2*D<=cut),v=feature.filter(r=>r.startMs>=inner&&r.startMs+2*D<=cut);
  const early=models(feature.filter(r=>r.startMs+2*D<=inner),inner),full=models(train,cut);
  const valid=v.map(r=>candidates(r,early)),accuracy=choose(valid,"accuracy"),proper=choose(valid,"logLoss");
  const local={};for(const c of new Set(feature.map(r=>r.league))){const g=valid.filter(r=>r.league===c);local[c]=g.length>=100?choose(g,"logLoss"):proper;}
  const test=feature.filter(r=>r.startMs>=cut&&r.startMs<next).map(r=>{const a=candidates(r,full);return {...a,accuracy:a[accuracy],proper:a[proper],leaguePolicy:a[local[r.league]]};});
  if(test.some(r=>train.some(t=>t.id===r.id)))throw Error("FOLD");
  all.push(...test);folds.push({month:new Date(cut).toISOString().slice(0,7),trainN:train.length,validationN:v.length,earlyFit:early.team?.n??0,accuracy,proper,local,testN:test.length,metrics:summary(test,["base","accuracy","proper","leaguePolicy"])});
 }
 const reportKeys=[...keys,"accuracy","proper","leaguePolicy"];
 const confidence=Object.fromEntries(["base","accuracy","proper"].map(k=>[k,[.5,.55,.6,.65,.7].map(threshold=>{const g=all.filter(r=>Math.max(...Object.values(r[k]))>=threshold);return {threshold,coverage:g.length/all.length,...metric(g,k),sameSampleBase:metric(g,"base")};})]));
 return {folds,n:all.length,overall:summary(all,reportKeys),byLeague:Object.fromEntries([...new Set(all.map(r=>r.league))].map(c=>[c,summary(all.filter(r=>r.league===c),["base","accuracy","proper","leaguePolicy"])])),confidence,paired:Object.fromEntries(["accuracy","proper","leaguePolicy"].map(k=>[k,{candidateOnly:all.filter(r=>top(r[k])===r.y&&top(r.base)!==r.y).length,baselineOnly:all.filter(r=>top(r[k])!==r.y&&top(r.base)===r.y).length}])),simulated48h:true,previouslyExaminedArchive:true,marketComparisonAvailable:false,officialChanged:false,autoPromote:false};
}
