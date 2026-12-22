// Predeclared, independent research challenger. Fit only exact verified PRE
// history available before the current market snapshot. No retrospective lock.
import {createHash} from "node:crypto";
const F=Number.isFinite,S=["승","무","패"],D=86400000;
export const ADAPTIVE_VERSION="official-draw-adaptive-v1";
const MIN=12,MIN_CLASS=3,MAX_OFFSET=.7,RIDGE=12,MODEL_WEIGHT=.35;
const bucket=line=>line===0?"1X2":Number.isInteger(line)&&Math.abs(line)<=3?"H"+Math.abs(line):null;
const sigmoid=x=>1/(1+Math.exp(-x));
const logit=p=>Math.log(p/(1-p));
const valid=p=>p&&S.every(s=>F(p[s])&&p[s]>=0&&p[s]<=1)&&Math.abs(S.reduce((n,s)=>n+p[s],0)-1)<1e-6;
const top=p=>S.slice().sort((a,b)=>p[b]-p[a]||S.indexOf(a)-S.indexOf(b))[0];
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function eligibleDrawHistory(history,line,cutoff,excludeId){
 if(!F(cutoff)||!bucket(line))return [];
 const candidates=history.filter(r=>r.recordId!==excludeId&&typeof r.recordId==="string"&&r.recordId&&typeof r.marketKey==="string"&&bucket(r.line)===bucket(line)&&[r.startMs,r.capturedAt,r.verifiedAt,r.pDraw].every(F)&&r.capturedAt>0&&r.capturedAt<r.startMs&&r.verifiedAt>r.startMs&&r.verifiedAt<cutoff&&r.startMs>=cutoff-180*D&&r.pDraw>0&&r.pDraw<1&&S.includes(r.actual))
 .sort((a,b)=>a.recordId.localeCompare(b.recordId)||a.marketKey.localeCompare(b.marketKey));
 // Multiple handicap lines or duplicate ledger rows must not add sample weight.
 const grouped=new Map();for(const r of candidates){const a=grouped.get(r.recordId)??[];a.push(r);grouped.set(r.recordId,a);}
 return [...grouped.values()].filter(g=>new Set(g.map(r=>r.marketKey)).size===g.length).map(g=>g[0]);
}
export function fitDrawPrior(history,line,cutoff,excludeId){
 if(!F(cutoff)||!bucket(line))return null;
 const rows=eligibleDrawHistory(history,line,cutoff,excludeId);
 const n=rows.length,draws=rows.filter(r=>r.actual==="무").length,expected=rows.reduce((s,r)=>s+r.pDraw,0);
 const reason=n<MIN?"INSUFFICIENT_PRIOR_FIXTURES":draws<MIN_CLASS||n-draws<MIN_CLASS?"INSUFFICIENT_OUTCOME_CLASSES":"FIT_PRIOR_ONLY";
 // Regularized one-parameter log-odds intercept; the remaining two
 // probabilities retain their original relative ratio. No test-set tuning.
 let lo=-MAX_OFFSET,hi=MAX_OFFSET;
 if(reason==="FIT_PRIOR_ONLY")for(let i=0;i<45;i++){const m=(lo+hi)/2,grad=RIDGE*m+rows.reduce((s,r)=>s+sigmoid(logit(r.pDraw)+m)-Number(r.actual==="무"),0);if(grad>0)hi=m;else lo=m;}
 const offset=reason==="FIT_PRIOR_ONLY"?(lo+hi)/2:0;
 return {version:ADAPTIVE_VERSION,bucket:bucket(line),cutoff,n,draws,expected,offset,reason,maxVerifiedAt:n?Math.max(...rows.map(r=>r.verifiedAt)):null,digest:hash(rows.map(r=>[r.recordId,r.marketKey,r.line,r.startMs,r.capturedAt,r.verifiedAt,r.pDraw,r.actual]))};
}
export function applyDrawPrior(p,fit){
 if(!valid(p)||!fit||!F(fit.offset)||Math.abs(fit.offset)>MAX_OFFSET||p["무"]<=0||p["무"]>=1)return null;
 const d=sigmoid(logit(p["무"])+fit.offset),rest=(1-d)/(1-p["무"]);
 return {"승":p["승"]*rest,"무":d,"패":p["패"]*rest};
}
function validFit(fit,line,cutoff){
 return fit?.version===ADAPTIVE_VERSION&&fit.bucket===bucket(line)&&fit.cutoff===cutoff&&Number.isSafeInteger(fit.n)&&fit.n>=0&&Number.isSafeInteger(fit.draws)&&fit.draws>=0&&fit.draws<=fit.n&&F(fit.expected)&&fit.expected>=0&&fit.expected<=fit.n&&F(fit.offset)&&Math.abs(fit.offset)<=MAX_OFFSET&&/^[0-9a-f]{64}$/.test(fit.digest)&&(fit.n===0?fit.maxVerifiedAt===null:F(fit.maxVerifiedAt)&&fit.maxVerifiedAt<cutoff)&&fit.reason===(fit.n<MIN?"INSUFFICIENT_PRIOR_FIXTURES":fit.draws<MIN_CLASS||fit.n-fit.draws<MIN_CLASS?"INSUFFICIENT_OUTCOME_CLASSES":"FIT_PRIOR_ONLY")&&(fit.reason==="FIT_PRIOR_ONLY"||fit.offset===0);
}
function project(poisson,market,fit){
 const corrected=applyDrawPrior(poisson,fit);
 if(!valid(corrected)||!valid(market))return null;
 const probabilities=Object.fromEntries(S.map(s=>[s,MODEL_WEIGHT*corrected[s]+(1-MODEL_WEIGHT)*market[s]]));
 const pick=top(probabilities);
 // Explicit secondary decision policy, not inflated probabilities. A draw
 // call needs two agreeing signals, sufficient prior history, and a near tie.
 const closeDrawPick=fit.reason==="FIT_PRIOR_ONLY"&&probabilities["무"]>=.28&&probabilities["무"]>=.9*probabilities[pick]&&corrected["무"]>=.20&&market["무"]>=.20?"무":pick;
 return {version:ADAPTIVE_VERSION,fit,modelWeight:MODEL_WEIGHT,corrected,probabilities,pick,closeDrawPick};
}
export function freezeAdaptiveDraw(poisson,market,line,cutoff,history,excludeId){
 const fit=fitDrawPrior(history,line,cutoff,excludeId);return fit?project(poisson,market,fit):null;
}
export function verifyAdaptiveDraw(candidate,poisson,market,line,cutoff){
 if(!validFit(candidate?.fit,line,cutoff))return false;
 const rebuilt=project(poisson,market,candidate.fit);
 return rebuilt!==null&&JSON.stringify(candidate)===JSON.stringify(rebuilt);
}
