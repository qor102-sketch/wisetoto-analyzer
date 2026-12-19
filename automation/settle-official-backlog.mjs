// Recover historical official POSTMATCH results only. The collection ledger is
// never written: no historical pregame lock or synthetic model evidence.
import fs from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {getRecords} from "./logic.mjs";
import {summarizeRecord} from "./publish.mjs";
import {assessTrackerRestore} from "./official-pre-audit.mjs";
import {auditOfficialBacklog} from "./official-backlog-audit.mjs";
import {settleOfficial} from "./settle-official.mjs";
import {fixtureKey,SCHEMA} from "./research/collect-first.mjs";
import {directLeague} from "./research/fixture-integrity.mjs";
const H=3600000, D=24*H;
const key=r=>fixtureKey({...r,gameDateMs:r.startMs});
const identity=r=>key(r)+"|"+String(r.league??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
export async function recoverOfficialBacklog(state,ledger,prior,{now=Date.now(),fetchFn=fetch}={}){
 if(state?.schema!=="wisetoto-auto-v1"||ledger?.schema!==SCHEMA||!Array.isArray(ledger.records)||!assessTrackerRestore(state,prior).ok)throw Error("HISTORICAL_RECOVERY_INTEGRITY_UNCONFIRMED");
 const raw=getRecords(state),byId=new Map(raw.map(r=>[r.id,r])),priorById=new Map(prior.records.map(r=>[r.id,r]));
 const active=new Set(ledger.records.map(identity));
 const eligible=raw.map(summarizeRecord).filter(r=>r.sport==="축구"&&r.status==="PENDING"&&priorById.get(r.id)?.status==="PENDING"&&r.capturedAt>0&&r.capturedAt<r.startMs&&r.startMs<now-7*D&&!active.has(identity(r)));
 const report={version:1,at:now,eligible:eligible.length,exactCandidates:0,settled:0,marketHit:0,marketMiss:0,top1Hit:0,top1Miss:0,requests:0,reasons:{},matches:[],auditResults:[]};
 if(!eligible.length)return {state,report:{...report,status:"NO_HISTORICAL_BACKLOG"}};
 const old=state.meta?.historicalRecoveryAttempt;
 if(Number.isFinite(old?.at)&&old.at<=now&&now-old.at<6*H&&Array.isArray(old.ids)&&eligible.every(r=>old.ids.includes(r.id)))return {state,report:{...report,status:"RETRY_COOLDOWN",lastAttemptAt:old.at}};
 // Audit only provider finals of genuine, already published frozen PREs.
 const audit=await auditOfficialBacklog({records:eligible},ledger,now,{fetchFn:(url,options)=>fetchFn(url,{...options,signal:AbortSignal.timeout(5000)})});
 report.requests=audit.requests;report.exactCandidates=audit.exactCandidates;report.auditResults=audit.results;
 const owners=new Map();
 for(const r of raw){
  const f=r.independentFinal;
  if(f?.source!=="ESPN"||!f.providerGameId)continue;
  const k="축구:"+directLeague(r)+"|"+String(f.providerGameId);
  const set=owners.get(k)??new Set();set.add(identity(r));owners.set(k,set);
 }
 const reject=reason=>report.reasons[reason]=(report.reasons[reason]??0)+1;
 const resultRows=[],allowed=new Set();
 for(const a of audit.results){
  if(a.status!=="EXACT_REGULATION_FINAL_CANDIDATE"){reject(a.status);continue;}
  const r=byId.get(a.id),id=String(a.providerId??""),scope="축구:"+directLeague(r),s=a.score;
  if(!r||a.startMs!==r.startMs||a.home!==r.home||a.away!==r.away||a.league!==r.league||a.observedAt!==now||a.source!=="ESPN"||a.evidence!=="ESPN_SCOREBOARD_FINAL"||a.providerScope!==scope||!/^\d+$/.test(id)||Number(id)<=0||![s?.homeScore,s?.awayScore].every(x=>Number.isSafeInteger(x)&&x>=0)){reject("UNCONFIRMED_HISTORICAL_PROOF");continue;}
  const assigned=owners.get(scope+"|"+id);
  if(assigned&&(!assigned.has(identity(r))||assigned.size!==1)){reject("OFFICIAL_PROVIDER_ID_CONFLICT");continue;}
  if(r.independentFinal&&(r.independentFinal.source!=="ESPN"||String(r.independentFinal.providerGameId)!==id)){reject("FROZEN_PROVIDER_ID_CONFLICT");continue;}
  // Ephemeral result-only row for the EXISTING strict settlement engine.
  // firstSeenAt is today's source observation, not a PRE capture.
  resultRows.push({key:key(r),sport:r.sport,league:r.league,home:r.home,away:r.away,startMs:r.startMs,firstSeenAt:now,verdict:"VERIFIED",verifiedAt:now,resultSource:a.source,finalProviderGameId:id,finalEvidence:a.evidence,final:s,historicalRecovery:true});
  allowed.add(r.id);
 }
 const out=settleOfficial(state,{...ledger,records:[...ledger.records,...resultRows]},{now,prior,allowedRecordIds:allowed});
 if(!assessTrackerRestore(out.state,prior).ok)throw Error("HISTORICAL_RECOVERY_FROZEN_PRE_CHANGED");
 for(const [reason,count] of Object.entries(out.report.reasons))report.reasons[reason]=(report.reasons[reason]??0)+count;
 for(const k of ["settled","marketHit","marketMiss","top1Hit","top1Miss","matches"])report[k]=out.report[k];
 const matched=new Set(report.matches.map(x=>x.id));
 // Only throttle IDs actually attempted; budget-deferred items are retryable.
 const attempted=audit.results.filter(x=>x.status!=="SOURCE_REQUEST_BUDGET"&&!matched.has(x.id)).map(x=>x.id);
 const next={...out.state,meta:{...out.state.meta,historicalRecoveryAttempt:{at:now,ids:attempted}}};
 return {state:next,report:{...report,status:report.settled?"HISTORICAL_RESULTS_SETTLED":"HISTORICAL_RESULTS_HELD"}};
}
async function run(){
 const dir=process.env.WISETOTO_STATE_ROOT??"automation-state",dry=process.argv.includes("--audit-only");
 const read=name=>fs.readFile(dir+"/"+name,"utf8").then(JSON.parse);
 const [state,ledger,prior]=await Promise.all([read("state.json"),read("collect-first-state.json"),read("prior-public-history.json")]);
 const out=await recoverOfficialBacklog(state,ledger,prior);
 if(!dry){
  if(out.state!==state){await fs.writeFile(dir+"/state.json.historical-tmp",JSON.stringify(out.state)+"\n");await fs.rename(dir+"/state.json.historical-tmp",dir+"/state.json");}
  await fs.writeFile(dir+"/official-backlog-recovery.json",JSON.stringify(out.report,null,2)+"\n");
 }
 console.log("OFFICIAL_HISTORICAL_RECOVERY "+JSON.stringify(out.report));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
