// Independent research only: predeclared feature residual, Dixon-Coles and
// validation-learned convex ensemble. No result-derived selection or PRE mutation.
import {createHash} from "node:crypto";
import {eligibleDrawHistory} from "./official-draw-adaptive.mjs";
export const FEATURE_VERSION="official-draw-feature-v1";
const S=["승","무","패"],F=Number.isFinite,D=86400000;
const MIN=24,MIN_CLASS=5,RIDGE=16,BOUND=.65,MAX_SHIFT=.85,MIN_LEAGUE=10,MIN_VALIDATION=16;
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sigmoid=x=>1/(1+Math.exp(-x)),logit=p=>Math.log(p/(1-p));
const validProb=p=>!!p&&S.every(k=>F(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(S.reduce((n,k)=>n+p[k],0)-1)<1e-6;
const top=p=>S.slice().sort((a,b)=>p[b]-p[a]||S.indexOf(a)-S.indexOf(b))[0];
export const drawBucket=line=>line===0?"1X2":Number.isInteger(line)&&Math.abs(line)<=3?"H"+Math.abs(line):null;
const normalizedLeague=x=>typeof x==="string"?x.normalize("NFKC").trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu,""):"";
export function drawContext(pre,league){
 const h=pre?.expectedHome,a=pre?.expectedAway,l=normalizedLeague(league);
 return [h,a].every(v=>F(v)&&v>=0&&v<=6)&&l?{home:h,away:a,league:l}:null;
}
const validContext=c=>!!c&&drawContext({expectedHome:c.home,expectedAway:c.away},c.league)!==null&&c.league===normalizedLeague(c.league);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function features(c,line,leagues){
 // Fixed scaling, no standardization using validation/future observations.
 return [1,clamp((c.home+c.away-2.5)/2,-1,1),clamp((c.home-c.away)/3,-1,1),
  clamp(Math.abs(c.home-c.away+line)/3,0,1),...leagues.map(x=>Number(c.league===x))];
}
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
function eligible(history,line,cutoff,excludeId){
 // Existing strict proof-based selection first; missing context never selects a
 // different representative market from the same fixture.
 return eligibleDrawHistory(history,line,cutoff,excludeId).filter(r=>validContext(r.context)&&validProb(r.raw)&&Math.abs(r.raw["무"]-r.pDraw)<1e-9);
}
const digest=rows=>hash(rows.map(r=>[r.recordId,r.marketKey,r.line,r.startMs,r.capturedAt,r.verifiedAt,r.raw,r.context,r.actual,r.score??null,r.quote??null]));
function fitFeature(rows,line,cutoff){
 const n=rows.length,draws=rows.filter(r=>r.actual==="무").length;
 const reason=n<MIN?"INSUFFICIENT_PRIOR_FIXTURES":draws<MIN_CLASS||n-draws<MIN_CLASS?"INSUFFICIENT_OUTCOME_CLASSES":"FIT_PRIOR_ONLY";
 const leagues=reason!=="FIT_PRIOR_ONLY"?[]:[...new Set(rows.map(r=>r.context.league))].sort().filter(l=>{
  const a=rows.filter(r=>r.context.league===l),d=a.filter(r=>r.actual==="무").length;
  return a.length>=MIN_LEAGUE&&d>=3&&a.length-d>=3;
 });
 const x=rows.map(r=>features(r.context,r.line,leagues)),coef=Array(4+leagues.length).fill(0);
 if(reason==="FIT_PRIOR_ONLY"){
  // Convex ridge-penalized logistic residual on Poisson draw log odds.
  // Bounded gradient descent, fixed iteration count and Lipschitz step.
  const step=1/(RIDGE+x.reduce((s,v)=>s+dot(v,v)/4,0));
  for(let it=0;it<160;it++){
   const grad=coef.map(v=>RIDGE*v);
   for(let i=0;i<n;i++){
    const r=rows[i],e=sigmoid(logit(r.pDraw)+dot(coef,x[i]))-Number(r.actual==="무");
    for(let j=0;j<grad.length;j++)grad[j]+=e*x[i][j];
   }
   for(let j=0;j<coef.length;j++)coef[j]=clamp(coef[j]-step*grad[j],-BOUND,BOUND);
  }
 }
 return {bucket:drawBucket(line),cutoff,n,draws,reason,leagues,coef,maxVerifiedAt:n?Math.max(...rows.map(r=>r.verifiedAt)):null,digest:digest(rows)};
}
function correct(raw,ctx,line,fit){
 const shift=clamp(dot(fit.coef,features(ctx,line,fit.leagues)),-MAX_SHIFT,MAX_SHIFT);
 const p=sigmoid(logit(raw["무"])+shift),rest=(1-p)/(1-raw["무"]);
 return {"승":raw["승"]*rest,"무":p,"패":raw["패"]*rest};
}
const tau=(h,a,i,j,rho)=>i===0&&j===0?1-h*a*rho:i===0&&j===1?1+h*rho:i===1&&j===0?1+a*rho:i===1&&j===1?1-rho:1;
function dcVector(ctx,line,rho){
 const h=Math.max(.05,ctx.home),a=Math.max(.05,ctx.away);
 const po=x=>{const v=[Math.exp(-x)];for(let i=1;i<=12;i++)v.push(v[i-1]*x/i);return v;};
 const hp=po(h),ap=po(a),out={"승":0,"무":0,"패":0};
 for(let i=0;i<hp.length;i++)for(let j=0;j<ap.length;j++){
  const t=tau(h,a,i,j,rho);if(t<=0)return null;
  out[i+line>j?"승":i+line===j?"무":"패"]+=hp[i]*ap[j]*t;
 }
 const z=S.reduce((n,k)=>n+out[k],0);return Object.fromEntries(S.map(k=>[k,out[k]/z]));
}
const validScore=s=>Array.isArray(s)&&s.length===2&&s.every(v=>Number.isInteger(v)&&v>=0&&v<=30);
function dcFit(rows,ctx,line,cutoff){
 const g=rows.filter(r=>validScore(r.score)),low=g.filter(r=>r.score[0]<=1&&r.score[1]<=1).length;
 const reason=g.length<MIN?"INSUFFICIENT_PRIOR_SCORES":low<MIN_CLASS?"INSUFFICIENT_LOW_SCORE_CASES":"FIT_PRIOR_ONLY";
 let rho=0,best=Infinity;
 if(reason==="FIT_PRIOR_ONLY"){
  // Optimize low-score likelihood with shrinkage. Positivity checked for
  // every training and target distribution (the latter uses only PRE data).
  const contexts=[ctx,...g.map(r=>r.context)];
  for(let k=-12;k<=12;k++){
   const v=k/100;if(contexts.some(c=>[[0,0],[0,1],[1,0],[1,1]].some(([i,j])=>tau(Math.max(.05,c.home),Math.max(.05,c.away),i,j,v)<=.05)))continue;
   const loss=20*v*v-g.reduce((s,r)=>s+Math.log(tau(Math.max(.05,r.context.home),Math.max(.05,r.context.away),r.score[0],r.score[1],v)),0);
   if(loss<best-1e-12||Math.abs(loss-best)<=1e-12&&Math.abs(v)<Math.abs(rho)){rho=v;best=loss;}
  }
 }
 return {bucket:drawBucket(line),cutoff,n:g.length,low,reason,rho,maxVerifiedAt:g.length?Math.max(...g.map(r=>r.verifiedAt)):null,digest:digest(g)};
}
function baseForecast(raw,ctx,line,cutoff,history,excludeId){
 const rows=eligible(history,line,cutoff,excludeId),featureFit=fitFeature(rows,line,cutoff),dixonFit=dcFit(rows,ctx,line,cutoff);
 const feature=featureFit.reason==="FIT_PRIOR_ONLY"?correct(raw,ctx,line,featureFit):raw;
 const dixon=dixonFit.reason==="FIT_PRIOR_ONLY"?dcVector(ctx,line,dixonFit.rho):raw;
 return {featureFit,dixonFit,feature,dixon,rows};
}
const COMPONENTS=["poisson","feature","dixon","market"];
const combine=(p,w)=>Object.fromEntries(S.map(k=>[k,COMPONENTS.reduce((n,m,i)=>n+p[m][k]*w[i],0)]));
function validQuote(r){return r.quote&&validProb(r.quote.probabilities)&&F(r.quote.observedAt)&&r.quote.observedAt>0&&r.quote.observedAt<=r.capturedAt&&r.quote.observedAt<r.startMs;}
function learnWeights(rows,line,cutoff,history){
 // Weight selection uses predeclared 1/4 simplex grid and fully chronological
 // inner predictions, each itself trained only on results known earlier.
 const validation=rows.filter(validQuote).sort((a,b)=>a.quote.observedAt-b.quote.observedAt||a.recordId.localeCompare(b.recordId)).slice(-32);
 const draws=validation.filter(r=>r.actual==="무").length;
 const reason=validation.length<MIN_VALIDATION?"INSUFFICIENT_PRIOR_VALIDATION":draws<3||validation.length-draws<3?"INSUFFICIENT_VALIDATION_OUTCOMES":"FIT_PRIOR_VALIDATION";
 const meta={bucket:drawBucket(line),cutoff,n:validation.length,draws,reason,maxVerifiedAt:validation.length?Math.max(...validation.map(r=>r.verifiedAt)):null,digest:digest(validation),weights:null};
 if(reason!=="FIT_PRIOR_VALIDATION")return meta;
 const fold=validation.map(r=>{const b=baseForecast(r.raw,r.context,r.line,r.quote.observedAt,history,r.recordId);return {actual:r.actual,poisson:r.raw,feature:b.feature,dixon:b.dixon,market:r.quote.probabilities};});
 let best=Infinity,bestBrier=Infinity,weights=null;
 for(let a=0;a<=4;a++)for(let b=0;b<=4-a;b++)for(let c=0;c<=4-a-b;c++){
  const w=[a,b,c,4-a-b-c].map(x=>x/4);let loss=0,brier=0;
  for(const r of fold){const p=combine(r,w);loss-=Math.log(Math.max(1e-12,p[r.actual]));brier+=S.reduce((n,k)=>n+(p[k]-Number(k===r.actual))**2,0);}
  if(loss<best-1e-10||Math.abs(loss-best)<=1e-10&&brier<bestBrier-1e-10){best=loss;bestBrier=brier;weights=w;}
 }
 return {...meta,weights,validationLogLoss:best/fold.length,validationBrier:bestBrier/fold.length};
}
export function freezeFeatureDraw(raw,market,ctx,line,cutoff,history,excludeId,{ensemble=true}={}){
 if(!validProb(raw)||raw["무"]<=0||raw["무"]>=1||!validProb(market)||!validContext(ctx)||!drawBucket(line)||!F(cutoff)||!Array.isArray(history))return null;
 const b=baseForecast(raw,ctx,line,cutoff,history,excludeId);
 const weights=ensemble?learnWeights(b.rows,line,cutoff,history):null;
 const probs={poisson:raw,feature:b.feature,dixon:b.dixon,market};
 return {version:FEATURE_VERSION,context:ctx,featureFit:b.featureFit,dixonFit:b.dixonFit,ensembleFit:weights,feature:b.feature,dixon:b.dixon,ensemble:weights?.weights?combine(probs,weights.weights):null};
}
function fitMeta(f,line,cutoff){
 return f?.bucket===drawBucket(line)&&f.cutoff===cutoff&&Number.isInteger(f.n)&&f.n>=0&&/^[a-f0-9]{64}$/.test(f.digest)&&(f.n===0?f.maxVerifiedAt===null:F(f.maxVerifiedAt)&&f.maxVerifiedAt<cutoff);
}
export function verifyFeatureDraw(c,raw,market,ctx,line,cutoff){
 if(c?.version!==FEATURE_VERSION||!validContext(ctx)||!eq(c.context,ctx)||!validProb(raw)||raw["무"]<=0||raw["무"]>=1||!validProb(market))return false;
 const f=c.featureFit,d=c.dixonFit,e=c.ensembleFit;
 if(![f,d,e].every(x=>fitMeta(x,line,cutoff))||!Number.isInteger(f.draws)||f.draws<0||f.draws>f.n||!Array.isArray(f.leagues)||!f.leagues.every(l=>l&&l===normalizedLeague(l))||new Set(f.leagues).size!==f.leagues.length||!Array.isArray(f.coef)||f.coef.length!==4+f.leagues.length||!f.coef.every(v=>F(v)&&Math.abs(v)<=BOUND)||f.reason!==(f.n<MIN?"INSUFFICIENT_PRIOR_FIXTURES":f.draws<MIN_CLASS||f.n-f.draws<MIN_CLASS?"INSUFFICIENT_OUTCOME_CLASSES":"FIT_PRIOR_ONLY")||f.reason!=="FIT_PRIOR_ONLY"&&(f.leagues.length||f.coef.some(v=>v!==0)))return false;
 if(!Number.isInteger(d.low)||d.low<0||d.low>d.n||!F(d.rho)||Math.abs(d.rho)>.120001||d.reason!==(d.n<MIN?"INSUFFICIENT_PRIOR_SCORES":d.low<MIN_CLASS?"INSUFFICIENT_LOW_SCORE_CASES":"FIT_PRIOR_ONLY")||d.reason!=="FIT_PRIOR_ONLY"&&d.rho!==0)return false;
 if(!Number.isInteger(e.draws)||e.draws<0||e.draws>e.n||e.reason!==(e.n<MIN_VALIDATION?"INSUFFICIENT_PRIOR_VALIDATION":e.draws<3||e.n-e.draws<3?"INSUFFICIENT_VALIDATION_OUTCOMES":"FIT_PRIOR_VALIDATION"))return false;
 const feature=f.reason==="FIT_PRIOR_ONLY"?correct(raw,ctx,line,f):raw,dixon=d.reason==="FIT_PRIOR_ONLY"?dcVector(ctx,line,d.rho):raw;
 if(!validProb(feature)||!validProb(dixon)||!eq(c.feature,feature)||!eq(c.dixon,dixon))return false;
 if(e.reason!=="FIT_PRIOR_VALIDATION")return e.weights===null&&c.ensemble===null;
 return Array.isArray(e.weights)&&e.weights.length===4&&e.weights.every(v=>F(v)&&v>=0&&v<=1&&Number.isInteger(v*4))&&e.weights.reduce((s,v)=>s+v,0)===1&&F(e.validationLogLoss)&&e.validationLogLoss>=0&&F(e.validationBrier)&&e.validationBrier>=0&&eq(c.ensemble,combine({poisson:raw,feature,dixon,market},e.weights));
}
function wilson(hit,n){
 if(!n)return null;const z=1.96,p=hit/n,den=1+z*z/n,mid=(p+z*z/(2*n))/den,r=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den;return [Math.max(0,mid-r),Math.min(1,mid+r)];
}
function metrics(rows,key){
 const n=rows.length,actualDraw=rows.filter(r=>r.actual==="무").length,hit=rows.filter(r=>key==="official"?r.officialPick===r.actual:top(r[key])===r.actual).length;
 const isDraw=r=>key==="official"?r.officialPick==="무":top(r[key])==="무",drawPred=rows.filter(isDraw).length,drawHit=rows.filter(r=>isDraw(r)&&r.actual==="무").length;
 return {n,hit,miss:n-hit,accuracy:n?hit/n:null,accuracy95:wilson(hit,n),actualDraw,drawPred,drawHit,drawRecall:actualDraw?drawHit/actualDraw:null,drawPrecision:drawPred?drawHit/drawPred:null,brier:key==="official"||!n?null:rows.reduce((s,r)=>s+S.reduce((a,k)=>a+(r[key][k]-Number(k===r.actual))**2,0),0)/n,logLoss:key==="official"||!n?null:rows.reduce((s,r)=>s-Math.log(Math.max(1e-12,r[key][r.actual])),0)/n};
}
const paired=(rows,key)=>({improved:rows.filter(r=>r.officialPick!==r.actual&&top(r[key])===r.actual).length,worsened:rows.filter(r=>r.officialPick===r.actual&&top(r[key])!==r.actual).length});
function report(rows){
 const models=["official","poisson","market","feature","dixon"],full=rows.filter(r=>validProb(r.ensemble));
 const m=Object.fromEntries(models.map(k=>[k,metrics(rows,k)])),p=Object.fromEntries(models.slice(1).map(k=>[k,paired(rows,k)]));
 return {fixtures:rows.length,spanDays:rows.length?Math.floor((Math.max(...rows.map(r=>r.startMs))-Math.min(...rows.map(r=>r.startMs)))/D):0,models:m,pairedVsOfficial:p,featureFitted:rows.filter(r=>r.featureFit?.reason==="FIT_PRIOR_ONLY").length,dixonFitted:rows.filter(r=>r.dixonFit?.reason==="FIT_PRIOR_ONLY").length,
 ensembleCohort:{fixtures:full.length,models:Object.fromEntries([...models,"ensemble"].map(k=>[k,metrics(full,k)])),pairedVsOfficial:paired(full,"ensemble")},byFavorite:Object.fromEntries(["FAVORITE","NON_FAVORITE","TIED_FAVORITE"].map(k=>{const g=rows.filter(r=>{const max=Math.max(...S.map(s=>r.market[s])),tied=S.filter(s=>Math.abs(r.market[s]-max)<1e-9).length>1;return Math.abs(r.market[r.officialPick]-max)<1e-9?(tied?k==="TIED_FAVORITE":k==="FAVORITE"):k==="NON_FAVORITE";});return [k,{official:metrics(g,"official"),feature:metrics(g,"feature"),dixon:metrics(g,"dixon")}]})),byLeague:Object.fromEntries([...new Set(rows.map(r=>r.context.league))].sort().map(l=>{const g=rows.filter(r=>r.context.league===l);return [l,{official:metrics(g,"official"),feature:metrics(g,"feature"),dixon:metrics(g,"dixon"),paired:paired(g,"feature")}]}))};
}
// Representatives selected from every VALID pregame lock before result lookup.
export function featureBenchmark(locks,graded,history){
 const reports={};
 for(const b of ["1X2","H1","H2","H3"]){
  const candidates=locks.filter(l=>drawBucket(l.line)===b).sort((a,c)=>a.marketKey.localeCompare(c.marketKey));
  const reps=[...new Map(candidates.reverse().map(l=>[l.recordId,l])).values()],ids=new Set(reps.map(l=>JSON.stringify([l.recordId,l.marketKey])));
  const g=graded.filter(r=>ids.has(JSON.stringify([r.recordId,r.marketKey]))),diag=[],pros=[];
  for(const r of g){
   const ctx=r.featureContext;if(!validContext(ctx))continue;
   const c=freezeFeatureDraw(r.poisson,r.market,ctx,r.line,r.observedAt,history,r.recordId);
   if(c)diag.push({...r,context:ctx,feature:c.feature,dixon:c.dixon,ensemble:c.ensemble,featureFit:c.featureFit,dixonFit:c.dixonFit});
   if(r.featureDraw){const f=r.featureDraw;pros.push({...r,context:ctx,feature:f.feature,dixon:f.dixon,ensemble:f.ensemble,featureFit:f.featureFit,dixonFit:f.dixonFit});}
  }
  reports[b]={representativeLocks:reps.length,legacyLocks:reps.filter(l=>!l.featureDraw).length,prospectiveLocks:reps.filter(l=>l.featureDraw).length,pending:reps.length-g.length,missingContext:g.length-diag.length,historicalDiagnostic:{diagnosticOnly:true,strictPriorVerified:true,...report(diag)},prospective:{researchOnly:true,...report(pros),requiredFixtures:80,requiredFittedFixtures:80,requiredDays:28,manualReviewReady:false,autoPromote:false}};
 }
 return {version:FEATURE_VERSION,officialChanged:false,autoPromote:false,featureAvailability:{expectedTotal:true,expectedGoalDifference:true,handicapAdjustedDifference:true,leagueShrinkage:true,marketQuote:"FROZEN_THREE_WAY_ONLY",recentRawGoalDistribution:"NOT_PROVEN",trueXg:"NOT_PROVEN",elo:"NOT_COMPARABLE_AT_SAME_PRE_TIME",lineupCoachRest:"NOT_PROVEN"},cohorts:reports};
}
