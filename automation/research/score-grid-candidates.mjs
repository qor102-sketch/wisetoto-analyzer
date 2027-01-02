// Unpromoted research candidates. No official selection or settlement writes.
// Fixed parameters declared before any prospective observations; do not tune
// or backfill this version using completed target matches.
export const SCORE_RESEARCH_VERSION="score-grid-dc10-market20-v1";
const labels={threeWay:["승","무","패"],total:["언더","오버"]};
const finite=Number.isFinite;
const rho=-0.10,marketWeight=0.20;
const pmf=(mu)=>{let p=Math.exp(-mu),out=[p];for(let k=1;k<=24;k++){p*=mu/k;out.push(p);}return out;};
function validVector(v,keys){
 return v&&Object.keys(v).length===keys.length&&keys.every(k=>finite(v[k])&&v[k]>0&&v[k]<1)&&Math.abs(keys.reduce((s,k)=>s+v[k],0)-1)<1e-6;
}
function vector(home,away,kind,line,correction){
 const keys=labels[kind],out=Object.fromEntries(keys.map(k=>[k,0]));
 const h=pmf(home),a=pmf(away);let sum=0;
 for(let i=0;i<h.length;i++)for(let j=0;j<a.length;j++){
  const tau=i===0&&j===0?1-home*away*correction:i===0&&j===1?1+home*correction:i===1&&j===0?1+away*correction:i===1&&j===1?1-correction:1;
  if(tau<0)return null;
  const p=h[i]*a[j]*tau;sum+=p;
  const k=kind==="threeWay"?(i+line>j?"승":i+line===j?"무":"패"):(i+j<line?"언더":"오버");
  out[k]+=p;
 }
 if(!finite(sum)||sum<0.999999||sum>1.000001)return null;
 return Object.fromEntries(keys.map(k=>[k,out[k]/sum]));
}
// Three-way handicaps use signed HOME line, 0 = match result; total accepts
// only half-goal lines (integer totals with pushes need a different target).
export function scoreGridCandidates({expectedHome,expectedAway,kind,line,market}={}){
 const keys=labels[kind];
 if(!keys||![expectedHome,expectedAway].every(x=>finite(x)&&x>=0.05&&x<=6)||!finite(line)||
  (kind==="threeWay"?(!Number.isInteger(line)||Math.abs(line)>5):(line<0.5||line>9.5||!Number.isInteger(line-0.5)))||
  !validVector(market,keys))return null;
 const poisson=vector(expectedHome,expectedAway,kind,line,0),dixonColes=vector(expectedHome,expectedAway,kind,line,rho);
 if(!poisson||!dixonColes)return null;
 const dcMarket=Object.fromEntries(keys.map(k=>[k,(1-marketWeight)*dixonColes[k]+marketWeight*market[k]]));
 return {poisson,dixonColes,dcMarket,market:{...market}};
}
// Only live observation, with timestamped inputs already captured. Does not
// author historical locks; caller must supply verified PRE provenance and
// persist this record in a separate research store (not the official ledger).
export function freezeScoreGrid(input,{now=Date.now()}={}){
 if(!input||input.sport!=="축구"||typeof input.recordId!=="string"||!input.recordId.trim()||typeof input.marketKey!=="string"||!input.marketKey.trim()||
  ![input.startMs,input.sourceCapturedAt,now].every(finite)||input.sourceCapturedAt>now||now-input.sourceCapturedAt>5*60000||input.startMs-now<65*60000||
  ["actual","result","homeScore","awayScore"].some(k=>Object.hasOwn(input,k)))return null;
 const candidates=scoreGridCandidates(input);if(!candidates)return null;
 return {version:SCORE_RESEARCH_VERSION,recordId:input.recordId,marketKey:input.marketKey,startMs:input.startMs,capturedAt:now,
  sourceCapturedAt:input.sourceCapturedAt,kind:input.kind,line:input.line,candidates,researchOnly:true,autoPromote:false};
}
// For diagnostic comparisons of independently settled rows only. Does not
// count replays toward prospective sample size or authorize model promotion.
export function compareScoreGridRows(rows){
 const results={},seen=new Set();
 for(const r of rows){
  const keys=labels[r.kind],id=JSON.stringify([r.recordId,r.marketKey]);
  if(!keys||!keys.includes(r.actual)||!keys.includes(r.officialPick)||seen.has(id)||!r.candidates||
   !["poisson","dixonColes","dcMarket","market"].every(k=>validVector(r.candidates[k],keys)))throw Error("INVALID_OR_DUPLICATE_RESEARCH_ROW");
  seen.add(id);
  for(const k of ["poisson","dixonColes","dcMarket","market"]){
   const x=results[k]??={n:0,hit:0,brierSum:0,logLossSum:0,actualDraws:0,drawHits:0,extraHits:0,lostHits:0};
   const v=r.candidates[k],pick=[...keys].sort((a,b)=>v[b]-v[a])[0];
   x.n++;x.hit+=Number(pick===r.actual);x.brierSum+=keys.reduce((s,y)=>s+(v[y]-Number(y===r.actual))**2,0);
   x.logLossSum-=Math.log(Math.max(1e-15,v[r.actual]));
   x.actualDraws+=Number(r.actual==="무");x.drawHits+=Number(r.actual==="무"&&pick==="무");
   x.extraHits+=Number(pick===r.actual&&r.officialPick!==r.actual);x.lostHits+=Number(pick!==r.actual&&r.officialPick===r.actual);
  }
 }
 return Object.fromEntries(Object.entries(results).map(([k,x])=>[k,{...x,accuracy:x.hit/x.n,brier:x.brierSum/x.n,logLoss:x.logLossSum/x.n,drawRecall:x.actualDraws?x.drawHits/x.actualDraws:null}]));
}
