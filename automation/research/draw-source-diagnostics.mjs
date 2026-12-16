// Research only. Chronological diagnostic on previously examined CC0 history.
import {predict} from "./goal-distribution-research.mjs";
import {validProb,metric} from "./competition-strength.mjs";
import {identityAudit,retainedIdentity} from "./fixture-integrity.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const first=Date.UTC(2025,7,1),end=Date.UTC(2026,9,1),domestic=new Set(["eng.1","esp.1","ita.1","ger.1","fra.1","ned.1","por.1"]);
const top=p=>S.slice().sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),sig=x=>1/(1+Math.exp(-clamp(x,-25,25))),logit=x=>Math.log(clamp(x,1e-6,1-1e-6)/(1-clamp(x,1e-6,1-1e-6)));
const draw=r=>r.hs===r.as;
export function drawFeatures(target,rows,t,{simulated=false}={}){
 if(!F(t)||t>target.startMs-65*M)return null;
 const g=rows.filter(r=>r.id!==target.id&&r.competition===target.competition&&r.regulationConfirmed===true&&F(r.startMs)&&F(r.knownAt)&&r.startMs+2*D<=t&&r.startMs>=t-365*D&&(simulated||r.knownAt<=t));
 if(g.length<30)return null;
 const rate=(rs,p,n)=>{let a=p*n,b=n;for(const r of rs){const w=2**(-(t-r.startMs)/(120*D));a+=w*Number(draw(r));b+=w;}return a/b;};
 const league=rate(g,.25,12),home=g.filter(r=>r.home===target.home),away=g.filter(r=>r.away===target.away),hAll=g.filter(r=>r.home===target.home||r.away===target.home),aAll=g.filter(r=>r.home===target.away||r.away===target.away);
 if(hAll.length<5||aAll.length<5)return null;
 return [league,rate(home,league,10),rate(away,league,10),rate(hAll,league,10),rate(aAll,league,10)];
}
const features=r=>[logit(r.raw.draw),Math.abs(r.lh-r.la),r.lh+r.la,Math.abs(Math.log(r.lh/r.la)),...r.extra];
export function fit(rows,t,min=100){
 const g=rows.filter(r=>r.startMs+2*D<=t&&r.asOf<=r.startMs-65*M&&validProb(r.raw)&&r.extra?.length===5&&r.extra.every(F)&&[r.lh,r.la].every(x=>F(x)&&x>0));
 if(g.length<min)return null;
 const X=g.map(features),mean=X[0].map((_,i)=>X.reduce((s,x)=>s+x[i],0)/X.length),sd=mean.map((m,i)=>Math.max(.05,Math.sqrt(X.reduce((s,x)=>s+(x[i]-m)**2,0)/X.length))),Z=X.map(x=>[1,...x.map((v,i)=>clamp((v-mean[i])/sd[i],-5,5))]),w=Array(mean.length+1).fill(0);
 for(let it=0;it<300;it++){const grad=w.map(()=>0);for(let i=0;i<g.length;i++){const e=sig(w.reduce((s,v,j)=>s+v*Z[i][j],0))-Number(g[i].y==="draw");for(let j=0;j<w.length;j++)grad[j]+=e*Z[i][j];}for(let j=0;j<w.length;j++)w[j]-=.12*(grad[j]/g.length+.15*w[j]);}
 return {mean,sd,w,n:g.length};
}
export function adjusted(r,f,offset=0){
 if(!f)return r.raw;
 const x=[1,...features(r).map((v,i)=>clamp((v-f.mean[i])/f.sd[i],-5,5))],d=sig(f.w.reduce((s,v,i)=>s+v*x[i],offset));
 return {win:(1-d)*r.raw.win/(1-r.raw.draw),draw:d,lose:(1-d)*r.raw.lose/(1-r.raw.draw)};
}
const summary=(g,k)=>({...metric(g,k),draws:g.filter(r=>r.y==="draw").length,drawCalls:g.filter(r=>top(r[k])==="draw").length,drawHits:g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length});
export function selectOffset(rows,f){
 if(!f||rows.length<100)return 0;
 const base=summary(rows,"raw"),z=rows.map(r=>({...r,p:adjusted(r,f,0)})),cal=summary(z,"p");
 // Select on inner validation only: no loss of top-1 hits relative to raw,
 // and no degradation in log loss beyond the calibrated zero-offset arm by > .005.
 const allowed=[0,.15,.30,.45,.60].map(o=>({o,m:summary(rows.map(r=>({...r,p:adjusted(r,f,o)})),"p")})).filter(x=>x.m.hits>=base.hits&&x.m.logLoss<=cal.logLoss+.005);
 return allowed.sort((a,b)=>b.m.drawHits-a.m.drawHits||b.m.hits-a.m.hits||a.m.logLoss-b.m.logLoss||a.o-b.o)[0]?.o??0;
}
export function replay(base,history){
 if(new Set(history.map(r=>r.id)).size!==history.length)throw Error("DUPLICATE");
 const rows=[];
 for(const r of base.filter(r=>domestic.has(r.competition)&&r.regulationConfirmed&&r.startMs>=first&&r.startMs<end)){
  const t=r.startMs-65*M,p=predict(r,history,t,{simulated:true}),extra=drawFeatures(r,history,t,{simulated:true});
  if(validProb(p?.p120)&&extra)rows.push({id:r.id,league:r.competition,startMs:r.startMs,asOf:t,lh:p.meanHome,la:p.meanAway,raw:p.p120,extra,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw"});
 }
 const all=[],folds=[];
 for(let m=0;m<9;m++){
  const t=Date.UTC(2026,m,1),next=Date.UTC(2026,m+1,1),inner=t-60*D,train=rows.filter(r=>r.startMs+2*D<=t),validation=train.filter(r=>r.startMs>=inner),early=fit(train,inner),f=fit(train,t),offset=selectOffset(validation,early);
  const local=new Map([...domestic].map(c=>[c,fit(train.filter(r=>r.league===c),t,120)??f]));
  const g=rows.filter(r=>r.startMs>=t&&r.startMs<next).map(r=>({...r,global:adjusted(r,f),local:adjusted(r,local.get(r.league)),decision:adjusted(r,f,offset)}));
  if(g.some(r=>train.some(x=>x.id===r.id)))throw Error("FOLD");
  if(g.length){all.push(...g);folds.push({month:new Date(t).toISOString().slice(0,7),trainN:train.length,validationN:validation.length,offset,testN:g.length,raw:summary(g,"raw"),decision:summary(g,"decision")});}
 }
 const report=g=>Object.fromEntries(["raw","global","local","decision"].map(k=>[k,summary(g,k)]));
 return {n:all.length,folds,overall:report(all),france:report(all.filter(r=>r.league==="fra.1")),simulated48h:true,previouslyExaminedArchive:true,marketComparisonAvailable:false,officialChanged:false};
}
export function sourceAudit(records,now){
 const a=identityAudit(records,now),overdue=records.filter(r=>r.verdict!=="VERIFIED"&&F(r.startMs)&&r.startMs+24*D/24<=now),missing=records.filter(r=>!retainedIdentity(r,now).length),groups=(g,fn)=>Object.fromEntries([...new Set(g.map(fn))].map(k=>[k,g.filter(r=>fn(r)===k).length]));
 return {rows:records.length,verified:records.filter(r=>r.verdict==="VERIFIED").length,independentFinals:records.filter(r=>!a.blocked.has(r.key)&&!!finalProof(r,now)).length,missingRetainedIdentity:missing.length,missingPast:missing.filter(r=>r.startMs<=now).length,missingFuture:missing.filter(r=>r.startMs>now).length,missingByLeague:groups(missing,r=>r.league),overdue24h:overdue.length,overdueByLeague:groups(overdue,r=>r.league),overdueByReason:groups(overdue,r=>String(r.checkReason??"UNKNOWN").slice(0,160)),quarantined:a.blocked.size,actualRepairs:0};
}
