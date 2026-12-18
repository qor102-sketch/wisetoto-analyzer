// Read-only audit of stored soccer results; never edits a result or a frozen pick.
import {identityAudit,retainedIdentity,directLeague,same} from "./fixture-integrity.mjs";
import {fixtureKey} from "./collect-first.mjs";
const M=60000,F=Number.isFinite;
const valid=v=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=30?v:typeof v==="string"&&/^\d{1,2}$/.test(v)&&Number(v)<=30?Number(v):null;
const count=(o,k)=>o[k]=(o[k]??0)+1;
const cup=r=>/컵|cup|챔피언스|유로파|컨퍼런스|콘퍼런스|conference|네이션스|nations|메이저리그사커|\bmls\b|플레이오프|월드컵|코파|포스트시즌|knockout|pokal|playoff/i.test(r.league??"");
const explicit=r=>/EXPLICIT_REGULATION|REGULATION_FINAL|EXACT_FT|EXPLICIT_REGULATION_FT|EXPLICIT_REGULATION_SCORE|90MIN_FINAL/.test(r.finalEvidence??"");
export const regulationRisk=r=>explicit(r)?"EXPLICIT_REGULATION_EVIDENCE":cup(r)?"CUP_REGULATION_REVIEW":"LEGACY_BASIS_UNPROVEN";
export function inspectSummary(p,r,i,at){
 const league=directLeague(r),h=p?.header,c=h?.competitions?.[0],st=c?.status?.type;
 if(!league||i.provider!=="ESPN"||!/^\d+$/.test(i.id)||!F(i.observedAt)||i.observedAt>at||i.scope!=="축구:"+league||String(h?.id)!==i.id||h?.competitions?.length!==1||String(c.id??h.id)!==i.id||!F(Date.parse(c.date))||Math.abs(Date.parse(c.date)-r.startMs)>120*M||at<r.startMs+150*M||(F(i.sourceKickoffAt)&&Math.abs(i.sourceKickoffAt-Date.parse(c.date))>120*M))return {status:"IDENTITY_UNCONFIRMED"};
 const slug=h.league?.slug??h.leagues?.[0]?.slug;
 if(slug&&slug!==league)return {status:"LEAGUE_MISMATCH"};
 const cs=c.competitors;
 if(!Array.isArray(cs)||cs.length!==2||new Set(cs.map(x=>x.homeAway)).size!==2||new Set(cs.map(x=>String(x.team?.id))).size!==2||!cs.every(x=>["home","away"].includes(x.homeAway)&&/^\d+$/.test(String(x.team?.id??""))&&[x.team?.displayName,x.team?.shortDisplayName].some(n=>same(r[x.homeAway],n,league,x.team.id))))return {status:"TEAM_MISMATCH"};
 const status=[st?.name,st?.description,st?.detail,st?.shortDetail].join(" ").toUpperCase();
 if(st?.completed!==true||!/(?:FINAL|FULL_TIME|FULL TIME|FT|AET|PENALTIES)/.test(status)||/CANCEL|POSTPON|SUSPEND|ABANDON|FORFEIT|WALKOVER|AWARD/.test(status))return {status:"FINAL_UNCONFIRMED"};
 const extra=/PEN|SHOOT.?OUT|EXTRA|(?:^|[ _])ET(?:[ _]|$)|AET|(?:^|[ _])PK(?:[ _]|$)/.test(status)||cs.some(x=>Number(x.shootoutScore)>0||Array.isArray(x.linescores)&&x.linescores.some(y=>Number(y.period)>2));
 const sums={},totals={};
 for(const x of cs){
  totals[x.homeAway]=valid(x.score?.value??x.score);
  const l=x.linescores;
  if(!Array.isArray(l))continue;
  const g=[1,2].map(n=>l.filter(y=>Number(y.period)===n));
  if(g.some(a=>a.length!==1))continue;
  const v=g.map(a=>valid(a[0].value??a[0].displayValue));
  if(v.every(x=>x!==null)&&v[0]+v[1]<=30)sums[x.homeAway]=v[0]+v[1];
 }
 const both=o=>["home","away"].every(s=>Number.isInteger(o[s]));
 if(extra&&(!both(sums)||sums.home!==sums.away||!both(totals)))return {status:"REGULATION_UNCONFIRMED",extra:true};
 if(!extra&&(!["STATUS_FULL_TIME","STATUS_FINAL"].includes(st?.name)||!both(totals)||st.name==="STATUS_FINAL"&&!both(sums)))return {status:"REGULATION_UNCONFIRMED",extra:false};
 if(!extra&&both(sums)&&["home","away"].some(s=>sums[s]!==totals[s]))return {status:"SCORE_CONFLICT",extra:false};
 if(extra&&["home","away"].some(s=>totals[s]!==null&&totals[s]<sums[s]))return {status:"SCORE_CONFLICT",extra:true};
 const q=extra?sums:totals,regulation={homeScore:q.home,awayScore:q.away};
 const stored=r.final;if(!both({home:valid(stored?.homeScore),away:valid(stored?.awayScore)}))return {status:"STORED_SCORE_INVALID",extra,regulation};const matching=stored?.homeScore===q.home&&stored?.awayScore===q.away;
 const side=(h,a)=>h>a?"win":h<a?"lose":"draw";
 return {status:matching?"MATCH":"MISMATCH",extra,regulation,stored,changedOutcome:!matching&&side(stored?.homeScore,stored?.awayScore)!==side(q.home,q.away)};
}
const canonical=r=>fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs});
const side=(h,a)=>h>a?"win":h<a?"lose":"draw";
const evaluationFields=["truth","unifiedEvaluation","poisson120Evaluation","modelLongLeadEvaluation","marketDrawEvaluation"];
export async function auditRegulation(ledger,research,at,{fetchFn=fetch,limit=450,batchSize=4,pauseMs=250,deadlineMs=480000,clock=Date.now,sleepFn=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const soccer=ledger.records.filter(r=>r.sport==="축구"),verified=soccer.filter(r=>r.verdict==="VERIFIED"),identity=identityAudit(ledger.records,at),bySource={},byEvidence={},risk={},pending={},researchTruthMismatch=[],researchJoin={},researchEvaluation={},ineligibleReasons={},byLeague={},eligible=[];
 const fixtures=Object.values(research.fixtures??{}),map=new Map(),ledgerKeys=new Map();
 for(const f of fixtures){const k=canonical(f);if(k)map.set(k,[...(map.get(k)??[]),f]);}
 for(const r of soccer){const k=canonical(r);if(k)ledgerKeys.set(k,(ledgerKeys.get(k)??0)+1);}
 for(const r of verified){
  count(bySource,r.resultSource??"UNKNOWN");count(byEvidence,r.finalEvidence??"MISSING");
  const category=regulationRisk(r);
  count(risk,category);const league=byLeague[r.league]??={verified:0,explicit:0,risk:0,eligible:0,queried:0,status:{}};league.verified++;
  const k=canonical(r),matches=map.get(k)??[];
  if(!k||ledgerKeys.get(k)!==1||matches.length>1)count(researchJoin,"AMBIGUOUS_OR_INVALID");
  else if(!matches.length)count(researchJoin,"NOT_FOUND");
  else if(matches[0].league!==r.league)count(researchJoin,"LEAGUE_MISMATCH");
  else{
   count(researchJoin,"MATCHED");const f=matches[0],h=valid(r.final?.homeScore),a=valid(r.final?.awayScore);
   for(const field of evaluationFields){const ev=f[field];if(!ev||field!=="truth"&&ev.status!=="VERIFIED"||h===null||a===null)continue;
    const outcome=ev.winner??ev.y;if(!["win","lose","draw"].includes(outcome)||ev.winner!=null&&ev.y!=null&&ev.winner!==ev.y){count(researchJoin,"EVALUATION_OUTCOME_UNCONFIRMED");continue;}
    const actual=side(h,a),record=researchEvaluation[field]??={checked:0,mismatch:0};record.checked++;
    if(outcome!==actual){record.mismatch++;researchTruthMismatch.push({key:r.key,field,truth:outcome,ledger:actual});}
   }
  }
  if(category==="EXPLICIT_REGULATION_EVIDENCE"){league.explicit++;continue;}
  if(category!=="CUP_REGULATION_REVIEW")continue;league.risk++;
  const direct=directLeague(r);if(identity.blocked.has(r.key)){count(ineligibleReasons,"IDENTITY_CONFLICT");continue;}
  if(!direct){count(ineligibleReasons,"UNSUPPORTED_LEAGUE");continue;}
  const ids=retainedIdentity(r,at).filter(i=>i.provider==="ESPN"&&i.scope==="축구:"+direct);
  if(ids.length!==1){count(ineligibleReasons,ids.length?"AMBIGUOUS_ID":"MISSING_ID");continue;}
  eligible.push({r,ids});league.eligible++;
 }
 for(const r of soccer.filter(r=>r.verdict==="PENDING"))count(pending,r.checkReason??"UNKNOWN");
 eligible.sort((a,b)=>b.r.startMs-a.r.startMs||a.r.key.localeCompare(b.r.key));
 const picked=eligible.slice(0,Math.max(0,Math.min(450,Number.isInteger(limit)?limit:0))),samples=[],start=clock(),batch=Math.max(1,Math.min(4,Math.trunc(batchSize)||1));let haltReason=null;
 for(let k=0;k<picked.length;k+=batch){
  if(clock()-start>=deadlineMs){haltReason="DEADLINE";break;}
  const group=await Promise.all(picked.slice(k,k+batch).map(async({r,ids:[i]})=>{
   let q;try{const res=await fetchFn("https://site.api.espn.com/apis/site/v2/sports/soccer/"+directLeague(r)+"/summary?event="+encodeURIComponent(i.id),{cache:"no-store",signal:AbortSignal.timeout(10000)});q=res.ok?inspectSummary(await res.json(),r,i,at):{status:"HTTP_"+res.status};}catch{q={status:"SOURCE_UNAVAILABLE"};}
   return {key:r.key,league:r.league,home:r.home,away:r.away,gameId:i.id,...q};
  }));
  samples.push(...group);
  if(group.some(q=>["HTTP_429","HTTP_403"].includes(q.status))){haltReason="SOURCE_THROTTLED_OR_DENIED";break;}
  if(k+batch<picked.length&&pauseMs>0)await sleepFn(pauseMs);
 }
 samples.sort((a,b)=>a.key.localeCompare(b.key));const summary={};for(const q of samples){count(summary,q.status);byLeague[q.league].queried++;count(byLeague[q.league].status,q.status);}
 return {at:new Date(at).toISOString(),activeRows:ledger.records.length,soccer:soccer.length,verified:verified.length,pending:soccer.length-verified.length,bySource,byEvidence,risk,pendingReasons:pending,researchJoin,researchEvaluation,researchTruthMismatch,byLeague,ineligibleReasons,cupCandidatesWithUniqueEspnId:eligible.length,queried:samples.length,unqueriedEligible:eligible.length-samples.length,haltReason,summary,samples,actualLedgerWrites:0,officialChanged:false,existingLocksChanged:false,trainingChanged:false,fullExternalVerification:false};
}
