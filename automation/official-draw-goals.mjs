// Monitoring only: no prediction, price, result or lock creation.
// First production checkout containing official-draw-adaptive-v1 (UTC).
export const DRAW_CAMPAIGN_START=Date.parse("2026-12-20T00:11:25Z");
const F=Number.isFinite,M=60000,D=86400000,MIN=80,DAYS=28;
const pct=(n,d)=>d>0?Math.round(n/d*10000)/100:null;
const finiteDiff=(a,b)=>F(a)&&F(b)?a-b:null;
const goal=(value,target,ok)=>({value,target,status:ok===null?"WAITING_EVIDENCE":ok?"MET":"UNMET"});
export function drawGoalProgress(report,coverage){
 const n=report.verifiedFixtures,fitted=report.fittedFixtures,days=report.spanDays,base=report.base,market=report.market,model=report.adaptive;
 const integrity=coverage?.integrityOk===true,complete=coverage?.missingRepresentativeFixtures===0&&coverage?.overdueRepresentativeFixtures===0&&coverage?.conflictingFixtures===0;
 const compared=n>0&&[base,market,model,report.poisson,report.closeDraw].every(x=>x?.n===n&&Number.isSafeInteger(x.hit)&&x.hit>=0&&x.hit<=n);
 const probabilityComparable=compared&&[model.brier,model.logLoss,market.brier,market.logLoss,report.poisson.brier,report.poisson.logLoss].every(F);
 const probabilities=probabilityComparable?model.brier<market.brier&&model.logLoss<market.logLoss&&model.brier<=report.poisson.brier&&model.logLoss<=report.poisson.logLoss:null;
 const perCandidate=(metric,draw)=>{
  const actual=report.draw.base.actualDraw,drawComparable=compared&&actual>0&&draw.actualDraw===actual;
  const delta=compared?100*(metric.hit-base.hit)/n:null;
  const improved=compared?100*(metric.hit-base.hit)>=3*n:null;
  const marketAccuracy=compared?metric.hit>=market.hit:null;
  const drawImproved=drawComparable?draw.drawHit>report.draw.base.drawHit&&draw.drawHit>=draw.falseDraw:null;
  const goals={
   accuracyGainPp:goal(delta,3,improved),
   marketAccuracy:goal(compared?100*(metric.hit-market.hit)/n:null,0,marketAccuracy),
   drawHits:goal(draw.drawHit,report.draw.base.drawHit+1,drawImproved),
   drawRecallPct:goal(drawComparable?100*draw.drawHit/actual:null,drawComparable?100*report.draw.base.drawHit/actual:null,drawImproved),
   drawPrecisionPct:{value:pct(draw.drawHit,draw.predictedDraw),minimum:50},
   brierVsMarket:goal(probabilityComparable?finiteDiff(model.brier,market.brier):null,"STRICTLY_LOWER",probabilities===null?null:model.brier<market.brier),
   logLossVsMarket:goal(probabilityComparable?finiteDiff(model.logLoss,market.logLoss):null,"STRICTLY_LOWER",probabilities===null?null:model.logLoss<market.logLoss),
   probabilityVsRaw:goal(probabilityComparable?model.brier-report.poisson.brier:null,"NOT_WORSE_BRIER_AND_LOGLOSS",probabilities===null?null:model.brier<=report.poisson.brier&&model.logLoss<=report.poisson.logLoss)
  };
  const ready=integrity&&complete&&n>=MIN&&fitted>=MIN&&days>=DAYS&&improved===true&&marketAccuracy===true&&drawImproved===true&&probabilities===true;
  return {goals,manualReviewReady:ready};
 };
 const primary=perCandidate(model,report.draw.adaptive),closeDraw=perCandidate(report.closeDraw,report.draw.closeDraw);
 const status=!integrity?"INTEGRITY_HOLD":!complete?"COVERAGE_HOLD":n===0?(coverage?.lockedRepresentativeFixtures?"AWAITING_RESULTS":"WAITING_FIRST_PRE"):n<MIN||fitted<MIN||days<DAYS?"COLLECTING":primary.manualReviewReady||closeDraw.manualReviewReady?"MANUAL_REVIEW_ONLY":"TARGET_NOT_MET";
 return {version:1,status,officialChanged:false,autoPromote:false,
  sample:{verified:goal(n,MIN,n>=MIN),fitted:goal(fitted,MIN,fitted>=MIN),spanDays:goal(days,DAYS,days>=DAYS),progressPct:Math.min(100,pct(n,MIN))},coverage,adaptive:primary,closeDraw};
}

// A witnessed, usable quote in the original official 180–10 minute window
// is positive evidence of an opportunity, not proof of the entire offer list.
// Early quotes outside that window are NOT treated as analysis opportunities.
const window=(t,start,from,now)=>F(t)&&F(start)&&t>=from&&t<=now&&start-t>=10*M&&start-t<=180*M;
const quoteOk=q=>q?.version==="pregame-first-market-v1"&&q.source==="FRESH_BETMAN"&&q.market?.type==="moneyline"&&Array.isArray(q.market.choices)&&q.market.choices.length===3&&new Set(q.market.choices.map(x=>x.side)).size===3&&q.market.choices.every(x=>["win","draw","lose"].includes(x.side)&&F(x.odds)&&x.odds>1)&&F(q.lockedAt)&&q.lockedAt>=q.asOf;
export function observedOpportunity(r,from,now){
 if(r?.sport!=="축구"||!F(r.startMs)||r.startMs<from||!F(r.firstSeenAt))return false;
 const q=r.earlyMarketQuote;
 return (quoteOk(q)&&r.firstSeenAt<=q.asOf&&q.lockedAt<=r.startMs-10*M&&q.lockedAt<=now&&window(q.asOf,r.startMs,from,now))||
  (window(r.firstOddsAt,r.startMs,from,now)&&r.firstSeenAt<=r.firstOddsAt&&Array.isArray(r.odds)&&r.odds.some(x=>F(x.odds)&&x.odds>1));
}
export function opportunitySummary(ledger,official,now,from=DRAW_CAMPAIGN_START,{fixtureIdentity,blocked=new Set()}={}){
 const rows=ledger?.records;
 if(!Array.isArray(rows)||typeof fixtureIdentity!=="function"||!F(now)||!F(from)||now<from)return {status:"SOURCE_UNAVAILABLE",scope:"WITNESSED_ELIGIBLE_OFFERS_ONLY",observed:null};
 const groups=new Map(),pre=new Map();
 for(const r of rows){const k=fixtureIdentity(r);if(!k)continue;const a=groups.get(k)??[];a.push(r);groups.set(k,a);}
 for(const r of official){const k=fixtureIdentity(r);if(!k||!F(r.capturedAt)||!F(r.startMs)||r.capturedAt>=r.startMs||r.capturedAt>now)continue;const a=pre.get(k)??[];a.push(r);pre.set(k,a);}
 const v={observed:0,covered:0,deadlineCovered:0,alreadySavedBeforeCampaign:0,newSaved:0,retryable:0,nearKickoff:0,missedAfterKickoff:0,identityConflict:0};
 for(const [k,rs] of groups){
  if(!rs.some(r=>observedOpportunity(r,from,now)))continue;
  if(rs.length!==1||rs.some(r=>blocked.has(r.key)||r.identityQuarantine)||(pre.get(k)?.length??0)>1){v.identityConflict++;continue;}
  v.observed++;const r=rs[0],p=pre.get(k)?.[0];
  if(p){v.covered++;if(r.startMs-now<10*M)v.deadlineCovered++;if(p.capturedAt<from)v.alreadySavedBeforeCampaign++;else v.newSaved++;}
  else if(r.startMs<=now)v.missedAfterKickoff++;
  else if(r.startMs-now<10*M)v.nearKickoff++;
  else v.retryable++;
 }
 const due=v.deadlineCovered+v.missedAfterKickoff+v.nearKickoff;
 return {status:v.identityConflict?"IDENTITY_REVIEW":v.observed===0?"NO_WITNESSED_OPPORTUNITIES":"OBSERVED_ONLY",scope:"WITNESSED_ELIGIBLE_OFFERS_ONLY",...v,observedCoveragePct:pct(v.covered,v.observed),deadlineCoveragePct:pct(v.deadlineCovered,due),campaignAgeDays:Math.floor((now-from)/D),allIssuedGamesProven:false};
}
