// Read-only recovery proposals. Never invent a past prediction or resolve a
// duplicate event by selecting the closest kickoff without schedule proof.
import {fixtureKey} from "./collect-first.mjs";
import {fixtureId} from "./evidence.mjs";
import {identityAudit,retainedIdentity,directLeague,fetchDirectRange,matchDirect} from "./fixture-integrity.mjs";
import {inspectSummary,regulationRisk} from "./soccer-regulation-history-audit.mjs";
import {normalizeMoneyline} from "./moneyline.mjs";
const DAY=86400000,M=60000;
const canonical=r=>fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs});
const researchId=r=>fixtureId({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs});
const count=(o,k)=>o[k]=(o[k]??0)+1;
const grouped=(rows,key)=>{const m=new Map();for(const r of rows){const k=key(r);if(k)m.set(k,[...(m.get(k)??[]),r]);}return m;};
const describe=r=>({key:r.key,league:r.league,home:r.home,away:r.away,kickoff:new Date(r.startMs).toISOString(),verdict:r.verdict});
const validTimestamp=(t,r,at)=>Number.isFinite(t)&&t>=r.firstSeenAt&&t<r.startMs&&t<=at;
function quoteCheck(r,odds,t,at){
 if(!Array.isArray(odds)||!odds.length)return {status:"NO_RETAINED_ODDS"};
 if(!validTimestamp(t,r,at))return {status:"INVALID_PREGAME_TIMESTAMP"};
 const ml=odds.filter(x=>x.market==="축구 승무패");
 if(!ml.length)return {status:"NO_ORDINARY_1X2"};
 if(ml.length!==3||new Set(ml.map(x=>x.side)).size!==3||!ml.every(x=>["win","draw","lose"].includes(x.side)&&Number.isFinite(x.odds)))return {status:"INCOMPLETE_OR_AMBIGUOUS_1X2"};
 if(ml.some(x=>x.odds<=1.02||x.odds>100))return {status:"OUTSIDE_EXISTING_ODDS_GUARD",odds:ml.map(x=>({side:x.side,odds:x.odds}))};
 const market=normalizeMoneyline({sport:r.sport,markets:[{type:"moneyline",betName:"축구 승무패",selections:ml}]});
 return {status:market?"VALID_RETAINED_QUOTE":"MARKET_MARGIN_REJECTED"};
}
export function classifyResearchCoverage(ledger,research,at){
 const fixtures=Object.values(research.fixtures??{}),byKey=grouped(fixtures,canonical),byId=grouped(fixtures,r=>r.id),ledgerByKey=grouped(ledger.records,canonical),summary={},gaps=[];
 const rows=ledger.records.filter(r=>r.sport==="축구"&&r.verdict==="VERIFIED");
 for(const r of rows){
  const k=canonical(r),exact=byKey.get(k)??[],legacy=byId.get(researchId(r))??[];
  if(k&&ledgerByKey.get(k)?.length===1&&exact.length===1&&exact[0].league===r.league){count(summary,"MATCHED");continue;}
  let status;const first=quoteCheck(r,r.odds,r.firstOddsAt,at),last=quoteCheck(r,r.latestOdds,r.latestOddsAt,at);
  if(!k||ledgerByKey.get(k)?.length!==1||exact.length||legacy.length)status="JOIN_AMBIGUOUS_OR_LEAGUE_MISMATCH";
  else if((research.archivedFixtures??0)>0)status="ARCHIVE_LOOKUP_REQUIRED";
  else if(first.status==="VALID_RETAINED_QUOTE"||last.status==="VALID_RETAINED_QUOTE"||r.earlyMarketQuote)status="PREGAME_EVIDENCE_REVIEW_REQUIRED";
  else if(!r.odds?.length&&!r.latestOdds?.length)status="NO_RETAINED_PREGAME_ODDS";
  else if([first.status,last.status].every(s=>s==="OUTSIDE_EXISTING_ODDS_GUARD"))status="EXCLUDED_EXISTING_ODDS_GUARD";
  else if([first.status,last.status].every(s=>["NO_RETAINED_ODDS","NO_ORDINARY_1X2"].includes(s)))status="NO_ORDINARY_1X2";
  else status="OTHER_MARKET_OR_TIMESTAMP_REVIEW";
  count(summary,status);gaps.push({...describe(r),status,first,last,canBackfillPrediction:false,canTrain:false});
 }
 return {verified:rows.length,summary,gaps,archivedFixtures:research.archivedFixtures??0};
}
const uniqueMatches=(events)=>{
 const map=new Map();for(const e of events){const prev=map.get(e.id);if(prev&&JSON.stringify(prev)!==JSON.stringify(e))return null;map.set(e.id,e);}return [...map.values()];
};
async function summaryFor(league,i,fetchFn){
 const res=await fetchFn("https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/summary?event="+encodeURIComponent(i.id),{cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error("HTTP_"+res.status);return await res.json();
}
export async function investigateHistoricalGaps(ledger,research,at,{fetchFn=fetch,maxDiscoveryRows=12,maxCollisionGroups=12}={}){
 const identity=identityAudit(ledger.records,at),coverage=classifyResearchCoverage(ledger,research,at);
 const verified=ledger.records.filter(r=>r.sport==="축구"&&r.verdict==="VERIFIED");const risk=verified.filter(r=>regulationRisk(r)==="CUP_REGULATION_REVIEW");
 const verifiedMissing=risk.filter(r=>!identity.blocked.has(r.key)&&directLeague(r)&&retainedIdentity(r,at).filter(i=>i.provider==="ESPN"&&i.scope==="축구:"+directLeague(r)).length===0);
 const allGroups=new Map();
 for(const r of ledger.records.filter(r=>r.sport==="축구"))for(const i of retainedIdentity(r,at).filter(i=>i.provider==="ESPN")){const k=i.scope+":"+i.id;const a=allGroups.get(k)??[];a.push({r,i});allGroups.set(k,a);}
 const duplicateGroups=[...allGroups.values()].filter(a=>a.length>1),collisions=[],discovery=[],requests={scoreboard:0,summary:0},cache=new Map();
 let haltReason=null;
 const unavailable=e=>{const msg=String(e?.message??e);if(/HTTP_(429|403)/.test(msg))haltReason="SOURCE_THROTTLED_OR_DENIED";return msg.slice(0,100);};
 for(const group of duplicateGroups.slice(0,maxCollisionGroups)){
  if(haltReason)break;const {r,i}=group[0],league=directLeague(r),rows=group.map(({r})=>describe(r));let item={scope:i.scope,id:i.id,rows,status:"DUPLICATE_SOURCE_ID_HOLD",automaticResolution:false};
  try{
   requests.summary++;const p=await summaryFor(league,i,fetchFn),c=p?.header?.competitions?.[0];const atSource=Date.parse(c?.date);
   // Each candidate is checked by the exact summary guard. PENDING rows lack
   // stored scores, so a legitimate regulation score may be reported as
   // STORED_SCORE_INVALID without being applied.
   const checks=group.map(({r,i})=>({key:r.key,kickoffDeltaMinutes:Number.isFinite(atSource)?(atSource-r.startMs)/M:null,evidence:inspectSummary(p,r,i,at)}));
   item={...item,sourceKickoffAt:Number.isFinite(atSource)?new Date(atSource).toISOString():null,checks};
  }catch(e){item={...item,sourceError:unavailable(e)};}
  collisions.push(item);
 }
 for(const r of verifiedMissing.slice(0,maxDiscoveryRows)){
  if(haltReason)break;const league=directLeague(r);let out={...describe(r),status:"SOURCE_ID_UNCONFIRMED"};
  try{
   const events=[];
   for(const delta of [-DAY,0,DAY]){
    const t=r.startMs+delta,k=league+":"+new Date(t).toISOString().slice(0,10);
    if(!cache.has(k)){requests.scoreboard++;cache.set(k,await fetchDirectRange(league,t,t,{fetchFn}));}
    events.push(...cache.get(k).events);
   }
   const unique=uniqueMatches(events);
   if(!unique){out.status="SOURCE_EVENT_CONFLICT";discovery.push(out);continue;}
   const match=matchDirect(r,unique,at);
   if(!match.identity){out.status=match.reason;discovery.push(out);continue;}
   const i=match.identity,owners=allGroups.get(i.scope+":"+i.id)??[];
   if(owners.some(x=>x.r.key!==r.key)){out.status="SOURCE_ID_ALREADY_ASSOCIATED";discovery.push(out);continue;}
   requests.summary++;const p=await summaryFor(league,i,fetchFn),proof=inspectSummary(p,r,i,at);
   out={...out,status:proof.status==="MATCH"?"IDENTITY_RECOVERY_CANDIDATE":proof.status,identity:i,proof,requiresSeparateApproval:true};
  }catch(e){out={...out,status:"SOURCE_UNAVAILABLE",sourceError:unavailable(e)};}
  discovery.push(out);
 }
 // Prevent two newly found IDs from being proposed for different rows.
 const proposed=grouped(discovery.filter(x=>x.status==="IDENTITY_RECOVERY_CANDIDATE"),x=>x.identity.scope+":"+x.identity.id);
 for(const x of discovery)if(x.status==="IDENTITY_RECOVERY_CANDIDATE"&&proposed.get(x.identity.scope+":"+x.identity.id)?.length!==1)x.status="DUPLICATE_NEW_SOURCE_ID_HOLD";
 const legacy=verified.filter(r=>regulationRisk(r)==="LEGACY_BASIS_UNPROVEN"),legacyEligibility={};
 for(const r of legacy){const lg=directLeague(r);count(legacyEligibility,identity.blocked.has(r.key)?"IDENTITY_CONFLICT":!lg?"UNSUPPORTED_ESPN_LEAGUE":retainedIdentity(r,at).filter(i=>i.provider==="ESPN"&&i.scope==="축구:"+lg).length===1?"UNIQUE_ESPN_ID":"NO_UNIQUE_ESPN_ID");}
 const summary={};for(const x of discovery)count(summary,x.status);
 return {at:new Date(at).toISOString(),coverage,identityAudit:identity.summary,cupVerifiedMissingIds:verifiedMissing.length,discoverySummary:summary,discovery,duplicateGroups:duplicateGroups.length,collisions,requests,haltReason,legacyEligibility,actualLedgerWrites:0,actualResearchWrites:0,officialChanged:false,existingLocksChanged:false,trainingChanged:false};
}
// The next priority is the non-cup legacy subset. Never call these externally
// confirmed until the exact source, teams, timing and regulation score match.
export async function auditLegacyExternal(ledger,at,{fetchFn=fetch,limit=600,pauseMs=250,deadlineMs=480000,clock=Date.now,sleepFn=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const identity=identityAudit(ledger.records,at),all=ledger.records.filter(r=>r.sport==="축구"&&r.verdict==="VERIFIED"&&regulationRisk(r)==="LEGACY_BASIS_UNPROVEN"),eligible=[],ineligible={},summary={},byLeague={},samples=[];
 for(const r of all){
  const league=directLeague(r),ids=retainedIdentity(r,at).filter(i=>i.provider==="ESPN"&&i.scope==="축구:"+league);
  if(identity.blocked.has(r.key)){count(ineligible,"IDENTITY_CONFLICT");continue;}
  if(!league){count(ineligible,"UNSUPPORTED_ESPN_LEAGUE");continue;}
  if(ids.length!==1){count(ineligible,"NO_UNIQUE_ESPN_ID");continue;}
  eligible.push({r,i:ids[0],league});
 }
 eligible.sort((a,b)=>b.r.startMs-a.r.startMs||a.r.key.localeCompare(b.r.key));
 const picked=eligible.slice(0,Math.max(0,Math.min(600,Number.isInteger(limit)?limit:0))),start=clock();let haltReason=null,failBatches=0;
 for(let n=0;n<picked.length;n+=4){
  if(clock()-start>=deadlineMs){haltReason="DEADLINE";break;}
  const group=await Promise.all(picked.slice(n,n+4).map(async({r,i,league})=>{
   let q;try{q=inspectSummary(await summaryFor(league,i,fetchFn),r,i,at);}catch(e){const msg=String(e?.message??e);q={status:/^HTTP_\d+$/.test(msg)?msg:"SOURCE_UNAVAILABLE"};}
   return {...describe(r),gameId:i.id,...q};
  }));
  for(const x of group){samples.push(x);count(summary,x.status);count(byLeague[x.league]??={},x.status);}
  if(group.some(x=>["HTTP_429","HTTP_403"].includes(x.status))){haltReason="SOURCE_THROTTLED_OR_DENIED";break;}
  failBatches=group.every(x=>x.status==="SOURCE_UNAVAILABLE"||/^HTTP_5/.test(x.status))?failBatches+1:0;
  if(failBatches>=2){haltReason="SOURCE_UNAVAILABLE";break;}
  if(n+4<picked.length&&pauseMs>0)await sleepFn(pauseMs);
 }
 return {legacyRows:all.length,eligible:eligible.length,ineligible,queried:samples.length,unqueriedEligible:eligible.length-samples.length,haltReason,summary,byLeague,samples,actualLedgerWrites:0,trainingChanged:false,fullExternalVerification:false};
}
