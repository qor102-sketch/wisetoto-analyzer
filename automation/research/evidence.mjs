import {lockMarketDraw,evaluateMarketDraw,marketDrawReport} from "./market-draw-prospective.mjs";
import {captureFirstQuote,unifiedEvaluation,unifiedReport} from "./unified-lock.mjs";
import {lockModelReserve,evaluateModelReserve,modelReserveReport} from "./model-lock-reserve.mjs";
import {lockElo,evaluateElo,eloReport} from "./poisson-elo-prospective.mjs";
import {lockPoisson,evaluatePoisson,poissonReport} from "./poisson120-prospective.mjs";
// Separate pregame market-evidence research. This is NOT the existing PRE engine.
// Never backfill past kickoff, never use final scores as pregame features.
import {sportName} from "../logic.mjs";
import {isNbaGame,withoutNba,purgeNbaResearchState} from "../nba-policy.mjs";
import {focusRows} from "../sport-focus.mjs";
import {buildPilotReport,selectPostPilotTop1} from "./pilot-top1.mjs";
import {lockAccuracyShadow,buildAccuracyShadowReport} from "./accuracy-shadow.mjs";
import {lockSportShadows,buildSportShadowReport} from "./sport-shadow.mjs";
import {activateV4,lockV4,coverageReport} from "./coverage-shadow.mjs";
import {lockEarly,earlyReport} from "./early-shadow.mjs";
import {activateAdvanced,lockAdvanced,advancedReport} from "./early-advanced.mjs";
import {activateResilience,lockResilience,resilienceReport,basketballAudit} from "./t60-resilience.mjs";
import {activatePrecision,lockPrecision,precisionReport,deadlinePrecision} from "./t60-precision.mjs";
import {activateSpecific,lockSpecific,specificReport,specificDeadline,strictSpecificDeadline} from "./sport-specific.mjs";
import {lockProspective,prospectiveReport,lockReserve,reserveReport} from "./prospective-accuracy.mjs";
import {lockCompetition,competitionReport,updateCompetitionEvaluation} from "./competition-prospective.mjs";
export const SCHEMA="wisetoto-market-evidence-v1";
const MINUTE=60_000,HOUR=60*MINUTE,DAY=24*HOUR;
const MAX_SNAPSHOTS=24;
const clean=v=>String(v??"").normalize("NFKC").toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g,"").replace(/\b(fc|cf|bc|bk|sc|club)\b/g,"").replace(/[^a-z0-9가-힣]/g,"");
const okayTeams=g=>[g.home,g.away].every(t=>typeof t==="string"&&t.trim()&&!/^(미정|tbd|tba|unknown|-)$/i.test(t.trim()));
export function fixtureId(g){
 if(isNbaGame(g))return null;
 const start=Number(g.gameDateMs??new Date(g.gameDate).getTime());
 const sport=sportName(g.sport);
 return sport&&Number.isFinite(start)&&okayTeams(g)
   ? [sport,start,clean(g.home),clean(g.away)].join("|"):null;
}
export function normalizeMoneyline(game) {
 // Reject Betman's 5-point/1-point special result markets, totals, handicaps,
 // nonstandard settlement and unknown selections. Only ordinary full-time W/D/L.
 const sport=sportName(game.sport);
 const allowed=sport==="축구"?["win","draw","lose"]:["win","lose"];
 const markets=(Array.isArray(game.markets)?game.markets:[]).filter(m=>
   m?.type==="moneyline" && /승무패|승패/.test(String(m.betName??"")) &&
   !/승5패|승1패|핸디|전반|후반|세트|연장/.test(String(m.betName??"")));
 for(const m of markets){
   const arr=m.selections;
   if(!Array.isArray(arr)||arr.length!==allowed.length)continue;
   const bySide=new Map();
   for(const choice of arr){
     const side=String(choice?.side??"");
     const odds=Number(choice?.odds);
     if(!allowed.includes(side)||!Number.isFinite(odds)||odds<=1.02||odds>100||bySide.has(side))break;
     bySide.set(side,{side,label:String(choice.label??side),odds});
   }
   if(bySide.size!==allowed.length)continue;
   const overround=allowed.reduce((sum,side)=>sum+1/bySide.get(side).odds,0);
   if(overround<0.99||overround>1.25)continue;
   const choices=allowed.map(side=>({...bySide.get(side),p:(1/bySide.get(side).odds)/overround}));
   return {name:String(m.betName),type:"moneyline",hold:Number((overround-1).toFixed(5)),choices};
 }
 return null;
}
function resultSide(fixture,truth) {
 const home=Number(truth?.result?.homeScore??truth?.homeScore);
 const away=Number(truth?.result?.awayScore??truth?.awayScore);
 if(!Number.isFinite(home)||!Number.isFinite(away))return null;
 return home>away?"win":home<away?"lose":"draw";
}
export function observeCandidate(fixture){
 const snapshots=fixture.snapshots??[];
 if(snapshots.length<2)return {stage:"COLLECTING",reason:"독립된 경기 전 시장 관측 2회 미만",top1:null};
 const open=snapshots[0],latest=snapshots[snapshots.length-1];
 if(latest.at-open.at<30*MINUTE)return {stage:"COLLECTING",reason:"최초/최근 관측 30분 미만",top1:null};
 const first=open.market,last=latest.market;
 if(!first||!last)return {stage:"HOLD",reason:"비교 가능한 일반 승패 시장 없음",top1:null};
 const shifts=last.choices.map(choice=>{
   const old=first.choices.find(s=>s.side===choice.side);
   return old?{...choice,openP:old.p,shift:choice.p-old.p}:null;
 }).filter(Boolean).sort((a,b)=>b.shift-a.shift||b.p-a.p);
 const leader=shifts[0];
 if(!leader||leader.shift<0.02)return {stage:"HOLD",reason:"유의미한 시장 확률 이동(2%p) 없음",top1:null};
 return {stage:"WATCH",reason:"배당 이동 관찰만으로 적중확률 또는 +EV를 확정할 수 없음",
   top1:{side:leader.side,label:leader.label,odds:leader.odds,
     marketProbability:Number(leader.p.toFixed(5)),
     openProbability:Number(leader.openP.toFixed(5)),
     shift:Number(leader.shift.toFixed(5)),
     marketHold:last.hold,asOf:latest.at}};
}
// Time-ordered, league-specific experimental calibration. No current fixture
// result or later provider verification may enter the training/backtest window.
function confidence(candidate,fixtures,sport,league,now){
 const cutoff=Math.min(now,Number(candidate.asOf));
 const sameLeague=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/\s/g,"")===
   String(league??"").normalize("NFKC").toLowerCase().replace(/\s/g,"");
 const eligible=(fixtures??[]).filter(f=>f.sport===sport&&f.truth&&!f.truth.untrained
   &&f.startMs<cutoff&&Number.isFinite(f.truth.verifiedAt)
   &&f.truth.verifiedAt>f.startMs&&f.truth.verifiedAt<cutoff
   &&f.frozenCandidate&&Number.isFinite(f.frozenCandidate.asOf)
   &&f.frozenCandidate.asOf<f.startMs
   &&Number.isFinite(f.frozenCandidate.marketProbability)
   &&Number.isFinite(f.frozenCandidate.odds)
   &&["win","draw","lose"].includes(f.frozenCandidate.side));
 const leagueHistory=eligible.filter(f=>sameLeague(f.league))
   .sort((a,b)=>a.frozenCandidate.asOf-b.frozenCandidate.asOf);
 const history=leagueHistory.filter(f=>Math.abs(f.frozenCandidate.marketProbability-candidate.marketProbability)<=0.15);
 const insufficient=(reason,backtest=null)=>({samples:history.length,sportSamples:eligible.length,
    leagueSamples:leagueHistory.length,qualified:false,reason,backtest});
 if(eligible.length<80||leagueHistory.length<60||history.length<50)
   return insufficient("종목 80·리그 60·유사확률 50 경기 이상 검증표본 필요");
 const test=[];
 // For each archived prediction, only outcomes VERIFIED by THAT prediction timestamp
 // can be used. This avoids leakage from delayed results or hindsight research.
 for(const row of leagueHistory){
   const at=row.frozenCandidate.asOf;
   const prior=leagueHistory.filter(f=>f.startMs<at&&f.truth.verifiedAt<at
     &&f.frozenCandidate.asOf<at
     &&Math.abs(f.frozenCandidate.marketProbability-row.frozenCandidate.marketProbability)<=0.15);
   if(prior.length<20)continue;
   const y=row.truth.winner===row.frozenCandidate.side?1:0;
   const p=row.frozenCandidate.marketProbability;
   const wins=prior.filter(f=>f.truth.winner===f.frozenCandidate.side).length;
   const estimate=(wins+40*p)/(prior.length+40);
   test.push({market:(p-y)**2,model:(estimate-y)**2});
 }
 if(test.length<20)return insufficient("시간순 외부 검증 20건 미만",{samples:test.length});
 const marketBrier=test.reduce((x,y)=>x+y.market,0)/test.length;
 const modelBrier=test.reduce((x,y)=>x+y.model,0)/test.length;
 const backtest={samples:test.length,marketBrier:Number(marketBrier.toFixed(5)),
   modelBrier:Number(modelBrier.toFixed(5)),improved:modelBrier+0.002<marketBrier};
 if(!backtest.improved)return insufficient("시간순 Brier 점수 개선 확인되지 않음",backtest);
 const wins=history.filter(f=>f.truth.winner===f.frozenCandidate.side).length;
 const p=candidate.marketProbability,priorWeight=40;
 const calibrated=(wins+priorWeight*p)/(history.length+priorWeight);
 const sd=Math.sqrt(calibrated*(1-calibrated)/(history.length+priorWeight+1));
 const lower=Math.max(0,calibrated-1.645*sd);
 return {samples:history.length,sportSamples:eligible.length,leagueSamples:leagueHistory.length,
   qualified:true,probability:Number(calibrated.toFixed(5)),
   conservativeProbability:Number(lower.toFixed(5)),
   conservativeEV:Number((lower*candidate.odds-1).toFixed(5)),backtest,
   reason:"동일 리그 선행 종료 결과·시간순 OOS 검증·90% 단측 보수적 EV"};
}
export function decideEvidence(fixture,fixtures,now){
 const observed=observeCandidate(fixture);
 if(!observed.top1)return observed;
 const conf=confidence(observed.top1,fixtures,fixture.sport,fixture.league,now);
 if(!conf.qualified)return {...observed,reason:conf.reason,calibration:conf};
 if(conf.conservativeEV>0.03)
   return {...observed,stage:"RESEARCH_TOP1",reason:"선행 검증표본과 보수적 +EV 기준 충족 (실험)",calibration:conf};
 return {...observed,reason:"보수적 EV 기준 미충족 — 관찰 후보만 표시",calibration:conf};
}
export function ingestEvidence(state,feed,now,verifiedRecords=[],observedAt=now,collectionRecords=[]){
 if(!feed?.ok||!Array.isArray(feed.games))throw Error("official feed required");
 if(!Number.isFinite(observedAt)||observedAt>now||now-observedAt>5*MINUTE)
   throw Error("Never backdate a stale research feed");
 const migrated=purgeNbaResearchState(state,now);
 state=migrated.state;
 const eligibleGames=state.sportFocus?focusRows(feed.games):withoutNba(feed.games);
 const existing=state.sportFocus?focusRows(state.fixtures):withoutNba(state?.fixtures);
 if(state.sportFocus){verifiedRecords=focusRows(verifiedRecords);collectionRecords=focusRows(collectionRecords);}
 const byId=new Map(existing.filter(f=>f?.id&&Number.isFinite(f.startMs)).map(f=>[f.id,{...f,snapshots:[...(f.snapshots||[])]}]));
 let captured=0,examined=0,settled=0;
 const currentMarkets=new Map();
 for(const g of eligibleGames){
   const id=fixtureId(g),start=Number(g.gameDateMs??new Date(g.gameDate).getTime());
   if(!id||start-now<10*MINUTE||start-now>7*DAY)continue;
   examined++;
   const market=normalizeMoneyline(g);
   if(!market)continue;
   currentMarkets.set(id,market);
   const sport=sportName(g.sport);
   let f=byId.get(id);
   if(!f){
     f={id,sport,league:String(g.league??""),home:String(g.home),away:String(g.away),
       startMs:start,firstSeenAt:observedAt,lastSeenAt:observedAt,snapshots:[],truth:null,frozenCandidate:null};
     byId.set(id,f);
   }
   const last=f.snapshots[f.snapshots.length-1];
   // Never overwrite earlier real odds; retain at most a 30-min cadence.
   if(!last||observedAt-last.at>=30*MINUTE){
     f.snapshots.push({at:observedAt,market});
     // Preserve the original opening quote permanently within the bounded
     // per-fixture history; evict intermediate points, never the opener.
     if(f.snapshots.length>MAX_SNAPSHOTS)
       f.snapshots=[f.snapshots[0],...f.snapshots.slice(-(MAX_SNAPSHOTS-1))];
     captured++;
   }
   f.lastSeenAt=observedAt;
 }
 const records=withoutNba(verifiedRecords);
 for(const record of records){
   if(record?.verificationStatus!=="VERIFIED"||!Number.isFinite(Number(record?.verifiedAt))||
     Number(record.verifiedAt)>now||
     !Number.isFinite(Number(record?.capturedAt))||
     Number(record.capturedAt)>=Number(record.startMs))continue;
   const id=fixtureId({sport:record.sport,home:record.home,away:record.away,gameDateMs:record.startMs});
   const f=byId.get(id);
   if(!f||f.truth||Number(record.verifiedAt)<f.startMs)continue;
   const winner=resultSide(f,record);
   if(!winner||(winner==="draw"&&f.sport!=="축구"))continue;
   const frozen=f.frozenCandidate;
   f.truth={winner,verifiedAt:Number(record.verifiedAt),source:String(record.result?.source??"verified-tracker")};
   settled++;
   // Never create or re-select historic TOP1 using known final outcome.
   if(!frozen)f.truth={...f.truth,untrained:true};
 }
 // Never silently evict older study fixtures. The workflow archives them
 // durably, before the rolling research file is compacted.
 let fixtures=[...byId.values()].filter(f=>f.startMs<now+7*DAY)
   .sort((a,b)=>b.startMs-a.startMs||a.id.localeCompare(b.id));
 for(const f of fixtures){
   if(!f.frozenCandidate&&f.startMs<=now){
     // No after-kickoff selection, including after a missed runner scan.
     f.frozenCandidate=f.lastEvidence?.top1??null;
   }
   if(f.startMs>now)f.lastEvidence=decideEvidence(f,fixtures,now);
 }
 const priorPilot=state?.pilot??null;
 // Start only from the first actual fresh nonempty provider observation.
 // Never backdate to PR creation or data already present in frozen PRE.
 const startedAt=Number.isFinite(priorPilot?.startedAt)?priorPilot.startedAt:
   (eligibleGames.length?observedAt:null);
 const milestone=startedAt===null?0:Math.min(4,Math.max(0,Math.floor((now-startedAt)/(7*DAY))));
 const pilot=startedAt===null?null:{...priorPilot,startedAt,lastReportedWeek:milestone};
 let shadowLocked=0;
 for(const f of fixtures)if(lockAccuracyShadow(f,fixtures,pilot,now,observedAt))shadowLocked++;
 const sportShadowLocked=lockSportShadows(fixtures,currentMarkets,collectionRecords,pilot,now,observedAt);
 const coverageV4StartedAt=activateV4(state,pilot,now);
 const coverageV4Activated=coverageV4StartedAt!==null&&coverageV4StartedAt!==state.coverageV4StartedAt;
 const coverageV4Locked=lockV4(fixtures,currentMarkets,collectionRecords,pilot,coverageV4StartedAt,now,observedAt);
 const earlyShadowLocked=lockEarly(fixtures,currentMarkets,collectionRecords,pilot,coverageV4StartedAt,now,observedAt);
 const advancedStartedAt=activateAdvanced(state,pilot,now);
 const advancedActivated=advancedStartedAt!==null&&advancedStartedAt!==state.advancedStartedAt;
 const advancedLocked=lockAdvanced(fixtures,currentMarkets,collectionRecords,pilot,advancedStartedAt,now,observedAt);
 const resilienceStartedAt=activateResilience(state,pilot,now);
 const resilienceActivated=resilienceStartedAt!==null&&resilienceStartedAt!==state.resilienceStartedAt;
 const resilienceLocked=lockResilience(fixtures,currentMarkets,collectionRecords,pilot,resilienceStartedAt,now,observedAt);
 const resilienceBasketball=basketballAudit(collectionRecords,now);
 const resilienceAuditChanged=resilienceStartedAt!==null&&(
   JSON.stringify(resilienceBasketball)!==JSON.stringify(state.resilienceBasketball??{})||
   JSON.stringify(resilienceReport({fixtures,pilot,coverageV4StartedAt,resilienceStartedAt,resilienceBasketball},now).deadline)!==
   JSON.stringify(resilienceReport(state,Number.isFinite(state.updatedAt)?state.updatedAt:now).deadline));
 const precisionStartedAt=activatePrecision(state,pilot,now);
 const precisionActivated=precisionStartedAt!==null&&precisionStartedAt!==state.precisionStartedAt;
 const precisionResult=lockPrecision(fixtures,currentMarkets,collectionRecords,pilot,precisionStartedAt,now,observedAt);
 const precisionDeadlineChanged=precisionStartedAt!==null&&JSON.stringify(deadlinePrecision(fixtures,precisionStartedAt,now,pilot.startedAt+56*DAY))!==JSON.stringify(deadlinePrecision(state.fixtures??[],precisionStartedAt,state.updatedAt??now,pilot.startedAt+56*DAY));
 const specificStartedAt=activateSpecific(state,observedAt);
 const specificActivated=specificStartedAt!==null&&specificStartedAt!==state.specificStartedAt;
 const specificLocked=lockSpecific(fixtures,currentMarkets,collectionRecords,specificStartedAt,now,observedAt);
 const specificDeadlineChanged=specificStartedAt!==null&&JSON.stringify(specificDeadline(fixtures,specificStartedAt,now))!==JSON.stringify(specificDeadline(state.fixtures,state.specificStartedAt,state.updatedAt??now));
 const first=state.sportFocus?.version===1?captureFirstQuote(fixtures,currentMarkets,state.unifiedStartedAt,now,observedAt):{activation:state.unifiedStartedAt,locked:0};
 const prospective=state.sportFocus?.version===1?lockProspective(fixtures,currentMarkets,collectionRecords,state.prospectiveV6StartedAt,now,observedAt):{activation:state.prospectiveV6StartedAt,locked:0,activated:0};
 const deadlineOf=(s,t)=>Object.fromEntries(Object.entries(prospectiveReport(s,t).bySport).map(([k,v])=>[k,v.deadline??null]));
 const prospectiveDeadlineChanged=JSON.stringify(deadlineOf({...state,fixtures,prospectiveV6StartedAt:prospective.activation},now))!==JSON.stringify(deadlineOf(state,state.updatedAt??now));
 const reserve=state.sportFocus?.version===1?lockReserve(fixtures,currentMarkets,collectionRecords,state.reserveV1StartedAt,now,observedAt):{activation:state.reserveV1StartedAt,locked:0,activated:0};
 const reserveCounts=(s,t)=>Object.fromEntries(Object.entries(reserveReport(s,t).bySport).map(([k,v])=>[k,[v.status,v.due??0,v.withLaterV6??0]]));
 const reserveDeadlineChanged=JSON.stringify(reserveCounts({...state,fixtures,reserveV1StartedAt:reserve.activation},now))!==JSON.stringify(reserveCounts(state,state.updatedAt??now));
 const competitionEvaluationChanged=state.sportFocus?.version===1?updateCompetitionEvaluation(fixtures,collectionRecords,now):0;
 const comp=state.sportFocus?.version===1?lockCompetition(fixtures,currentMarkets,collectionRecords,state.competitionV1StartedAt,now,observedAt):{activation:state.competitionV1StartedAt,locked:0,activated:false};
 const compDeadlineChanged=JSON.stringify(competitionReport({...state,fixtures,competitionV1StartedAt:comp.activation},now).deadline??null)!==JSON.stringify(competitionReport(state,state.updatedAt??now).deadline??null);
 const unifiedChanged=state.sportFocus?.version===1?unifiedEvaluation(fixtures,collectionRecords,now):0;
 const unifiedDeadlineChanged=JSON.stringify(unifiedReport({...state,fixtures,unifiedStartedAt:first.activation,prospectiveV6StartedAt:prospective.activation,reserveV1StartedAt:reserve.activation},now).bySport)!==JSON.stringify(unifiedReport(state,state.updatedAt??now).bySport);
 const poisson=state.sportFocus?.version===1?lockPoisson(fixtures,currentMarkets,collectionRecords,state.poisson120StartedAt,now,observedAt,prospective.activation):{activation:state.poisson120StartedAt,locked:0};
 const poissonChanged=state.sportFocus?.version===1?evaluatePoisson(fixtures,collectionRecords,now):0;
 const poissonDeadlineChanged=JSON.stringify(poissonReport({...state,fixtures,poisson120StartedAt:poisson.activation},now).deadline??null)!==JSON.stringify(poissonReport(state,state.updatedAt??now).deadline??null);
 const elo=state.sportFocus?.version===1?lockElo(fixtures,currentMarkets,collectionRecords,state.poissonEloStartedAt,now,observedAt):{activation:state.poissonEloStartedAt,locked:0};
 const eloChanged=state.sportFocus?.version===1?evaluateElo(fixtures,collectionRecords,now):0;
 const eloDeadlineChanged=JSON.stringify(eloReport({...state,fixtures,poissonEloStartedAt:elo.activation},now).deadline??null)!==JSON.stringify(eloReport(state,state.updatedAt??now).deadline??null);
 const modelReserve=state.sportFocus?.version===1?lockModelReserve(fixtures,currentMarkets,collectionRecords,state.modelLongLeadStartedAt,now,observedAt):{activation:state.modelLongLeadStartedAt,locked:0};
 const modelReserveChanged=state.sportFocus?.version===1?evaluateModelReserve(fixtures,collectionRecords,now):0;
 const modelReserveDeadlineChanged=JSON.stringify(modelReserveReport({...state,fixtures,modelLongLeadStartedAt:modelReserve.activation},now).deadline??null)!==JSON.stringify(modelReserveReport(state,state.updatedAt??now).deadline??null);
 const draw=state.sportFocus?.version===1?lockMarketDraw(fixtures,currentMarkets,collectionRecords,state.marketDrawStartedAt,now,observedAt):{activation:state.marketDrawStartedAt,locked:0};
 const drawChanged=state.sportFocus?.version===1?evaluateMarketDraw(fixtures,collectionRecords,now):0;
 const deadlines=(s,t)=>{const p=marketDrawReport(s,t);return [p.primary?.deadline??null,p.reserve?.deadline??null,p.status];};
 const drawDeadlineChanged=JSON.stringify(deadlines({...state,fixtures,marketDrawStartedAt:draw.activation},now))!==JSON.stringify(deadlines(state,state.updatedAt??now));
 const stats={marketDrawLocked:draw.locked,drawChanged,drawDeadlineChanged,modelReserveLocked:modelReserve.locked,modelReserveChanged,modelReserveDeadlineChanged,eloLocked:elo.locked,eloChanged,eloDeadlineChanged,poissonLocked:poisson.locked,poissonChanged,poissonDeadlineChanged,unifiedLocked:first.locked,unifiedChanged,unifiedDeadlineChanged,competitionEvaluationChanged,compDeadlineChanged,competitionLocked:comp.locked,competitionActivated:comp.activated,reserveDeadlineChanged,reserveLocked:reserve.locked,reserveActivated:reserve.activated,prospectiveLocked:prospective.locked,prospectiveActivated:prospective.activated,prospectiveDeadlineChanged,specificActivated,specificLocked,specificDeadlineChanged,total:fixtures.length,captured,settled,examined,shadowLocked,sportShadowLocked,coverageV4Activated,coverageV4Locked,earlyShadowLocked,advancedActivated,advancedLocked,resilienceActivated,resilienceLocked,resilienceAuditChanged,precisionActivated,precisionLocked:precisionResult.locked,precisionObserved:precisionResult.observed,precisionDeadlineChanged,with2Snapshots:fixtures.filter(f=>f.snapshots.length>=2).length,
   observed:fixtures.filter(f=>f.startMs>now&&f.lastEvidence?.top1).length,
   researchTop1:fixtures.filter(f=>f.startMs>now&&f.lastEvidence?.stage==="RESEARCH_TOP1").length,
   verified:fixtures.filter(f=>f.truth&&!f.truth.untrained).length,
   pilotMilestone:startedAt!==null&&(!priorPilot||priorPilot.lastReportedWeek!==milestone)};
 return {state:{...state,schema:SCHEMA,updatedAt:now,fixtures,pilot,coverageV4StartedAt,advancedStartedAt,resilienceStartedAt,resilienceBasketball,precisionStartedAt,specificStartedAt,prospectiveV6StartedAt:prospective.activation,reserveV1StartedAt:reserve.activation,competitionV1StartedAt:comp.activation,unifiedStartedAt:first.activation,poisson120StartedAt:poisson.activation,poissonEloStartedAt:elo.activation,modelLongLeadStartedAt:modelReserve.activation,marketDrawStartedAt:draw.activation},stats};
}
export function publicEvidence(state,now=Date.now()){
 const upcoming=withoutNba(state?.fixtures).filter(f=>f.startMs>now&&f.startMs<now+7*DAY)
   .sort((a,b)=>a.startMs-b.startMs);
 const rows=upcoming.slice(0,150).map(f=>({
     id:f.id,sport:f.sport,league:f.league,home:f.home,away:f.away,
     startMs:f.startMs,firstSeenAt:f.firstSeenAt,lastSeenAt:f.lastSeenAt,
     observations:f.snapshots.length,stage:f.lastEvidence?.stage??"COLLECTING",
     reason:f.lastEvidence?.reason??"첫 수집 대기",top1:f.lastEvidence?.top1??null,
     calibration:f.lastEvidence?.calibration??null
   }));
 return {schema:"wisetoto-public-evidence-v1",generatedAt:new Date(now).toISOString(),
   disclaimer:"4주 연구 그림자 TOP1과 기존 frozen PRE 및 공식 TOP1은 별개. 소표본 성과는 수익 보장이 아님.",
   ...(state.sportFocus?{sportFocus:state.sportFocus,historicalPilot:state.focusLegacy?.pilotReport??null}:{}),
   pilot:buildPilotReport(state,now),pilotTop1:selectPostPilotTop1(state,now),
   accuracyShadow:buildAccuracyShadowReport(state,now),
   sportShadow:buildSportShadowReport(state,now),
   coverageShadow:coverageReport(state,now),
   earlyShadow:earlyReport(state,now),
   advancedEarly:advancedReport(state,now),
   resilience:resilienceReport(state,now),
   precision:precisionReport(state,now),
   sportSpecific:specificReport(state,now),
   prospectiveAccuracy:prospectiveReport(state,now),
   reserveAccuracy:reserveReport(state,now),
   competitionAccuracy:competitionReport(state,now),
   unifiedAccuracy:unifiedReport(state,now),
   poisson120Accuracy:poissonReport(state,now),
    poissonEloAccuracy:eloReport(state,now),
    modelLongLeadAccuracy:modelReserveReport(state,now),
    marketDrawAccuracy:marketDrawReport(state,now),
   counts:{future:upcoming.length,observed:upcoming.filter(r=>r.lastEvidence?.top1).length,
     researchTop1:upcoming.filter(r=>r.lastEvidence?.stage==="RESEARCH_TOP1").length,
     insufficient:upcoming.filter(r=>r.lastEvidence?.stage!=="RESEARCH_TOP1").length},records:rows};
}
