// Research-only comparison. No live locks, settlement, odds, or promotion.
import {pathToFileURL} from "node:url";
import {archivedMlb,validateMlbSnapshot} from "./mlb-history-training.mjs";
import {scoringModel} from "./sport-specific.mjs";

const DAY=86400000, MIN=60000;
const round=x=>Number(x.toFixed(6));
const arms=["rawV5","priorHome","fixedHalfShrink"];
// Predeclared candidate; never tune on the evaluation rows.
export const SHRINK_WEIGHT=0.5;
function probability(p){
 if(!Number.isFinite(p)||p<=0||p>=1)throw Error("MLB_AUDIT_PROBABILITY");
 return p;
}
function metrics(rows,arm){
 const bins=Array.from({length:5},(_,i)=>({lower:i/5,upper:(i+1)/5,n:0,sumP:0,sumY:0}));
 let hits=0,brier=0,loss=0;
 for(const row of rows){
  const p=probability(row[arm]),y=row.y,b=bins[Math.min(4,Math.floor(p*5))];
  hits+=Number(Number(p>=0.5)===y);
  brier+=2*(p-y)**2;
  loss-=Math.log(y?p:1-p);
  b.n++;b.sumP+=p;b.sumY+=y;
 }
 const n=rows.length;
 return {graded:n,hits,hitRate:n?round(hits/n):null,brier:n?round(brier/n):null,logLoss:n?round(loss/n):null,
  reliability:bins.map(({lower,upper,n,sumP,sumY})=>({lower,upper,n,meanProbability:n?round(sumP/n):null,observedHomeWin:n?round(sumY/n):null}))};
}
export function mlbProbabilityAudit(snapshot){
 validateMlbSnapshot(snapshot);
 const history=[...snapshot.rows].sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff)||a.gamePk-b.gamePk);
 const evaluation=history.filter(r=>r.officialDate>="2026-05-15"),rows=[];
 for(const r of evaluation){
  const asOf=Date.parse(r.kickoff)-65*MIN;
  const prior=history.filter(p=>Date.parse(p.kickoff)+2*DAY<=asOf).map(p=>({
   sport:"야구",league:"MLB",home:p.home,away:p.away,startMs:Date.parse(p.kickoff),
   featureDateOnly:true,knownAt:Date.parse(p.kickoff)+2*DAY,sourceGamePk:p.gamePk,
   final:{homeScore:p.homeRuns,awayScore:p.awayRuns}
  }));
  const model=scoringModel({sport:"야구",league:"MLB",home:r.home,away:r.away},prior,asOf);
  if(!model)continue;
  const rawV5=probability(model.prob.win);
  const priorHome=probability((prior.filter(p=>p.final.homeScore>p.final.awayScore).length+10)/(prior.length+20));
  const fixedHalfShrink=probability((1-SHRINK_WEIGHT)*rawV5+SHRINK_WEIGHT*priorHome);
  rows.push({gamePk:r.gamePk,asOf,y:Number(r.homeRuns>r.awayRuns),rawV5,priorHome,fixedHalfShrink});
 }
 const summary=Object.fromEntries(arms.map(arm=>[arm,metrics(rows,arm)]));
 const paired={bothCorrect:0,rawOnly:0,shrinkOnly:0,bothWrong:0};
 for(const r of rows){
  const raw=Number(r.rawV5>=0.5)===r.y,shrink=Number(r.fixedHalfShrink>=0.5)===r.y;
  paired[raw?(shrink?"bothCorrect":"rawOnly"):(shrink?"shrinkOnly":"bothWrong")]++;
 }
 return {schema:"mlb-probability-audit-v1",eligible:evaluation.length,skipped:evaluation.length-rows.length,
  cutoffMinutes:65,simulatedAvailabilityHours:48,shrinkWeight:SHRINK_WEIGHT,summary,paired,
  retrospective:true,independentHoldout:false,liveTrainingEnabled:false,officialChanged:false,marketOddsAvailable:false,roi:null};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log("MLB_PROBABILITY_AUDIT "+JSON.stringify(mlbProbabilityAudit(archivedMlb())));
