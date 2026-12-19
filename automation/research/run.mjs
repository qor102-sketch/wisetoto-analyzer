// Node-only collector; an Actions timeout in Chromium cannot block this lane.
import fs from "node:fs/promises";
import {FEED_PATH,cachedFeed} from "../feed.mjs";
import {focusFeed,focusRows,focusLedger} from "../sport-focus.mjs";
import {buildPilotReport} from "./pilot-top1.mjs";
import {STATE_FILE,getRecords} from "../logic.mjs";
import {ingestEvidence,publicEvidence,SCHEMA} from "./evidence.mjs";
import {scorePlausibility} from "../../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
import {isNbaGame,purgeNbaResearchState} from "../nba-policy.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {refreshModelResultsWithoutFeed} from "./model-lock-reserve.mjs";
const ROOT="automation-state/";
const now=Date.now();
let feed,observedAt;
try{
 const cached=JSON.parse(await fs.readFile(FEED_PATH,"utf8"));
 feed=cachedFeed(cached,now);
 observedAt=cached.fetchedAt;
 if(!feed)throw Error("verified feed missing or stale");
}catch(e){console.error("MARKET_EVIDENCE_SKIPPED: "+String(e));}
if(feed){
 let state;
 try{state=JSON.parse(await fs.readFile(ROOT+"research-state.json","utf8"))}
 catch(e){if(e?.code==="ENOENT")state={schema:SCHEMA,fixtures:[]};else throw e;}
 if(state.schema!==SCHEMA)throw Error("Research state schema mismatch: refuse to overwrite archive");
 const migrated=purgeNbaResearchState(state,now);
 state=migrated.state;
 const scoped=process.env.WISETOTO_SPORT_FOCUS==="1"||!!state.sportFocus;
 const scopeMigration=scoped?focusLedger(state,"fixtures",now):{state,changed:false};
 if(scopeMigration.changed)scopeMigration.state.focusLegacy.pilotReport=buildPilotReport(state,now);
 state=scopeMigration.state;
 if(scoped)feed=focusFeed(feed);
 if(migrated.removed)console.log("NBA_RESEARCH_PURGE "+JSON.stringify({
  removed:migrated.removed,nonNbaRetained:state.fixtures.length,
  historicPilotClockUnchanged:true,retrospectiveReplacementBlocked:true}));
 let tracker;
 try{tracker=JSON.parse(await fs.readFile(STATE_FILE,"utf8"))}catch{tracker={localStorage:{}}}
 let collected=[],collectionRecords=[],blocked=new Set();
 try{
   const ledger=JSON.parse(await fs.readFile(ROOT+"collect-first-state.json","utf8"));
   if(ledger.schema!=="wisetoto-collect-first-v1"||!Array.isArray(ledger.records))
     throw Error("collection schema incompatible");
   collectionRecords=scoped?focusRows(ledger.records):ledger.records;
   blocked=scoped?identityAudit(collectionRecords,now).blocked:new Set();
   collected=collectionRecords.filter(r=>!blocked.has(r.key)&&!isNbaGame(r)&&r.verdict==="VERIFIED"&&r.final&&
     Number.isFinite(r.pregameCapturedAt)&&r.pregameCapturedAt<r.startMs&&
     r.verifiedAt>r.startMs&&r.verifiedAt<=now&&
     scorePlausibility(r.sport,r.final.homeScore,r.final.awayScore).ok)
     .map(r=>({sport:r.sport,league:r.league,home:r.home,away:r.away,
       startMs:r.startMs,capturedAt:r.pregameCapturedAt,verifiedAt:r.verifiedAt,
       verificationStatus:"VERIFIED",
       result:{homeScore:r.final.homeScore,awayScore:r.final.awayScore,
         source:"COLLECT_FIRST_"+String(r.resultSource??"UNKNOWN")}}));
 }catch(e){if(e?.code!=="ENOENT")throw e;}
 const verifiedRecords=[...(scoped?focusRows(getRecords(tracker)):getRecords(tracker)).filter(r=>!blocked.has(fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs}))),...collected];
 const result=ingestEvidence(state,feed,now,verifiedRecords,observedAt,collectionRecords);
 console.log("RESEARCH_CONFIRMED_INPUT",JSON.stringify({tracker:getRecords(tracker).length,
   collectFirst:collected.length,excludedDuplicateIdentity:blocked.size,excludedResultOnly:true}));
 if(scopeMigration.changed||result.stats.identityQuarantineChanged>0||result.stats.marketDrawLocked>0||result.stats.drawChanged>0||result.stats.drawDeadlineChanged||result.stats.modelReserveLocked>0||result.stats.modelReserveChanged>0||result.stats.modelReserveDeadlineChanged||result.stats.eloLocked>0||result.stats.eloChanged>0||result.stats.eloDeadlineChanged||result.stats.poissonLocked>0||result.stats.poissonChanged>0||result.stats.poissonDeadlineChanged||result.stats.unifiedLocked>0||result.stats.unifiedChanged>0||result.stats.unifiedDeadlineChanged||result.stats.competitionActivated||result.stats.competitionLocked>0||result.stats.competitionEvaluationChanged>0||result.stats.compDeadlineChanged||result.stats.reserveActivated>0||result.stats.reserveLocked>0||result.stats.reserveDeadlineChanged||result.stats.prospectiveActivated>0||result.stats.prospectiveLocked>0||result.stats.prospectiveDeadlineChanged||result.stats.specificActivated||result.stats.specificLocked>0||result.stats.specificDeadlineChanged||result.stats.captured>0||result.stats.settled>0||result.stats.shadowLocked>0||result.stats.sportShadowLocked>0||result.stats.coverageV4Locked>0||result.stats.earlyShadowLocked>0||result.stats.advancedLocked>0||result.stats.advancedActivated||result.stats.resilienceActivated||result.stats.precisionActivated||result.stats.precisionLocked>0||result.stats.precisionObserved>0||result.stats.precisionDeadlineChanged||result.stats.resilienceAuditChanged||result.stats.resilienceLocked>0||result.stats.coverageV4Activated||result.stats.pilotMilestone||migrated.removed>0){
   await fs.writeFile(ROOT+"research-state.json",JSON.stringify(result.state)+"\n","utf8");
   await fs.writeFile(ROOT+"research-public.json",JSON.stringify(publicEvidence(result.state,now))+"\n","utf8");
   console.log("MARKET_EVIDENCE_SAVED "+JSON.stringify(result.stats));
 }else console.log("MARKET_EVIDENCE_UNCHANGED "+JSON.stringify(result.stats));
}
else {
 // An absent/stale quote cannot authorize new predictions, but independent finals
 // can still grade immutable prior observations and report elapsed deadlines.
 try{
   const state=JSON.parse(await fs.readFile(ROOT+"research-state.json","utf8"));
   const ledger=JSON.parse(await fs.readFile(ROOT+"collect-first-state.json","utf8"));
   if(state.schema!==SCHEMA||ledger.schema!=="wisetoto-collect-first-v1"||!Array.isArray(ledger.records))throw Error("Research/ledger schema incompatible");
   const result=refreshModelResultsWithoutFeed(state,focusRows(ledger.records),now);
   if(result.changed){
     await fs.writeFile(ROOT+"research-state.json",JSON.stringify(result.state)+"\n","utf8");
     await fs.writeFile(ROOT+"research-public.json",JSON.stringify(publicEvidence(result.state,now))+"\n","utf8");
   }
   console.log("MODEL_RESULT_ONLY "+JSON.stringify({changed:result.changed,newLocks:0,stats:result.stats}));
 }catch(e){if(e?.code!=="ENOENT")throw e;console.log("MODEL_RESULT_ONLY_SKIPPED missing retained state");}
}

