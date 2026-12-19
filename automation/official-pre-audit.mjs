// Official PRE is independent of the research lane. Only genuine, time-ordered
// verified evidence is counted; sample size is not predictive approval.
import {identityAudit,retainedIdentity} from "./research/fixture-integrity.mjs";
import {scorePlausibility} from "../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
import {isFocusSport} from "./sport-focus.mjs";
import {sportName,TRACKER_KEY} from "./logic.mjs";
import {withoutNba} from "./nba-policy.mjs";
import {summarizeRecord} from "./publish.mjs";
import {assessShadowCommitments} from "./official-shadow-commitments.mjs";
const F=Number.isFinite, REQUIRED=40;
const fields=(o,keys)=>keys.map(k=>o?.[k]??null);
const pickLock=p=>p==null?null:fields(p,["key","market","pick","probability","odds","marketProbability","expectedValue","edge","grade","score"]);
const modelLock=p=>p==null?null:fields(p,["expectedHome","expectedAway","homeRecentSample","awayRecentSample","homeVenueSample","awayVenueSample","independentForm"]);
const frozenProjection=r=>JSON.stringify([
 fields(r,["id","sport","league","home","away","startMs","capturedAt","decision"]),
 modelLock(r.pre),modelLock(r.courtPre),r.lineup==null?null:fields(r.lineup,["stage","capturedAt"]),
 pickLock(r.top1),Array.isArray(r.markets)?r.markets.map(pickLock):null]);
export function assessTrackerRestore(raw,published){
 if(published?.schema!=="wisetoto-public-history-v1"||!Array.isArray(published.records)||published.records.some(r=>!r||typeof r!=="object"))return {ok:false,status:"PUBLIC_HISTORY_UNAVAILABLE",publishedCount:null,restoredCount:null,missing:null};
 const prior=withoutNba(published.records),publishedIds=new Set(prior.map(r=>String(r.id)));
 let rows=[];
 try{
  if(raw!=null){const v=JSON.parse(raw.localStorage?.[TRACKER_KEY]);rows=Array.isArray(v)?v:v?.records;if(!Array.isArray(rows)||rows.some(r=>!r||typeof r!=="object"))throw Error("TRACKER_FORMAT");}
 }catch{return {ok:false,status:"TRACKER_RESTORE_INVALID",publishedCount:prior.length,restoredCount:null,missing:null};}
 const restored=withoutNba(rows),restoredById=new Map(restored.map(r=>[String(r.id),r])),missing=[...publishedIds].filter(id=>!restoredById.has(id)).length;
 let frozenMismatch=0,finalConflict=0;
 for(const p of prior){
  const r=restoredById.get(String(p.id));if(!r)continue;
  const projected=summarizeRecord(r);
  if(frozenProjection(projected)!==frozenProjection(p))frozenMismatch++;
  if(p.status==="VERIFIED"&&projected.status==="VERIFIED"&&(!p.result||!projected.result||p.result.homeScore!==projected.result.homeScore||p.result.awayScore!==projected.result.awayScore))finalConflict++;
 }
 const validIds=[...prior,...restored].every(r=>typeof r?.id==="string"&&r.id.trim().length>0);
 const shadowIntegrity=assessShadowCommitments(raw,published);
 const ok=shadowIntegrity.ok&&missing===0&&frozenMismatch===0&&finalConflict===0&&validIds&&restoredById.size===restored.length&&publishedIds.size===prior.length;
 return {ok,status:ok?"TRACKER_RESTORE_CONFIRMED":"TRACKER_RESTORE_UNCONFIRMED",publishedCount:prior.length,restoredCount:restored.length,missing,frozenMismatch,finalConflict,shadowIntegrity};
}
export function officialPreGate(ledger,health,now,{restartApproved=false,verifyDue=false,trackerIntegrity=null}={}){
 const validLedger=ledger?.schema==="wisetoto-collect-first-v1"&&Array.isArray(ledger.records);
 const rows=validLedger?ledger.records:[],blocked=identityAudit(rows,now).blocked;
 const raw=rows.filter(r=>isFocusSport(r)&&r.verdict==="VERIFIED"&&F(r.pregameCapturedAt)&&r.pregameCapturedAt<r.startMs);
 const verified=raw.filter(r=>typeof r.key==="string"&&!blocked.has(r.key)&&F(r.startMs)&&r.pregameCapturedAt>0&&F(r.verifiedAt)&&r.verifiedAt>r.startMs&&r.verifiedAt<=now&&r.finalEvidence&&retainedIdentity(r,now).some(p=>p.provider!=="SPORTSAPI")&&scorePlausibility(r.sport,r.final?.homeScore,r.final?.awayScore).ok).length;
 const sampleReady=validLedger&&verified>=REQUIRED,trackerOk=trackerIntegrity?.ok===true,ready=sampleReady&&restartApproved===true&&trackerOk;
 const preflightDue=Number.isSafeInteger(health?.eligibleForPregame)&&health.eligibleForPregame>=0?health.eligibleForPregame:null;
 const sourceOk=health?.sourceOk===true,sourceKnown=health?.sourceOk===true||health?.sourceOk===false;
 const gateStatus=!validLedger?"LEDGER_UNAVAILABLE":!sampleReady?"INSUFFICIENT_VERIFIED_SAMPLE":!trackerOk?"TRACKER_RESTORE_UNCONFIRMED":!restartApproved?"RESTART_APPROVAL_REQUIRED":"READY";
 const status=!sourceKnown?"PREFLIGHT_UNAVAILABLE":!sourceOk?"SOURCE_UNAVAILABLE":gateStatus!=="READY"?gateStatus:preflightDue===0?"NO_DUE_GAMES":preflightDue===null?"PREFLIGHT_UNAVAILABLE":"READY_TO_RUN";
 return {version:1,verified,rawVerified:raw.length,excludedFromSample:raw.length-verified,required:REQUIRED,sampleReady,restartApproved:restartApproved===true,predictionReady:ready,browserNeeded:trackerOk&&(verifyDue===true||status==="READY_TO_RUN"),trackerIntegrity:trackerIntegrity??{ok:false,status:"TRACKER_RESTORE_UNCONFIRMED"},gateStatus,status,preflightDue,runnerDue:null,selected:0,saved:0,published:0,rejected:0,analysisCompleted:0,analysisFailed:0,excludeRetrospective:true};
}
const key=r=>typeof r?.betmanIdentity==="string"&&r.betmanIdentity&&F(r.startMs)&&isFocusSport(r)?JSON.stringify([sportName(r.sport),r.startMs,r.betmanIdentity]):null;
const usableMarket=p=>typeof p?.key==="string"&&p.key&&typeof p.pick==="string"&&p.pick&&F(p.probability)&&p.probability>=0&&p.probability<=100&&F(p.odds)&&p.odds>1;
const signature=r=>JSON.stringify([r.id,r.betmanIdentity,r.startMs,r.capturedAt,r.sport,r.decision,r.picks,r.marketResults,r.footballPre]);
export function auditSelectedLocks(previous,candidates,selected,{startedAt,now}){
 const ids=new Set(previous.map(r=>String(r.id))),priorKeys=new Set(previous.map(key).filter(Boolean)),selection=Array.isArray(selected)?selected:[];
 const plan=new Map(),groups=new Map(),issues={};
 const reject=reason=>issues[reason]=(issues[reason]??0)+1;
 for(const s of selection){const k=key(s);if(k)plan.set(k,(plan.get(k)??0)+1);}
 for(const r of candidates){
  if(!r||ids.has(String(r.id)))continue;
  const k=key(r);
  if(!k||plan.get(k)!==1||priorKeys.has(k)){reject("NOT_UNIQUE_SELECTED_FIXTURE");continue;}
  if(typeof r.id!=="string"||!r.id||!F(startedAt)||!F(now)||!F(r.capturedAt)||r.capturedAt<startedAt||r.capturedAt>now||r.capturedAt>=r.startMs){reject("INVALID_PREGAME_TIMESTAMP");continue;}
  if(r.verificationStatus!=="PENDING"||r.result!=null||!["PICK","PASS"].includes(r.decision)||![...(Array.isArray(r.picks)?r.picks:[]),...(Array.isArray(r.marketResults)?r.marketResults:[])].some(usableMarket)){reject("NO_GENUINE_FROZEN_MARKET");continue;}
  const group=groups.get(k)??[];group.push(r);groups.set(k,group);
 }
 const accepted=[],used=new Set();
 for(const g of groups.values()){
  const distinct=new Set(g.map(signature));
  if(distinct.size!==1||used.has(g[0].id)){reject("CONFLICTING_LOCK");continue;}
  used.add(g[0].id);accepted.push(g[0]);
 }
 // Same record ID attached to two identities must never be accepted twice.
 const duplicateIds=new Set();for(const g of groups.values())for(const r of g)if(groups.size>1&&[...groups.values()].filter(v=>v.some(x=>x.id===r.id)).length>1)duplicateIds.add(r.id);
 const locks=accepted.filter(r=>!duplicateIds.has(r.id));
 if(duplicateIds.size)issues.CONFLICTING_RECORD_ID=duplicateIds.size;
 return {accepted:locks,issues,rejected:Object.values(issues).reduce((a,b)=>a+b,0)};
}
export function finishOfficialPre(gate,run,execution,publicOutcome,publicHistory){
 if(!gate)return null;
 if(gate.status!=="READY_TO_RUN")return gate;
 if(!run)return {...gate,status:execution==="skipped"?"PIPELINE_SKIPPED":"PRE_EXECUTION_FAILED"};
 const savedIds=Array.isArray(run.savedIds)?run.savedIds:[],ids=new Set((publicHistory?.records??[]).map(r=>String(r.id)));
 const published=publicOutcome==="success"?savedIds.filter(id=>ids.has(id)).length:0;
 const saved=savedIds.length,selected=run.selected??0;
 const status=saved!==published?"PUBLICATION_NOT_CONFIRMED":run.reason==="BRIDGE_VERSION_UNCONFIRMED"?"BRIDGE_VERSION_UNCONFIRMED":execution!=="success"||run.rejected>0||run.analysisFailed>0||saved<selected?"PRE_INCOMPLETE":selected===0?"NO_LONGER_DUE":Number.isSafeInteger(run.runnerDue)&&run.runnerDue>saved?"PRE_PARTIAL_DEFERRED":"PRE_SAVED";
 const runnerDue=Number.isSafeInteger(run.runnerDue)&&run.runnerDue>=0?run.runnerDue:null;
 const coverageBase=runnerDue&&runnerDue>0?runnerDue:null;
 const unresolved=Array.isArray(run.unresolved)?run.unresolved:null;
 const watchdog=run.watchdog??null;
 return {...gate,status,runnerDue:run.runnerDue??null,selected,saved,published,rejected:run.rejected??0,analysisCompleted:run.analysisCompleted??0,analysisFailed:run.analysisFailed??0,deferred:Math.max(0,(run.runnerDue??0)-selected),
  analysisCoveragePct:coverageBase===null?null:Math.round(10000*saved/coverageBase)/100,
  publicationCoveragePct:coverageBase===null?null:Math.round(10000*published/coverageBase)/100,
  independentForm:run.independentForm??null,
  handicapCapture:run.handicapCapture??null,
  watchdog:watchdog?{reason:watchdog.reason,elapsedMs:watchdog.elapsedMs,idleMs:watchdog.idleMs,budgetMs:watchdog.budgetMs,idleLimitMs:watchdog.idleLimitMs,events:watchdog.events}:null,
  retryEligibleAtFinish:unresolved?unresolved.filter(r=>r.retryStatus==="RETRY_ELIGIBLE_AT_FINISH").length:null,
  nearKickoffAtFinish:unresolved?unresolved.filter(r=>r.retryStatus==="NEAR_KICKOFF").length:null,
  kickoffPassedAtFinish:unresolved?unresolved.filter(r=>r.retryStatus==="KICKOFF_PASSED").length:null};
}
