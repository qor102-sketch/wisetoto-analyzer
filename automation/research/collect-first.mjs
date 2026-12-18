import {corroboratedStrictReport} from "./strict-proof-market-calibration.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
import {isRegulationCup} from "./espn-cup-regulation.mjs";
// Collection-first ledger: every Betman fixture in the 30min-to-kickoff window.
// Zero predictions. Results are added ONLY when a provider confirms final.
import {normalizeMoneyline} from "./moneyline.mjs";
import {sportName} from "../logic.mjs";
import {isNbaGame,withoutNba} from "../nba-policy.mjs";
import {focusRows,isFocusSport} from "../sport-focus.mjs";
import {scorePlausibility} from "../../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
import {publicOperationalEffect} from "./operational-effect.mjs";
import {diagnoseDataQuality} from "./data-quality-audit.mjs";
import {isJleagueCupExtraTimeUnsettleable} from "./jleague-cup-final.mjs";
const M=60000,D=86400000;
export const SCHEMA="wisetoto-collect-first-v1";
const key=v=>String(v??"").normalize("NFKC").toLowerCase().replace(/[^가-힣a-z0-9]/g,"");
export const fixtureKey=g=>{
 const sport=sportName(g.sport),t=Number(g.gameDateMs??Date.parse(g.gameDate));
 const teams=[String(g.home??"").trim(),String(g.away??"").trim()];
 return sport&&Number.isFinite(t)&&teams.every(v=>v&&!/^(미정|tbd|tba|unknown|to be determined|-)$/i.test(v)&&key(v))
   ?[sport,t,key(g.home),key(g.away)].join("|"):null;
};
const sourceId=g=>{
 for(const x of [g.fixtureId,g.sportsFixtureId,g.sportsApiFixtureId,g.selectedFixture?.id]){
  if(x!==null&&x!==undefined&&/^\d+$/.test(String(x))&&Number(x)>0)return Number(x);
 }
 return null;
};
export function collect(state,feed,now=Date.now(),observedAt=now){
 if(!feed?.ok||!Array.isArray(feed.games)||!Number.isFinite(observedAt)||observedAt>now||
   now-observedAt>5*M)throw Error("fresh Betman feed required");
 if(state?.sportFocus&&state.records.some(r=>!isFocusSport(r)))throw Error("FOCUS_MIGRATION_REQUIRED");
 const by=new Map(withoutNba(state?.records).map(r=>[r.key,{...r}]));
 const sinceLastScan=Number.isFinite(state?.lastFeedAt)?observedAt-state.lastFeedAt:null;
 const nonNba=withoutNba(feed.games);
 const eligibleGames=state?.sportFocus?focusRows(nonNba):nonNba;
 const summary={listed:eligibleGames.length,excludedNba:feed.games.length-nonNba.length,
   ...(state?.sportFocus?{excludedOutOfScope:nonNba.length-eligibleGames.length}:{}),
   window:0,new:0,revisited:0,
   discovered:0,resultOnlyDiscovered:0,pregameCaptured:0,
   missedWindow:0,missingIdentity:0,noOdds:0,watchlistMissing:0,earlyMarketLocked:0,
   sinceLastScanMs:sinceLastScan,delayedScan:sinceLastScan!==null&&sinceLastScan>20*M};
 const listedKeys=new Set();
 for(const game of eligibleGames){
   const k=fixtureKey(game),t=Number(game.gameDateMs??Date.parse(game.gameDate));
   if(!k){summary.missingIdentity++;continue;}
   // Schedule metadata is stored as soon as the provider lists a fixture.
   // This is NOT a frozen pregame capture and MUST NOT train the predictor.
   // Also retain recently listed matches found after kickoff, tagged result-only.
   if(t>now+7*D||t<now-14*D)continue;
   listedKeys.add(k);
   const isPregame=now<t&&t-now<=30*M&&observedAt<t&&t-observedAt<=30*M;
   if(isPregame)summary.window++;
   let row=by.get(k);
   if(!row){
     row={key:k,sport:sportName(game.sport),league:String(game.league??""),
       home:String(game.home),away:String(game.away),startMs:t,
       firstSeenAt:observedAt,lastSeenAt:observedAt,seenCount:1,
       pregameCapturedAt:null,fixtureId:sourceId(game),odds:[],latestOdds:[],
       firstOddsAt:null,latestOddsAt:null,verdict:"PENDING",final:null,
       resultSource:null,verifiedAt:null,lastResultCheckAt:null,checkReason:"WAITING_FOR_END"};
     by.set(k,row);summary.discovered++;
     if(t<=now)summary.resultOnlyDiscovered++;
   }else{
     if(observedAt>Number(row.lastSeenAt??0)){
       row.lastSeenAt=observedAt;row.seenCount++;
     }
     if(row.fixtureId===null)row.fixtureId=sourceId(game);
     summary.revisited++;
   }
   // Betman may remove offers at the prior evening's sales close. Preserve
   // the first genuinely observed soccer W/D/L quote while it is live, even
   // if kickoff is hours away. Separate evidence lane: never fill strict
   // PRE, original picks, training fields, or a past kickoff.
   if(row.sport==="축구"&&row.verdict==="PENDING"&&!row.earlyMarketQuote&&
      observedAt<=now&&now<t&&observedAt<t){
     const market=normalizeMoneyline(game);
     if(market){
       const ranked=[...market.choices].sort((a,b)=>b.p-a.p);
       row.earlyMarketQuote={version:"pregame-first-market-v1",source:"FRESH_BETMAN",
         asOf:observedAt,lockedAt:now,leadMinutes:(t-now)/M,
         market,side:ranked[0].p>ranked[1].p?ranked[0].side:null,
         researchOnly:true,officialChanged:false};
       summary.earlyMarketLocked++;
     }
   }
   if(!isPregame){
     if(t<=now&&row.pregameCapturedAt===null)summary.missedWindow++;
     continue;
   }
   const odds=Array.isArray(game.markets)?game.markets.flatMap(m=>
     (Array.isArray(m?.selections)?m.selections:[]).map(v=>({
       market:String(m?.betName??m?.type??""),side:String(v?.side??v?.label??""),
       odds:Number(v?.odds)})).filter(v=>Number.isFinite(v.odds)&&v.odds>1)):[];
   if(!odds.length)summary.noOdds++;
   if(row.pregameCapturedAt===null){
     row.pregameCapturedAt=observedAt;
     row.odds=odds;row.firstOddsAt=odds.length?observedAt:null;
     row.latestOdds=odds;row.latestOddsAt=odds.length?observedAt:null;
     summary.new++;summary.pregameCaptured++;
   }else if(odds.length&&observedAt>Number(row.latestOddsAt??0)){
     if(!row.odds.length){row.odds=odds;row.firstOddsAt=observedAt;}
     row.latestOdds=odds;row.latestOddsAt=observedAt;
   }
 }
 // Important: older pending results are retained long enough for retries.
 // Previously discovered fixtures can disappear from Betman just when the
 // 30-minute real-odds capture is due. Preserve a visible incident instead of
 // manufacturing odds or silently assuming the match was still offered.
 for(const r of by.values()){
   if(r.startMs>now&&r.startMs-now<=30*M&&!listedKeys.has(r.key)&&
       r.pregameCapturedAt===null){
     summary.watchlistMissing++;
     r.captureIssue="BETMAN_WATCHLIST_DISAPPEARED_IN_CAPTURE_WINDOW";
     if(!r.firstMissingAt)r.firstMissingAt=observedAt;
   }
   if(r.startMs<=now&&r.pregameCapturedAt===null&&!r.missedWindowAt&&
       r.startMs>=now-14*D){
     r.missedWindowAt=now;
     r.captureIssue=r.captureIssue??"NO_VERIFIED_FEED_DURING_CAPTURE_WINDOW";
   }
 }
 // Do not truncate here. Archive export must persist expired rows FIRST.
 // The workflow archives, verifies and then removes old rows from the active ledger.
 const records=[...by.values()]
   .sort((a,b)=>b.startMs-a.startMs||a.key.localeCompare(b.key));
 return {state:{...state,schema:SCHEMA,updatedAt:now,lastFeedAt:observedAt,
   lastFeedOk:true,lastFeedError:null,lastCaptureSummary:summary,records},summary};
}
export function settlement(state,tracker=[],now=Date.now()){
 const rows=(state.records||[]).map(r=>({...r}));
 const index=new Map((tracker||[]).filter(r=>r?.verificationStatus==="VERIFIED"&&
   r?.result&&Number(r.verifiedAt)<=now&&Number(r.verifiedAt)>Number(r.startMs))
   .map(r=>[fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs}),r]));
 let settled=0;
 const blocked=state.sportFocus?identityAudit(rows,now).blocked:new Set();
 for(const r of rows){
   if(r.verdict!=="PENDING"||blocked.has(r.key))continue;
   // Source-observed AET result is not independent 90-minute regulation proof.
   // A generic tracker VERIFIED with a 1-2 AET score cannot rescue this row.
   if(isJleagueCupExtraTimeUnsettleable(r)||isRegulationCup(r))continue;
   const found=index.get(r.key);
   if(!found)continue;
   if(!scorePlausibility(r.sport,found.result.homeScore,found.result.awayScore).ok)continue;
   r.verdict="VERIFIED";r.final={homeScore:Number(found.result.homeScore),awayScore:Number(found.result.awayScore)};
   r.verifiedAt=Number(found.verifiedAt);r.resultSource="VERIFIED_TRACKER";r.checkReason=null;settled++;
 }
 return {state:{...state,updatedAt:now,records:rows},settled};
}
export function mergeProviderFinal(state,fixtureKeyValue,payload,now=Date.now()){
 const rows=(state.records||[]).map(r=>({...r}));const r=rows.find(x=>x.key===fixtureKeyValue);
 if(!r||r.verdict!=="PENDING")return state;
 r.lastResultCheckAt=now;
 r.resultChecks=(Number(r.resultChecks)||0)+1;
 // Keep failed source evidence even if another provider later confirms FINAL.
 const issues=Array.isArray(payload?.providerErrors)?payload.providerErrors
   .map(x=>String(x).slice(0,180)).slice(0,6):[];
 if(issues.length)r.resultErrors=[...(Array.isArray(r.resultErrors)?r.resultErrors:[]),
   {at:now,reasons:issues}].slice(-12);
 if(payload?.ok!==true||payload.finalConfirmed!==true||!payload.result){
   r.checkReason=String(payload?.waitReason??payload?.error??"UNCONFIRMED_FINAL").slice(0,180);
 }else if(!scorePlausibility(r.sport,payload.result.homeScore,payload.result.awayScore).ok){
   r.checkReason="INVALID_SPORT_SCORE";
 }else{
   // A provider's exact result may still refer to an event already connected
   // to a DIFFERENT ledger row. Keep old results immutable and refuse the new
   // duplicate settlement rather than introducing another learning sample.
   const candidate={...r,verdict:"VERIFIED",resultSource:payload.source,verifiedAt:now,finalEvidence:payload.sourceEvidence??"SOURCE_CONFIRMED_FINAL",finalProviderGameId:String(payload.gameId??payload.fixtureId??"").trim()||null};
   if(state.sportFocus&&isFocusSport(r)&&identityAudit(rows.map(x=>x.key===r.key?candidate:x),now).blocked.has(r.key)){
    r.checkReason="INDEPENDENT_SOURCE_ID_COLLISION";
    return {...state,updatedAt:now,records:rows};
   }
   r.verdict="VERIFIED";r.final={homeScore:Number(payload.result.homeScore),awayScore:Number(payload.result.awayScore)};
   r.resultSource=["SPORTSAPI","NAVER","ESPN","JLEAGUE","KLEAGUE","KBO","KBL","KOVO","EASL","WKBL","API_FOOTBALL","NPB_APBC"].includes(payload.source)
     ?payload.source:"VERIFIED_FINAL_PROVIDER";r.verifiedAt=now;r.checkReason=null;
   // Immutable source identity/proof for postpilot audit. Betman numeric
   // fixtureId is a separate namespace; never replace it with a Naver ID.
   r.finalProviderGameId=String(payload.gameId??payload.fixtureId??"").trim()||null;
   r.finalEvidence=String(payload.sourceEvidence??"SOURCE_CONFIRMED_FINAL").slice(0,80);
 }
 return {...state,updatedAt:now,records:rows};
}
// Circuit-open or provider-unavailable rows were NOT queried. Preserve the
// last real result check timestamp and its evidence; record deferrals apart.
// Non-settlement audit metadata. Keep the Betman fixture kickoff immutable,
// never replace it with ESPN metadata, and never turn PENDING into VERIFIED.
export function recordEspnKickoffEvidence(state,fixtureKeyValue,evidence,now=Date.now()){
 if(!evidence||!Number.isFinite(evidence.sourceKickoffAt)||
   !Number.isInteger(evidence.deltaMinutes)||Math.abs(evidence.deltaMinutes)>2160||
   !/^\d+$/.test(String(evidence.eventId??"")))return state;
 return {...state,records:(state.records??[]).map(r=>
   r.key===fixtureKeyValue&&r.verdict==="PENDING"?
   {...r,espnKickoffEvidence:{eventId:String(evidence.eventId),
    sourceKickoffAt:evidence.sourceKickoffAt,
    deltaMinutes:evidence.deltaMinutes,checkedAt:now,
    status:"DIAGNOSTIC_ONLY"}}:r)};
}
export function deferFinalWithoutProvider(state,fixtureKeyValue,reason,now=Date.now()){
 const records=(state.records??[]).map(r=>{
  if(r.key!==fixtureKeyValue||r.verdict!=="PENDING")return r;
  return {...r,lastResultDeferredAt:now,
   resultDeferredCount:(Number(r.resultDeferredCount)||0)+1,
   resultDeferredReason:String(reason??"PROVIDER_UNAVAILABLE").slice(0,120)};
 });
 return {...state,records};
}
export function verifiedNaverFinal(payload){
 // Naver route returns only schedule-exact matched event rows; recent-only
 // football responses are explicitly incomplete. Reject any ambiguous ones.
 if(payload?.ok!==true||payload.completed!==true||payload.cancelled===true||
    payload.partial===true||payload.recentOnly===true||!payload.gameId||
    !payload.finalScore)return {ok:false,waitReason:"NAVER_FINAL_OR_ID_UNCONFIRMED"};
 const home=payload.finalScore.home,away=payload.finalScore.away;
 if(home===null||away===null||!Number.isFinite(Number(home))||!Number.isFinite(Number(away)))
   return {ok:false,waitReason:"NAVER_SCORE_MISSING"};
 return {ok:true,finalConfirmed:true,result:{homeScore:Number(home),awayScore:Number(away)}};
}
// Clock time is a candidate filter, NEVER proof that a game actually ended.
// NBA, baseball and volleyball need longer than the soccer minimum; provider
// FINAL + exact identity + valid score remain mandatory for VERIFIED.
export function earliestFinalAuditMs(r){
 return ({"축구":150,"농구":165,"야구":240,"배구":150}[r.sport]??180)*M;
}
export function finalAuditBacklog(state,now=Date.now()){
 const result={future:0,awaitingLikelyFinish:0,dueNow:0,coolingDown:0,
  overdueSixHours:0,overdue24Hours:0,outsideRetryHorizon:0};
 for(const r of state?.records??[]){
  if(r.verdict!=="PENDING")continue;
  if(!Number.isFinite(r.startMs)||r.startMs>now){result.future++;continue;}
  const age=now-r.startMs;
  if(age>42*D){result.outsideRetryHorizon++;continue;}
  if(age<earliestFinalAuditMs(r)){result.awaitingLikelyFinish++;continue;}
  if(age>=6*60*M)result.overdueSixHours++;
  if(age>=24*60*M)result.overdue24Hours++;
  if(!r.lastResultCheckAt||now-r.lastResultCheckAt>=60*M)result.dueNow++;
  else result.coolingDown++;
 }
 return result;
}
export function dueResults(state,now=Date.now(),limit=6){
 return (state.records||[]).filter(r=>r.verdict==="PENDING"&&
   Number.isFinite(r.startMs)&&r.startMs<=now-earliestFinalAuditMs(r)&&
   r.startMs>=now-42*D&&
   (!r.lastResultCheckAt||now-r.lastResultCheckAt>=60*M))
   .sort((a,b)=>Number(a.lastResultCheckAt??0)-Number(b.lastResultCheckAt??0)||
     a.startMs-b.startMs).slice(0,limit);
}
export function finalVerificationStatus(r,now){
 if(r.verdict==="VERIFIED")return "VERIFIED";
 if(!Number.isFinite(r.startMs))return "KICKOFF_UNCONFIRMED";
 if(now<r.startMs+earliestFinalAuditMs(r))return "WAITING_FOR_END";
 if(now-r.startMs>42*D)return "OUTSIDE_RETRY_HORIZON";
 if(/REGULATION_SCORE_UNCONFIRMED|EXTRA_TIME_OR_PENALTIES/.test(r.checkReason??""))return "REGULATION_PROOF_PENDING";
 if(/IDENTITY|EVENT_ID|KICKOFF_MISMATCH/.test(r.checkReason??""))return "IDENTITY_REVIEW_REQUIRED";
 if(!r.lastResultCheckAt)return "FINAL_AUDIT_NOT_ATTEMPTED";
 return now-r.lastResultCheckAt<60*M?"FINAL_RETRY_COOLDOWN":"FINAL_RETRY_DUE";
}
export function projection(state,now=Date.now()){
 const records=withoutNba(state.records).map(({odds,latestOdds,...r})=>({...r,oddsCount:odds.length,finalVerificationStatus:finalVerificationStatus(r,now)}))
   .sort((a,b)=>b.startMs-a.startMs).slice(0,150);
 const all=withoutNba(state.records);
 return {schema:"wisetoto-collect-first-public-v1",generatedAt:new Date(now).toISOString(),
   ...(state.sportFocus?{sportFocus:state.sportFocus}:{}),
   resultAudit:finalAuditBacklog(state,now),
   qualityAudit:diagnoseDataQuality(state,now),
   sourceIdentity:identityAudit(all,now).summary,
   strictIndependentCorroborated:corroboratedStrictReport({...state,records:all},now),
   earlyMarketQuoteAudit:{
     policy:"PREKICKOFF_FIRST_QUOTE_ONLY_NOT_OFFICIAL_PRE",
     activeLocked:all.filter(x=>x.earlyMarketQuote?.version==="pregame-first-market-v1").length,
     activeVerified:all.filter(x=>x.earlyMarketQuote?.version==="pregame-first-market-v1"&&x.verdict==="VERIFIED").length,
     activeStrictMissingWithQuote:all.filter(x=>x.earlyMarketQuote?.version==="pregame-first-market-v1"&&
       x.startMs<=now&&!Number.isFinite(x.pregameCapturedAt)).length
   },
   operationalEffect:publicOperationalEffect(state),
   source:{lastFeedAt:state?.lastFeedAt??null,ok:state?.lastFeedOk===true,error:state?.lastFeedError??null,
     lastCaptureSummary:state?.lastCaptureSummary??null},
   counts:{collected:all.length+(state.archiveCounts?.collected??0),
     active:all.length,archived:state.archiveCounts?.collected??0,
     verified:all.filter(x=>x.verdict==="VERIFIED").length+(state.archiveCounts?.verified??0),
     pending:all.filter(x=>x.verdict==="PENDING").length+(state.archiveCounts?.pending??0),
     pregameCaptured:all.filter(x=>Number.isFinite(x.pregameCapturedAt)).length+(state.archiveCounts?.pregameCaptured??0),
     verifiedWithPregame:all.filter(x=>x.verdict==="VERIFIED"&&
       Number.isFinite(x.pregameCapturedAt)&&x.pregameCapturedAt<x.startMs).length+(state.archiveCounts?.verifiedWithPregame??0),
     resultOnly:all.filter(x=>x.startMs<=now&&!Number.isFinite(x.pregameCapturedAt)).length+(state.archiveCounts?.resultOnly??0),
     missingFixtureId:all.filter(x=>x.fixtureId===null).length+(state.archiveCounts?.missingFixtureId??0),
     lineupConfirmed:all.filter(x=>x.lineup?.status==="CONFIRMED"&&
       Number.isFinite(x.lineup.capturedAt)&&x.lineup.capturedAt<x.startMs).length+(state.archiveCounts?.lineupConfirmed??0),
     lineupPartial:all.filter(x=>x.lineup?.status==="PARTIAL"&&
       Number.isFinite(x.lineup.capturedAt)&&x.lineup.capturedAt<x.startMs).length+(state.archiveCounts?.lineupPartial??0),
     lineupUnsupported:all.filter(x=>x.lineup?.status==="UNSUPPORTED").length+(state.archiveCounts?.lineupUnsupported??0),
     verifiedWithLineup:all.filter(x=>x.verdict==="VERIFIED"&&x.lineup?.status==="CONFIRMED"&&
       Number.isFinite(x.lineup.capturedAt)&&x.lineup.capturedAt<x.startMs).length+(state.archiveCounts?.verifiedWithLineup??0)},
   records};
}

