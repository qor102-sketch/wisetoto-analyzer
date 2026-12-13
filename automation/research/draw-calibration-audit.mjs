// Research-only draw calibration; no live candidate or existing prediction mutation.
import {predict,scoreProb,DATES} from "./goal-distribution-research.mjs";
import {validProb,metric,temperature} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const top=p=>[...S].sort((a,b)=>p[b]-p[a]||a.localeCompare(b))[0];
export const IDENTITY=Object.freeze({rho:0,drawScale:1,t:1});
export function calibrated(row,fit=IDENTITY){
 if(!F(fit.rho)||!F(fit.drawScale)||fit.drawScale<=0||!F(fit.t)||fit.t<=0)throw Error("BAD_CALIBRATION");
 const p=scoreProb(row.lh,row.la,fit.rho),z=1+(fit.drawScale-1)*p.draw;
 return temperature({win:p.win/z,draw:p.draw*fit.drawScale/z,lose:p.lose/z},fit.t);
}
export function score(rows,key){
 const g=rows.filter(r=>validProb(r[key])&&S.includes(r.y)),n=g.length,actual=g.filter(r=>r.y==="draw").length,called=g.filter(r=>top(r[key])==="draw").length,hit=g.filter(r=>r.y==="draw"&&top(r[key])==="draw").length;
 return {...metric(g,key),draws:actual,drawCalls:called,drawHits:hit,drawRecall:actual?hit/actual:null,drawPrecision:called?hit/called:null,drawBrier:n?g.reduce((s,r)=>s+(r[key].draw-Number(r.y==="draw"))**2,0)/n:null,meanDrawProb:n?g.reduce((s,r)=>s+r[key].draw,0)/n:null};
}
export function fit(rows,cutoff,{min=100,simulated=false}={}){
 const train=rows.filter(r=>F(r.asOf)&&F(r.startMs)&&r.asOf<=r.startMs-65*M&&r.startMs+2*D<cutoff&&S.includes(r.y)&&F(r.lh)&&F(r.la)&&(simulated||F(r.verifiedAt)&&r.verifiedAt>r.startMs&&r.verifiedAt<cutoff));
 if(train.length<min)return {...IDENTITY,n:train.length,reason:"INSUFFICIENT_CALIBRATION"};
 let best=null;
 // Negative rho is a low-score correction; nonnegative rho restricted to .03
 // keeps all score factors positive even at maximum rates (5,5).
 for(const rho of [0,-.04,-.08,-.12,.03])for(const drawScale of [1,.85,1.15,1.3])for(const t of [1,.85,1.15,1.3]){
  const params={rho,drawScale,t},g=train.map(r=>({...r,p:calibrated(r,params)})),m=metric(g,"p");
  const objective=m.logLoss+.06*rho*rho+.03*Math.log(drawScale)**2+.03*Math.log(t)**2;
  if(!best||objective<best.objective-1e-12)best={...params,n:train.length,objective,reason:"FIT_PRIOR_ONLY"};
 }
 return best;
}
function paired(g,k){
 let both=0,candidateOnly=0,baselineOnly=0,neither=0;
 for(const r of g){const a=top(r[k])===r.y,b=top(r.raw)===r.y;if(a&&b)both++;else if(a)candidateOnly++;else if(b)baselineOnly++;else neither++;}
 return {both,candidateOnly,baselineOnly,neither};
}
export function replayDraw(rows){
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("DUPLICATE_ARCHIVE_ID");
 const train=[],test=[];
 for(const r of rows.filter(r=>r.regulationConfirmed===true&&r.startMs>=DATES.validation&&r.startMs<DATES.end).sort((a,b)=>a.startMs-b.startMs||String(a.id).localeCompare(String(b.id)))){
  const asOf=r.startMs-65*M,p=predict(r,rows,asOf,{simulated:true});if(!validProb(p?.p120))continue;
  const x={id:r.id,competition:r.competition,startMs:r.startMs,asOf,lh:p.meanHome,la:p.meanAway,raw:p.p120,y:r.hs>r.as?"win":r.hs<r.as?"lose":"draw"};
  if(r.startMs+2*D<DATES.test)train.push(x);else if(r.startMs>=DATES.test)test.push(x);
 }
 const global=fit(train,DATES.test,{simulated:true}),leagues={};
 for(const c of new Set(test.map(r=>r.competition))){const f=fit(train.filter(r=>r.competition===c),DATES.test,{min:100,simulated:true});leagues[c]=f.reason==="FIT_PRIOR_ONLY"?f:{...global,n:f.n,reason:"POOLED_FALLBACK"};}
 const graded=test.map(r=>({...r,global:calibrated(r,global),league:calibrated(r,leagues[r.competition])}));
 const summary=g=>Object.fromEntries(["raw","global","league"].map(k=>[k,{...score(g,k),paired:paired(g,k)}]));
 return {schema:"draw-calibration-audit-v1",archiveN:rows.length,trainN:train.length,testN:test.length,dates:DATES,global,leagues,test:summary(graded),byLeague:Object.fromEntries(Object.keys(leagues).map(c=>[c,summary(graded.filter(r=>r.competition===c))])),trainIds:train.map(r=>r.id),testRows:graded,simulated48h:true,previouslyExaminedArchive:true,marketComparisonAvailable:false,officialChanged:false,autoPromote:false};
}
