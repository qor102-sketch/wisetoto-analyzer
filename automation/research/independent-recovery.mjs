// Bounded recovery of missing independent IDs and pending final results.
import {auditDirect,identityAudit,retainedIdentity,directLeague,applyIdentityAndFinalPlan,same} from "./fixture-integrity.mjs";
import {mergeProviderFinal,projection} from "./collect-first.mjs";
import {lookupEspnFinal} from "./espn-fast-final.mjs";
import {officialKLeagueId,lookupOfficialKLeagueFinal} from "./kleague-official-final.mjs";
import {isJleagueJ2,lookupJleagueJ2Final} from "./jleague-j2-final.mjs";
import {hasAuditedJleagueCupFixture,lookupOfficialJleagueCupFinal} from "./jleague-cup-final.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {readFileSync,writeFileSync} from "node:fs";
import {gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {recoverCups} from "./official-cup-recovery.mjs";
import {recoverCross} from "./official-cross-recovery.mjs";
const D=86400000,M=60000,F=Number.isFinite;
const sha=s=>createHash("sha256").update(s).digest("hex");
const numeric=x=>typeof x==="number"&&Number.isInteger(x)&&x>=0&&x<=30?x:typeof x==="string"&&/^\d{1,2}$/.test(x)&&Number(x)<=30?Number(x):null;
export function regulationSummary(p,r,identity,now){
 const league=directLeague(r),h=p?.header,c=h?.competitions?.[0];
 if(r.sport!=="축구"||!identity||identity.scope!=="축구:"+league||String(h?.id)!==identity.id||h?.competitions?.length!==1||!F(Date.parse(c?.date))||Math.abs(Date.parse(c.date)-r.startMs)>120*M||now<r.startMs+150*M||!c.status?.type?.completed||!/PEN|EXTRA|AET|(?:^|_)ET(?:_|$)/i.test(c.status.type.name??""))return null;
 const cs=c.competitors;
 if(!Array.isArray(cs)||cs.length!==2||new Set(cs.map(x=>x.homeAway)).size!==2||!cs.every(x=>["home","away"].includes(x.homeAway)&&/^\d+$/.test(String(x.team?.id))&&[x.team?.displayName,x.team?.shortDisplayName].some(n=>same(r[x.homeAway],n,league,x.team.id))))return null;
 const sums={};
 for(const x of cs){
  const lines=x.linescores;
  if(!Array.isArray(lines))return null;
  const a=[1,2].map(period=>lines.filter(y=>Number(y.period)===period));
  if(a.some(g=>g.length!==1))return null;
  const n=a.map(g=>numeric(g[0].value??g[0].displayValue));
  if(n.some(v=>v===null)||n[0]+n[1]>30)return null;
  sums[x.homeAway]=n[0]+n[1];
 }
 return {ok:true,finalConfirmed:true,source:"ESPN",gameId:identity.id,sourceEvidence:"ESPN_EXPLICIT_REGULATION_PERIODS_FINAL",result:{homeScore:sums.home,awayScore:sums.away}};
}
function counts(s,t){const a=identityAudit(s.records,t);return {rows:s.records.length,verified:s.records.filter(r=>r.verdict==="VERIFIED").length,strict:s.records.filter(r=>!a.blocked.has(r.key)&&finalProof(r,t)).length,missing:a.summary.withoutSourceId,overdue:s.records.filter(r=>r.verdict!=="VERIFIED"&&r.startMs<=t-D).length,quarantine:a.blocked.size};}
export function safeApply(state,proposals,at){
 const initial=identityAudit(state.records,at),byKey=new Map(state.records.map(r=>[r.key,r])),staged=new Map(),changes=[];
 let next=state;
 for(const p of proposals){
  const r=byKey.get(p.key);if(!r||initial.blocked.has(r.key)||!p.identity||staged.has(p.key))continue;
  // Verified evidence stays immutable. Identity-only recovery is allowed for exact matches.
  // New competition aliases cannot supply pending identity under the older live code:
  // only stage a verified final for that competition until the new code is approved.
  // The approved production code now recognizes this competition scope.
  const attempt=applyIdentityAndFinalPlan(next,[p],at,mergeProviderFinal),a=identityAudit(attempt.state.records,at);
  if([...a.blocked].some(k=>!initial.blocked.has(k)))continue;
  const old=next.records.find(x=>x.key===p.key),after=attempt.state.records.find(x=>x.key===p.key);
  if(JSON.stringify(old)!==JSON.stringify(after)){next=attempt.state;staged.set(p.key,true);changes.push({key:p.key,league:r.league,home:r.home,away:r.away,source:"ESPN",gameId:p.identity.id,newIdentity:!retainedIdentity(old,at).length&&!!retainedIdentity(after,at).length,newFinal:old.verdict!=="VERIFIED"&&after.verdict==="VERIFIED",score:after.final??null});}
 }
 return {state:next,changes};
}
export async function recover(state,now,{fetchFn=fetch,maxGroups=90}={}){
 const before=counts(state,now),initial=identityAudit(state.records,now),eligible=state.records.filter(r=>!initial.blocked.has(r.key)&&(r.verdict==="PENDING"||!retainedIdentity(r,now).length)&&F(r.startMs)&&r.startMs>=now-42*D&&r.startMs<=now+3*D);
 const wanted=new Set(eligible.map(r=>r.key));
 // Discovery-only shadow. Never changes the actual verdict of a verified row.
 const shadow={...state,records:state.records.map(r=>wanted.has(r.key)?{...r,verdict:"PENDING"}:r)};
 const direct=await auditDirect(shadow,now,{maxGroups,fetchFn}),proposals=direct.proposals.filter(p=>wanted.has(p.key)),summaryReasons={};let queries=0;
 for(const p of proposals.filter(p=>!p.final?.ok&&p.identity&&eligible.some(r=>r.key===p.key&&r.verdict==="PENDING"&&now>=r.startMs+150*M)).slice(0,12)){
  const r=eligible.find(x=>x.key===p.key);
  if(r.verdict!=="PENDING"||now<r.startMs+150*M)continue;
  try{queries++;const url="https://site.api.espn.com/apis/site/v2/sports/soccer/"+directLeague(r)+"/summary?event="+encodeURIComponent(p.identity.id),res=await fetchFn(url,{signal:AbortSignal.timeout(10000),cache:"no-store"});const q=res.ok?regulationSummary(await res.json(),r,p.identity,now):null;if(q)p.final=q;else summaryReasons[p.key]=res.ok?"REGULATION_PERIODS_UNCONFIRMED":"HTTP_"+res.status;}catch(e){summaryReasons[p.key]="SUMMARY_UNAVAILABLE";}
 }
 let {state:next,changes}=safeApply(state,proposals,now);
 const cache=new Map(),fallback=[];
 for(const r of next.records.filter(r=>wanted.has(r.key)&&r.verdict==="PENDING"&&r.startMs+240*M<=now&&!initial.blocked.has(r.key)).slice(0,45)){
  let p=null;
  try{
   if(officialKLeagueId(r))p=await lookupOfficialKLeagueFinal(r,{now,cache,fetchFn});
   else if(isJleagueJ2(r))p=await lookupJleagueJ2Final(r,{now,cache,fetchFn});
   else if(hasAuditedJleagueCupFixture(r))p=await lookupOfficialJleagueCupFinal(r,{now,cache,fetchFn});
   else if(r.sport==="야구")p=await lookupEspnFinal(r,{now,cache,fetchFn,base:"https://wisetoto-analyzer.vercel.app"});
  }catch(e){p={ok:false,waitReason:"SOURCE_UNAVAILABLE"};}
  if(!p)continue;
  fallback.push({key:r.key,reason:p.ok?"FINAL":p.waitReason});
  if(!p.ok||!p.finalConfirmed||!p.gameId||!p.sourceEvidence)continue;
  const candidate=mergeProviderFinal(next,r.key,p,now),a=identityAudit(candidate.records,now),z=candidate.records.find(x=>x.key===r.key);
  if(!finalProof(z,now)||[...a.blocked].some(k=>!initial.blocked.has(k)))continue;
  next=candidate;changes.push({key:r.key,league:r.league,home:r.home,away:r.away,source:p.source,gameId:p.gameId,newIdentity:!retainedIdentity(r,now).length&&!!retainedIdentity(z,now).length,newFinal:true,score:z.final});
 }
 const cups=await recoverCups(next,now,{fetchFn});next=cups.state;changes.push(...cups.changes);
 const cross=await recoverCross(next,now,{fetchFn});next=cross.state;changes.push(...cross.changes);
 const byKey=new Map(state.records.map(r=>[r.key,r]));
 if(next.records.length!==state.records.length||next.records.some(r=>{const p=byKey.get(r.key);if(!p)return true;for(const k of ["fixtureId","startMs","home","away","league","odds","latestOdds","lineup","pregameCapturedAt","firstSeenAt"])if(JSON.stringify(p[k])!==JSON.stringify(r[k]))return true;if(p.verdict==="VERIFIED")for(const k of ["verdict","final","verifiedAt","resultSource","finalProviderGameId","finalEvidence"])if(JSON.stringify(p[k])!==JSON.stringify(r[k]))return true;return false;}))throw Error("IMMUTABILITY");
 const after=counts(next,now);
 if(after.verified<before.verified||after.strict<before.strict||after.missing>before.missing||after.quarantine>before.quarantine)throw Error("REGRESSION");
 return {state:next,report:{at:new Date(now).toISOString(),before,after,changes,attempted:direct.attempted.length,requests:direct.sources.length,errors:direct.errors,reasons:direct.reasons,summaryQueries:queries,summaryReasons,fallback,cupAudit:cups.audit,crossAudit:cross.audit,diagnostics:direct.diagnostics.filter(d=>wanted.has(d.key)).map(d=>({key:d.key,league:d.league,home:d.home,away:d.away,reason:d.reason,oneSide:d.oneSide,bothOutside:d.bothOutside,nearCount:d.nearCount})),officialPredictionsChanged:false,backfilledLocks:0}};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const raw=readFileSync(process.argv[2]),s=JSON.parse(raw),now=Date.now();
 if(s.schema!=="wisetoto-collect-first-v1"||!Array.isArray(s.records)||new Set(s.records.map(r=>r.key)).size!==s.records.length)throw Error("SCHEMA_OR_DUPLICATE");
 const {state,report}=await recover(s,now),out=process.argv[3];
 writeFileSync(out+"/report.json",JSON.stringify({...report,inputSha256:sha(raw)},null,2));
 if(report.changes.length){writeFileSync(out+"/collect-first-state.json.gz",gzipSync(JSON.stringify(state)+"\n"));writeFileSync(out+"/collect-first-public.json",JSON.stringify(projection(state,now))+"\n");}
 console.log("RECOVERY_REVIEW "+JSON.stringify({...report,diagnostics:report.diagnostics.slice(0,30),inputSha256:sha(raw)}));
}
