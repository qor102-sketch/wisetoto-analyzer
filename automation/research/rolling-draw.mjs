// Draw classification and rolling chronological evaluation. Research only.
import {predict} from "./goal-distribution-research.mjs";
import {validProb,metric} from "./competition-strength.mjs";
import {score} from "./draw-calibration-audit.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const first=Date.parse("2025-08-01T00:00:00Z"),end=Date.parse("2026-10-01T00:00:00Z");
const sigmoid=x=>1/(1+Math.exp(-Math.max(-25,Math.min(25,x))));
const logit=x=>Math.log(x/(1-x));
const features=r=>[logit(r.raw.draw),Math.abs(r.lh-r.la),r.lh+r.la,Math.abs(Math.log(r.lh/r.la)),Math.log(r.raw.win/r.raw.lose)];
export function fitClassifier(rows,cutoff,{ridge=.08,offset=0,min=100,simulated=false}={}){
 const g=rows.filter(r=>F(r.startMs)&&F(r.asOf)&&r.asOf<=r.startMs-65*M&&r.startMs+2*D<cutoff&&validProb(r.raw)&&S.includes(r.y)&&[r.lh,r.la].every(x=>F(x)&&x>0)&&(simulated||F(r.verifiedAt)&&r.verifiedAt>r.startMs&&r.verifiedAt<cutoff));
 if(g.length<min)return null;
 const X=g.map(features),mean=X[0].map((_,j)=>X.reduce((s,x)=>s+x[j],0)/X.length),sd=mean.map((m,j)=>Math.max(.05,Math.sqrt(X.reduce((s,x)=>s+(x[j]-m)**2,0)/X.length)));
 const Z=X.map(x=>[1,...x.map((v,j)=>(v-mean[j])/sd[j])]),w=[logit((g.filter(r=>r.y==="draw").length+1)/(g.length+2)),0,0,0,0,0];
 for(let it=0;it<350;it++){
  const grad=w.map(()=>0);
  for(let i=0;i<g.length;i++){const e=sigmoid(w.reduce((s,v,j)=>s+v*Z[i][j],0))-Number(g[i].y==="draw");for(let j=0;j<w.length;j++)grad[j]+=e*Z[i][j];}
  for(let j=0;j<w.length;j++)w[j]-=.15*(grad[j]/g.length+(j?ridge*w[j]:0));
 }
 return {w,mean,sd,n:g.length,cutoff,ridge,offset};
}
export function classify(r,f){
 if(!f)return r.raw;
 const x=[1,...features(r).map((v,j)=>(v-f.mean[j])/f.sd[j])],d=sigmoid(f.w.reduce((s,v,j)=>s+v*x[j],f.offset));
 return {win:(1-d)*r.raw.win/(1-r.raw.draw),draw:d,lose:(1-d)*r.raw.lose/(1-r.raw.draw)};
}
const paired=(g,k)=>{let both=0,candidateOnly=0,baselineOnly=0,neither=0;const top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];for(const r of g){const a=top(r[k])===r.y,b=top(r.raw)===r.y;if(a&&b)both++;else if(a)candidateOnly++;else if(b)baselineOnly++;else neither++;}return {both,candidateOnly,baselineOnly,neither};};
export function rollingReplay(rows){
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("DUPLICATE_ARCHIVE_ID");
 const replay=[];
 for(const r of rows.filter(r=>r.regulationConfirmed&&r.startMs>=first&&r.startMs<end).sort((a,b)=>a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const asOf=r.startMs-65*M,p=predict(r,rows,asOf,{simulated:true});if(!validProb(p?.p120))continue;
  replay.push({id:r.id,competition:r.competition,startMs:r.startMs,asOf,lh:p.meanHome,la:p.meanAway,raw:p.p120,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw"});
 }
 const folds=[],all=[];
 // Expanding prior history, monthly blocks; no tuning on the current block.
 for(let m=0;m<9;m++){
  const cut=Date.UTC(2026,m,1),next=Date.UTC(2026,m+1,1),g=replay.filter(r=>r.startMs>=cut&&r.startMs<next);
  if(!g.length)continue;
  const train=replay.filter(r=>r.startMs+2*D<cut),f=fitClassifier(train,cut,{simulated:true});
  const local=new Map([...new Set(g.map(r=>r.competition))].map(c=>[c,fitClassifier(train.filter(r=>r.competition===c),cut,{min:120,simulated:true})??f]));
  // Decision offset selected on a trailing inner block, only after fitting earlier data.
  const innerCut=cut-60*D,innerFit=fitClassifier(train,innerCut,{simulated:true}),inner=train.filter(r=>r.startMs>=innerCut);
  let offset=0;
  if(innerFit&&inner.length>=80){
   let best=null;for(const o of [0,.15,.30,.45,.60]){
    const g=inner.map(r=>({...r,p:classify(r,{...innerFit,offset:o})})),s=metric(g,"p");
    if(!best||s.hitRate>best.hitRate+1e-12||Math.abs(s.hitRate-best.hitRate)<1e-12&&s.logLoss<best.logLoss){best=s;offset=o;}
   }
  }
  const evaluated=g.map(r=>({...r,global:classify(r,f),local:classify(r,local.get(r.competition)),decision:classify(r,f?{...f,offset}:null)}));
  all.push(...evaluated);folds.push({month:new Date(cut).toISOString().slice(0,7),trainN:train.length,testN:g.length,offset,globalFitted:!!f,localFitted:[...local.values()].filter(v=>v&&v!==f).length,metrics:summary(evaluated)});
 }
 return {schema:"rolling-draw-v1",folds,overall:summary(all),byLeague:Object.fromEntries([...new Set(all.map(r=>r.competition))].map(c=>[c,summary(all.filter(r=>r.competition===c))])),rows:all,simulated48h:true,previouslyExaminedArchive:true,marketComparisonAvailable:false,officialChanged:false,autoPromote:false};
}
const summary=g=>Object.fromEntries(["raw","global","local","decision"].map(k=>[k,{...score(g,k),paired:paired(g,k)}]));
