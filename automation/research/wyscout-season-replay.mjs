// Separate 2017/18 historical replay. No current strength inference, no market odds.
import {predict} from "./goal-distribution-research.mjs";
import {metric,validProb,blend} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const cut=Date.UTC(2018,0,1),end=Date.UTC(2018,5,1);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function priorFeatures(target,rows,t){
 if(!F(t)||t>target.startMs-65*M)return null;
 const league=rows.filter(r=>r.competition===target.competition&&r.id!==target.id&&r.startMs+2*D<=t&&r.knownAt<=t&&Array.isArray(r.players));
 const get=team=>{
  const hist=league.filter(r=>r.home===team||r.away===team).sort((a,b)=>b.startMs-a.startMs).slice(0,5);
  if(hist.length!==5||new Set(hist.map(r=>r.id)).size!==5)return null;
  let shots=0,against=0,pass=0,accurate=0,def=0;const players=new Map();
  for(const r of hist){
   const side=r.home===team?"home":"away",g=r.players.filter(p=>p.side===side),o=r.players.filter(p=>p.side!==side);
   if(g.filter(p=>p.starter).length!==11)return null;
   shots+=g.reduce((s,p)=>s+p.shots,0);against+=o.reduce((s,p)=>s+p.shots,0);
   pass+=g.reduce((s,p)=>s+p.pass,0);accurate+=g.reduce((s,p)=>s+p.accurate,0);
   def+=g.reduce((s,p)=>s+p.interceptions+p.duelsWon,0);
   for(const p of g){
    const v=players.get(p.id)??{id:p.id,starts:0,shots:0,goals:0,assists:0,def:0,mins:0,known:0};
    v.starts+=Number(p.starter);
    if(F(p.minutesProxy)&&p.minutesProxy>0){v.mins+=p.minutesProxy;v.known++;v.shots+=p.shots;v.goals+=p.goals;v.assists+=p.assists;v.def+=p.interceptions+p.duelsWon;}
    players.set(p.id,v);
   }
  }
  const likely=[...players.values()].sort((a,b)=>b.starts-a.starts||b.mins-a.mins||a.id.localeCompare(b.id)).slice(0,11);
  if(likely.length!==11)return null;
  // Regularized per-90 proxy rates, not causal effects or observed future lineups.
  const rate=(k,prior)=>likely.reduce((s,p)=>s+(p[k]+prior*2)/(p.mins/90+2),0)/11;
  return {shots:shots/5,against:against/5,passAcc:accurate/Math.max(1,pass),def:def/5,starts:likely.reduce((s,p)=>s+p.starts,0)/55,playerShot:rate("shots",.6),playerGoal:rate("goals",.08),playerAssist:rate("assists",.06),playerDef:rate("def",3)};
 };
 const h=get(target.home),a=get(target.away);if(!h||!a)return null;
 const diff=k=>h[k]-a[k];
 return {team:[diff("shots")/10,-diff("against")/10,diff("passAcc")*5,diff("def")/30],player:[diff("starts"),diff("playerShot"),diff("playerGoal")*4,diff("playerAssist")*4,diff("playerDef")/5],draw:[Math.abs(diff("shots"))/10,(h.shots+a.shots)/20,Math.abs(diff("playerGoal"))*4,Math.abs(diff("starts"))]};
}
function prob(p,x,w){
 const z=S.map((k,j)=>Math.log(p[k])+w[j].reduce((s,v,i)=>s+v*x[i],0)),max=Math.max(...z),e=z.map(v=>Math.exp(v-max)),sum=e.reduce((a,b)=>a+b,0);
 return Object.fromEntries(S.map((k,j)=>[k,e[j]/sum]));
}
export function fit(rows,field,cutoff){
 const g=rows.filter(r=>r.startMs+2*D<=cutoff&&r.asOf<=r.startMs-65*M&&validProb(r.base)&&S.includes(r.y)&&r[field]?.every(F));
 if(g.length<100)return null;
 const mean=g[0][field].map((_,j)=>g.reduce((s,r)=>s+r[field][j],0)/g.length),sd=mean.map((m,j)=>Math.max(.05,Math.sqrt(g.reduce((s,r)=>s+(r[field][j]-m)**2,0)/g.length)));
 const scale=x=>[1,...x.map((v,j)=>clamp((v-mean[j])/sd[j],-5,5))],X=g.map(r=>scale(r[field])),w=S.map(()=>Array(mean.length+1).fill(0));
 for(let it=0;it<300;it++){
  const grad=w.map(a=>a.map(()=>0));
  for(let i=0;i<g.length;i++){const p=prob(g[i].base,X[i],w);for(let j=0;j<3;j++)for(let k=0;k<X[i].length;k++)grad[j][k]+=(p[S[j]]-Number(g[i].y===S[j]))*X[i][k];}
  for(let j=0;j<3;j++)for(let k=0;k<w[j].length;k++)w[j][k]-=.1*(grad[j][k]/g.length+.15*w[j][k]);
 }
 return {mean,sd,w,n:g.length};
}
export function apply(r,field,f){
 if(!f)return r.base;
 return prob(r.base,[1,...r[field].map((v,j)=>clamp((v-f.mean[j])/f.sd[j],-5,5))],f.w);
}
const top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
function summary(rows,keys){
 return Object.fromEntries(keys.map(k=>{const g=rows.filter(r=>validProb(r[k])),draws=g.filter(r=>r.y==="draw").length,drawCalls=g.filter(r=>top(r[k])==="draw").length,drawHits=g.filter(r=>r.y==="draw"&&top(r[k])==="draw").length;return [k,{...metric(g,k),draws,drawCalls,drawHits}];}));
}
export function replay(rows){
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("DUPLICATE_MATCH");
 const features=[],skip={};const reject=k=>skip[k]=(skip[k]??0)+1;
 for(const r of [...rows].sort((a,b)=>a.startMs-b.startMs||a.id.localeCompare(b.id))){
  if(r.startMs>=end)continue;
  const t=r.startMs-65*M,q=predict(r,rows,t,{simulated:true});if(!q){reject("SCORE_HISTORY");continue;}
  const f=priorFeatures(r,rows,t);if(!f){reject("PLAYER_HISTORY");continue;}
  features.push({id:r.id,league:r.competition,startMs:r.startMs,asOf:t,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw",base:q.p120,elo:blend(q.p120,q.elo,.5),team:f.team,player:[...f.team,...f.player],draw:[...f.team,...f.player,...f.draw]});
 }
 const train=features.filter(r=>r.startMs+2*D<=cut),models=Object.fromEntries(["team","player","draw"].map(k=>[k,fit(train,k,cut)]));
 if(Object.values(models).some(x=>!x))throw Error("INSUFFICIENT_TRAIN");
 const test=features.filter(r=>r.startMs>=cut).map(r=>({...r,teamModel:apply(r,"team",models.team),playerModel:apply(r,"player",models.player),drawModel:apply(r,"draw",models.draw)}));
 const keys=["base","elo","teamModel","playerModel","drawModel"];
 if(!test.length||test.some(r=>train.some(x=>x.id===r.id)))throw Error("FOLD");
 return {trainN:train.length,testN:test.length,skips:skip,cut:new Date(cut).toISOString(),overall:summary(test,keys),byLeague:Object.fromEntries([...new Set(test.map(r=>r.league))].map(c=>[c,summary(test.filter(r=>r.league===c),keys)])),paired:Object.fromEntries(keys.slice(1).map(k=>[k,{candidateOnly:test.filter(r=>top(r[k])===r.y&&top(r.base)!==r.y).length,baselineOnly:test.filter(r=>top(r[k])!==r.y&&top(r.base)===r.y).length}])),fitN:Object.fromEntries(Object.entries(models).map(([k,v])=>[k,v.n])),simulated48h:true,actualHistoricalAvailabilityProven:false,currentStrength:false,marketComparisonAvailable:false,officialChanged:false,autoPromote:false};
}
