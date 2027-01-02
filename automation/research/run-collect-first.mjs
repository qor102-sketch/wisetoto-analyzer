// Light, browser-independent capture + results reconciliation. Never creates PRE picks.
import fs from "node:fs/promises";
import {loadFeed} from "../feed.mjs";
import {focusFeed,focusRows,focusLedger,isFocusSport} from "../sport-focus.mjs";
import {getRecords,STATE_FILE} from "../logic.mjs";
import {SCHEMA,collect,settlement,mergeProviderFinal,deferFinalWithoutProvider,recordEspnKickoffEvidence,projection,finalAuditBacklog} from "./collect-first.mjs";
import {lookupVolleyballFinal} from "./volleyball-result.mjs";
import {lookupNaverScheduleFinal} from "./naver-fast-final.mjs";
import {naverOutageGroup} from "./naver-outage-group.mjs";
import {espnLeague,lookupEspnFinal} from "./espn-fast-final.mjs";
import {isRegulationCup,lookupCupFinal} from "./espn-cup-regulation.mjs";
import {isJleagueJ2,lookupJleagueJ2Final} from "./jleague-j2-final.mjs";
import {hasAuditedJleagueCupFixture,isJleagueCupExtraTimeUnsettleable,lookupOfficialJleagueCupFinal} from "./jleague-cup-final.mjs";
import {isAuditedEmperorQuarter,recoverEmperorQuarter} from "./official-cup-recovery.mjs";
import {hasAuditedWkblFixture,lookupWkblDualFinal} from "./wkbl-dual-final.mjs";
import {officialKLeagueId,lookupOfficialKLeagueFinal} from "./kleague-official-final.mjs";
import {isKboFixture,lookupOfficialKboFinal} from "./kbo-official-final.mjs";
import {isOfficialKblFixture,lookupOfficialKblFinal} from "./kbl-official-final.mjs";
import {isOfficialKovoFixture,lookupOfficialKovoFinal} from "./kovo-official-final.mjs";
import {hasAuditedOfficialEaslFixture,lookupOfficialEaslFinal} from "./easl-official-final.mjs";
import {collectLineupSnapshots} from "./pregame-lineup.mjs";
import {createApiFootballSession,apiFootballCompetition} from "./api-football-free.mjs";
import {selectFinalAuditRows} from "./final-scan-plan.mjs";
import {effectTotals,recordOperationalEffect} from "./operational-effect.mjs";
import {purgeNbaCollectionState} from "../nba-policy.mjs";
import {auditDirect,applyIdentityAndFinalPlan} from "./fixture-integrity.mjs";
import {isApbcFixture,reviewApbc} from "./apbc-official-final.mjs";
const dir="automation-state",file=dir+"/collect-first-state.json";
const checkpoint=dir+"/collection-checkpoint-ready";
await fs.mkdir(dir,{recursive:true});
await fs.rm(checkpoint,{force:true});
let state;
try{state=JSON.parse(await fs.readFile(file,"utf8"))}
catch(e){if(e?.code==="ENOENT")state={schema:SCHEMA,records:[]};else throw e;}
if(state.schema!==SCHEMA)throw Error("ledger schema incompatible: refuse data loss");
const nbaPolicy=purgeNbaCollectionState(state,Date.now());
state=nbaPolicy.state;
if(process.env.WISETOTO_SPORT_FOCUS==="1"||state.sportFocus)state=focusLedger(state,"records",Date.now()).state;
const focused=!!state.sportFocus;
if(nbaPolicy.removed)console.log("NBA_COLLECTION_PURGE "+JSON.stringify({
 removed:nbaPolicy.removed,remaining:state.records.length,
 protectedOriginalPregame:true,policy:"NO_FUTURE_NBA_COLLECTION"
}));

const priorLedgerAt=state.updatedAt??null;
const beforeTotals=effectTotals(state);
const scanStartedAt=Date.now();
const now=scanStartedAt;
let fresh=false;
try{
 const originalFeed=await loadFeed(now);
 const feed=focused?focusFeed(originalFeed):originalFeed;
 if(!feed)throw Error("Betman scan unavailable/stale");
 const wrapper=JSON.parse(await fs.readFile(dir+"/betman-feed.json","utf8"));
 const data=collect(state,feed,now,wrapper.fetchedAt);state=data.state;fresh=true;
 console.log("COLLECT_FIRST "+JSON.stringify(data.summary));
}catch(e){
 // Preserve the prior ledger; expose outage without claiming fresh coverage.
 state={...state,lastFeedOk:false,lastFeedError:String(e).slice(0,160)};
 console.error("COLLECT_FIRST_SOURCE_WAIT "+String(e));
}
// Persist the genuine PRE/quote state BEFORE slow provider calls. The marker
// is created only after both complete files exist, and never restored as authority.
async function saveCollection(){
 const stamp=Date.now(),pub=JSON.stringify(projection(state,stamp))+"\n";
 await fs.writeFile(file+".tmp",JSON.stringify(state)+"\n");
 await fs.writeFile(dir+"/collect-first-public.json.tmp",pub);
 await fs.rm(checkpoint,{force:true});
 await fs.rename(file+".tmp",file);
 await fs.rename(dir+"/collect-first-public.json.tmp",dir+"/collect-first-public.json");
 await fs.writeFile(checkpoint,String(stamp)+"\n");
}
await saveCollection();
let tracker={localStorage:{}};
try{tracker=JSON.parse(await fs.readFile(STATE_FILE,"utf8"))}catch{}
let verified=settlement(state,focused?focusRows(getRecords(tracker)):getRecords(tracker),now);state=verified.state;
console.log("COLLECT_FIRST_TRACKER_VERIFIED "+verified.settled);
const base=(process.env.WISETOTO_URL||"https://wisetoto-analyzer.vercel.app").replace(/\/+$/,"");
// PRE is time-critical: attempt genuine pre-kickoff XI BEFORE slow, overdue
// postmatch providers. A Naver 502/timeout must not waste the XI window.
// Naver is NOT consulted by automated PRE/final collection. Restoring the
// old provider requires an explicit opt-in; no cross-provider data is invented.
const naverEnabled=process.env.NAVER_PROVIDER_MODE==="enabled";
const apiFootball=createApiFootballSession({
 apiKey:process.env.API_FOOTBALL_KEY??"",rawQuota:state.apiFootballQuota
});
if(focused&&state.records.some(r=>!isFocusSport(r)))throw Error("FOCUS_MIGRATION_REQUIRED");
const lineupScan=await collectLineupSnapshots(state,{
 base,limit:12,naverEnabled,apiFootballSession:apiFootball});
state=lineupScan.state;
console.log("PREGAME_LINEUP_AUDIT "+JSON.stringify(lineupScan.summary));
 // Only after time-critical pregame lineup acquisition. Four free public
 // day requests maximum, split between missing future IDs and overdue results.
 // Naver stays disabled; direct failures never become scores.
 if(focused){
  const observed=Date.now();
  // Share the existing four-request direct-source budget: one schedule and
  // one NPB detail only when a historical APBC fixture is due for audit.
  const apbcDue=state.records.filter(r=>r.verdict==="PENDING"&&isApbcFixture(r)&&observed-r.startMs>=240*60000&&(!Number.isFinite(r.lastApbcAuditAt)||observed-r.lastApbcAuditAt>=6*3600000));
  const direct=await auditDirect(state,observed,{maxGroups:apbcDue.length?2:4,live:true});
  const recovered=applyIdentityAndFinalPlan(state,direct.proposals.map(p=>isRegulationCup(state.records.find(r=>r.key===p.key))?{...p,final:null}:p),Date.now(),mergeProviderFinal);
  const attempted=new Set(direct.attempted);
  state={...recovered.state,records:recovered.state.records.map(r=>attempted.has(r.key)?{...r,lastIndependentAuditAt:observed,independentAuditPhase:((Number.isInteger(r.independentAuditPhase)?r.independentAuditPhase:0)+1)%3}:r)};
  console.log("INDEPENDENT_IDENTITY_AUDIT "+JSON.stringify({attempted:attempted.size,newVerified:recovered.settled,alreadyVerified:recovered.alreadyVerified,blocked:recovered.blocked,before:recovered.before,after:recovered.after,errors:direct.errors,reasons:direct.reasons}));
  if(apbcDue.length){
   const chosen=apbcDue[0],review=await reviewApbc({...state,records:state.records.filter(r=>!isApbcFixture(r)||r.key===chosen.key||r.verdict!=="PENDING"||r.startMs===chosen.startMs&&r.home===chosen.home&&r.away===chosen.away)},observed,{max:1});
   let settled=0;
   for(const p of review.proposals){
    state=mergeProviderFinal(state,p.key,p.final,Date.now());
    if(state.records.find(r=>r.key===p.key)?.verdict==="VERIFIED"){
     settled++;state={...state,records:state.records.map(r=>r.key===p.key?{...r,apbcFinalProof:p.final.proof}:r)};
    }
   }
   state={...state,records:state.records.map(r=>r.key===chosen.key?{...r,lastApbcAuditAt:observed}:r)};
   console.log("APBC_OFFICIAL_AUDIT "+JSON.stringify({requests:review.requests,settled,errors:review.errors}));
  }
 }
let sportsApiLimited=false,naverFailedRows=0,naverOutageSkipped=0,finalDeferred=0;
const naverFailureGroups=new Map();
const supportedNaver=new Set(["축구","농구","야구"]); // KBL and non-NBA basketball remain
// One request per (sport, KST date, Naver category) per scan, not per match.
const scheduleCache=new Map();
const espnCache=new Map();
const jleagueCache=new Map();
const officialJleagueCupCache=new Map();
const wkblDualCache=new Map();
const kleagueCache=new Map();
const officialKboCache=new Map();
const officialKblCache=new Map();
const officialKovoCache=new Map();
const officialEaslCache=new Map();
let finalChecked=0,finalConfirmed=0,finalWaitReasons={},confirmedBySource={};
const espnFailureReasons={};
async function requestFinal(url){
 const response=await fetch(url,{signal:AbortSignal.timeout(16000),cache:"no-store"});
 let payload;
 try{payload=await response.json()}catch{payload={ok:false,error:"MALFORMED_PROVIDER_RESPONSE"}}
 return {status:response.status,payload};
}
const finalQueue=selectFinalAuditRows(focused?{...state,records:focusRows(state.records)}:state,Date.now(),24,{naverEnabled});
console.log("FINAL_BACKLOG_BEFORE "+JSON.stringify({...finalAuditBacklog(state,Date.now()),selected:finalQueue.length,
 selectedBySport:Object.fromEntries(["축구","농구","야구","배구"].map(s=>[s,finalQueue.filter(r=>r.sport===s).length]))}));
for(const r of finalQueue){
  if(isAuditedEmperorQuarter(r)){
   const out=await recoverEmperorQuarter(state,r,Date.now());
   state=out.state;finalChecked++;
   if(out.ok){finalConfirmed++;confirmedBySource.JLEAGUE=(confirmedBySource.JLEAGUE??0)+1;}
   else finalWaitReasons[out.reason]=(finalWaitReasons[out.reason]??0)+1;
   continue; // A failed independent crosscheck cannot enter a generic provider fallback.
  }
 if(isRegulationCup(r)){
  const result=await lookupCupFinal(r,state.records,Date.now());
  if(result.attempted){
   finalChecked++;
   state=mergeProviderFinal(state,r.key,result,Date.now());
   if(state.records.find(x=>x.key===r.key)?.verdict==="VERIFIED"){finalConfirmed++;confirmedBySource.ESPN=(confirmedBySource.ESPN??0)+1;}
   else {const reason=state.records.find(x=>x.key===r.key)?.checkReason??result.waitReason??"ESPN_CUP_UNCONFIRMED";finalWaitReasons[reason]=(finalWaitReasons[reason]??0)+1;espnFailureReasons[reason]=(espnFailureReasons[reason]??0)+1;}
  }else{
   finalDeferred++;finalWaitReasons[result.waitReason]=(finalWaitReasons[result.waitReason]??0)+1;
   state=deferFinalWithoutProvider(state,r.key,result.waitReason,Date.now());
  }
  continue; // Never use a generic AET/penalty final from another provider.
 }
 let confirmed=null,reasons=[],providerAttempted=false;
 if(isJleagueCupExtraTimeUnsettleable(r)){
  // AET 1-2 is not Betman's regulation 90-minute 1X2 result.
  // No provider (including a generic Naver "final") may overwrite it.
  finalDeferred++;
  finalWaitReasons.JLEAGUE_CUP_AET_REGULATION_UNCONFIRMED=
   (finalWaitReasons.JLEAGUE_CUP_AET_REGULATION_UNCONFIRMED??0)+1;
  state=deferFinalWithoutProvider(state,r.key,
   "JLEAGUE_CUP_AET_REGULATION_UNCONFIRMED",Date.now());
  continue;
 }

 if(sportsApiLimited&&r.fixtureId!==null)reasons.push("SPORTSAPI_RATE_LIMIT");
 // A provider ID from the Betman row may give an exact match. When that
 // endpoint fails, a separately matched Naver result can still rescue it.
 if(r.fixtureId!==null&&!sportsApiLimited){
   providerAttempted=true;
   try{
     const p=await requestFinal(base+"/api/fixture/result?id="+r.fixtureId+
       "&sport="+encodeURIComponent(r.sport));
     if(p.status===429)sportsApiLimited=true;
     if(p.payload?.ok===true&&p.payload.finalConfirmed===true&&p.payload.result)
       confirmed={...p.payload,source:"SPORTSAPI"};
     else reasons.push("SPORTSAPI_HTTP_"+p.status+":"+String(p.payload?.waitReason??p.payload?.error??"UNCONFIRMED").slice(0,65));
   }catch(e){reasons.push("SPORTSAPI_NETWORK:"+String(e).slice(0,65))}
 }
 if(!confirmed&&espnLeague(r)){
   providerAttempted=true;
   // ESPN is independent of Naver and live-tested from Vercel. Only its
   // exact league + two teams + kickoff + unique FINAL can settle a row.
   const candidate=await lookupEspnFinal(r,{base,cache:espnCache,now:Date.now()});
   if(candidate.ok)confirmed=candidate;
   else {
     if(candidate.kickoffAudit)
      state=recordEspnKickoffEvidence(state,r.key,candidate.kickoffAudit,Date.now());
     reasons.push("ESPN_FAST:"+String(candidate.waitReason).slice(0,150));
     // Per-source response categories (not distinct fixtures): adjacent
     // scoreboard days can each explain why the exact match is unavailable.
     for(const issue of candidate.providerErrors??[candidate.waitReason]){
      const code=String(issue??"UNKNOWN").split(":")[0].trim().slice(0,70);
      espnFailureReasons[code]=(espnFailureReasons[code]??0)+1;
     }
     if(Array.isArray(candidate.providerErrors))reasons.push(...candidate.providerErrors);
   }
 }
 if(!confirmed&&hasAuditedJleagueCupFixture(r)){
   // Official Japanese Levain Cup match-detail page, never Naver;
   // narrow original-ledger fixture identity and NUMERIC source match ID.
   // No AET/PK score may masquerade as 90-minute betting result.
   providerAttempted=true;
   const official=await lookupOfficialJleagueCupFinal(r,{
    cache:officialJleagueCupCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("JLEAGUE_CUP:"+String(official.waitReason).slice(0,140));
 }
 if(!confirmed&&isJleagueJ2(r)){
   // Official J.LEAGUE match list only; one bounded network read per JST
   // day, shared across candidates. A score or elapsed time is never FINAL.
   providerAttempted=true;
   const official=await lookupJleagueJ2Final(r,{cache:jleagueCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("JLEAGUE_J2:"+String(official.waitReason).slice(0,150));
 }
 if(!confirmed&&officialKLeagueId(r)){
   // Read-only official K LEAGUE JSON, cached by league/month.
   // Never grade with kickoff time or an unfinished score alone.
   providerAttempted=true;
   const official=await lookupOfficialKLeagueFinal(r,{cache:kleagueCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("KLEAGUE_OFFICIAL:"+String(official.waitReason).slice(0,145));
 }
 if(!confirmed&&isKboFixture(r)){
   // Real KBO POST game list (official 2026 postseason). Only source
   // GAME_RESULT_CK=1 + CANCEL_SC_ID=0 + exact sides/date/clock/ID + scores.
   providerAttempted=true;
   const official=await lookupOfficialKboFinal(r,{cache:officialKboCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("KBO_OFFICIAL:"+String(official.waitReason).slice(0,145));
 }
 if(!confirmed&&isOfficialKblFixture(r)){
   // Official KBL scoreboard is independent of Naver. Strict unique KBL
   // first-division fixture, official game key, seasonGrade, both clubs,
   // kickoff, completed flag and basketball score are all mandatory.
   providerAttempted=true;
   const official=await lookupOfficialKblFinal(r,{cache:officialKblCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("KBL_OFFICIAL:"+String(official.waitReason).slice(0,145));
 }
 if(!confirmed&&hasAuditedOfficialEaslFixture(r)){
   // EASL official fixture-card identity PLUS decisive postmatch recap.
   // No schedule-only, partial scores, inferred clock, or previews accepted.
   providerAttempted=true;
   const official=await lookupOfficialEaslFinal(r,{cache:officialEaslCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("EASL_OFFICIAL:"+String(official.waitReason).slice(0,145));
 }
 if(!confirmed&&hasAuditedWkblFixture(r)){
   // Official WKBL's DataLab page has no explicit ended-status field,
   // so ONLY accept it jointly with a trusted postmatch Yonhap final
   // report, exact teams, date, venue, 4-quarter totals and source IDs.
   providerAttempted=true;
   const official=await lookupWkblDualFinal(r,{cache:wkblDualCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("WKBL_DUAL_SOURCE:"+String(official.waitReason).slice(0,145));
 }
 // Only exact source-confirmed FT is accepted, never a scoreboard preview.
 // The key is optional and quota state persists in the same restored ledger.
 if(!confirmed&&apiFootball.enabled&&apiFootballCompetition(r)){
   const independent=await apiFootball.lookupFinal(r);
   if(independent.ok){confirmed=independent;providerAttempted=true;}
   else if(!/API_FOOTBALL_(?:RETRY_COOLDOWN|LOCAL_QUOTA_BLOCK|PROVIDER_ACCESS_COOLDOWN)/.test(
     String(independent.waitReason))){
    providerAttempted=true;
    reasons.push("API_FOOTBALL:"+String(independent.waitReason).slice(0,110));
   }
 }
 if(!confirmed&&naverEnabled&&supportedNaver.has(r.sport)){
   // A failed Naver football category must not silence NBA/KBL/baseball,
   // nor a different match day. Failed URLs are already cached per scan.
   const group=naverOutageGroup(r);
   if((naverFailureGroups.get(group)??0)>=2){
     // Multiple independent Naver schedule errors in this scan mean an
     // outage. Do not spend the rest of the scan on the same stalled source.
     naverOutageSkipped++;
     reasons.push("NAVER_CIRCUIT_OPEN_RETRY_NEXT_SCAN");
   }else{
     providerAttempted=true;
     const result=await lookupNaverScheduleFinal(r,{cache:scheduleCache,now:Date.now(),base});
     if(result.ok)confirmed=result;
     else {
       const reason=String(result.waitReason);
       reasons.push("NAVER_FAST:"+reason.slice(0,150));
       if(Array.isArray(result.providerErrors))reasons.push(...result.providerErrors);
       if(/HTTP_504|HTTP_502|NETWORK|TIMEOUT|PROVIDER_NETWORK/.test(reason)){
         naverFailedRows++;
         naverFailureGroups.set(group,(naverFailureGroups.get(group)??0)+1);
       }
     }
   }
 }
 if(!confirmed&&isOfficialKovoFixture(r)){
   // KOVO official ended-only match feed is fully independent of Naver.
   // Require exact league/season/gender, both sides, source game identity,
   // kickoff and genuine final set score; any mismatch stays PENDING.
   providerAttempted=true;
   const official=await lookupOfficialKovoFinal(r,{cache:officialKovoCache,now:Date.now()});
   if(official.ok)confirmed=official;
   else reasons.push("KOVO_OFFICIAL:"+String(official.waitReason).slice(0,145));
 }
 if(!confirmed&&naverEnabled&&r.sport==="배구"){
   providerAttempted=true;
   // Independent schedule-exact volleyball lookup also works without SportsAPI IDs.
   const final=await lookupVolleyballFinal(r);
   if(final.ok)confirmed=final;
   else reasons.push("NAVER_VOLLEYBALL:"+String(final.waitReason).slice(0,140));
   if(Array.isArray(final.providerErrors))reasons.push(...final.providerErrors);
 }
 if(!providerAttempted){
   // A circuit-open group is not a real provider query. Never manufacture a
   // resultChecks increment or consume its last genuine retry timestamp.
   finalDeferred++;
   finalWaitReasons.PROVIDER_DEFERRED=(finalWaitReasons.PROVIDER_DEFERRED??0)+1;
   state=deferFinalWithoutProvider(state,r.key,reasons.join(" | ")||"SOURCE_CIRCUIT_OPEN",Date.now());
   continue;
 }
 finalChecked++;
 if(confirmed){
   finalConfirmed++;
   const provider=String(confirmed.source??"UNKNOWN").slice(0,30);
   confirmedBySource[provider]=(confirmedBySource[provider]??0)+1;
 }
 else {
   const first=String(reasons[0]??"NO_FINAL_PROVIDER");
   const category=first.split(":")[0];
   finalWaitReasons[category]=(finalWaitReasons[category]??0)+1;
 }
 state=mergeProviderFinal(state,r.key,{
   ...(confirmed??{ok:false,waitReason:reasons.join(" | ").slice(0,180)||"SOURCE_NOT_VERIFIED"}),
   providerErrors:reasons
 },Date.now());
}
// A cached failed URL was fetched once (or reused), not N independent
// provider failures just because N fixtures shared the same schedule day.
const naverUpstreamFailures=[...scheduleCache.values()].filter(v=>v?.ok===false&&
 /HTTP_50[24]|NETWORK|TIMEOUT|PROVIDER_NETWORK/.test(String(v.reason??""))).length;
console.log("FINAL_BACKLOG_AFTER "+JSON.stringify(finalAuditBacklog(state,Date.now())));
console.log("FAST_FINAL_AUDIT "+JSON.stringify({
 checked:finalChecked,confirmed:finalConfirmed,deferred:finalDeferred,waiting:finalChecked-finalConfirmed,
 sharedScheduleQueries:scheduleCache.size,sharedEspnQueries:espnCache.size,
 sharedOfficialJ2Queries:jleagueCache.size,
 sharedOfficialKLeagueQueries:kleagueCache.size,
 sharedOfficialKboQueries:officialKboCache.size,
 sharedOfficialKblQueries:officialKblCache.size,
 sharedOfficialKovoQueries:officialKovoCache.size,
 sharedOfficialEaslQueries:officialEaslCache.size,
 sharedOfficialJleagueCupQueries:officialJleagueCupCache.size,
 sharedOfficialWkblAndPressQueries:wkblDualCache.size,
 naverUpstreamFailures,naverFailedRows,naverOutageSkipped,
 naverCircuitGroups:Object.fromEntries(naverFailureGroups),naverDisabled:!naverEnabled,
 apiFootball:apiFootball.summary(),waitReasons:finalWaitReasons,
 espnFailureReasons
}));
// Bounded, key-free examples of why the provider's own fixture rows did
// not pass the Betman match identity and FT/lineup gates. Never log raw JSON,
// API keys, URLs, request headers or even one unbounded provider response.
console.log("API_FOOTBALL_MATCH_DIAGNOSTICS "+JSON.stringify(apiFootball.diagnostics()));
// A measured transition compares the restored ledger before this scan with
// the saved AFTER state, using only independently accepted observations.
state=recordOperationalEffect(state,{
 beforeTotals,priorLedgerAt,startedAt:scanStartedAt,finishedAt:Date.now(),
 runId:process.env.GITHUB_RUN_ID?
  process.env.GITHUB_RUN_ID+"-"+(process.env.GITHUB_RUN_ATTEMPT||"1"):null,
 commit:process.env.GITHUB_SHA??"local",sourceFresh:fresh,
 lineupSummary:lineupScan.summary,
 backlog:finalAuditBacklog(state,Date.now()),
 finalSummary:{checked:finalChecked,confirmed:finalConfirmed,
  selectedBySport:Object.fromEntries(["축구","농구","야구","배구"].map(s=>[s,
   finalQueue.filter(r=>r.sport===s).length])),
  confirmedBySource,waitReasons:finalWaitReasons,espnFailureReasons,
  naverUpstreamFailures,naverFailedRows,
  naverOutageSkipped,finalDeferred,naverDisabled:!naverEnabled,
  apiFootball:apiFootball.summary()}
});
console.log("OPERATIONAL_EFFECT "+JSON.stringify({
 baseline:state.operationalEffect.baseline,latest:state.operationalEffect.latest,
 delta:state.operationalEffect.delta,regressions:state.operationalEffect.regressions
}));
state={...state,apiFootballQuota:apiFootball.quota()};
await saveCollection();
console.log("COLLECT_FIRST_STORED "+JSON.stringify({fresh,counts:projection(state).counts}));

