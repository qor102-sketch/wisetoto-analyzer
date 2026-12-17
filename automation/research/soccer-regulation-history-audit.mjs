// Read-only audit of stored soccer results; never edits a result or a frozen pick.
import {identityAudit,retainedIdentity,directLeague,same} from "./fixture-integrity.mjs";
import {soccerRegulationProof} from "../../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs";
const M=60000,F=Number.isFinite;
const valid=v=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=30?v:typeof v==="string"&&/^\d{1,2}$/.test(v)&&Number(v)<=30?Number(v):null;
const count=(o,k)=>o[k]=(o[k]??0)+1;
const cup=r=>/컵|cup|챔피언스|유로파|플레이오프|월드컵|코파|포스트시즌|knockout|pokal|playoff/i.test(r.league??"");
const explicit=r=>/EXPLICIT_REGULATION|REGULATION_FINAL|EXACT_FT|EXPLICIT_REGULATION_FT|EXPLICIT_REGULATION_SCORE/.test(r.finalEvidence??"");
export function inspectSummary(p,r,i,at){
 const league=directLeague(r),h=p?.header,c=h?.competitions?.[0],st=c?.status?.type;
 if(!league||i.scope!=="축구:"+league||String(h?.id)!==i.id||h?.competitions?.length!==1||String(c.id??h.id)!==i.id||!F(Date.parse(c.date))||Math.abs(Date.parse(c.date)-r.startMs)>120*M||at<r.startMs+150*M)return {status:"IDENTITY_UNCONFIRMED"};
 const slug=h.league?.slug??h.leagues?.[0]?.slug;
 if(slug&&slug!==league)return {status:"LEAGUE_MISMATCH"};
 const cs=c.competitors;
 if(!Array.isArray(cs)||cs.length!==2||new Set(cs.map(x=>x.homeAway)).size!==2||new Set(cs.map(x=>String(x.team?.id))).size!==2||!cs.every(x=>["home","away"].includes(x.homeAway)&&/^\d+$/.test(String(x.team?.id??""))&&[x.team?.displayName,x.team?.shortDisplayName].some(n=>same(r[x.homeAway],n,league,x.team.id))))return {status:"TEAM_MISMATCH"};
 const status=[st?.name,st?.description,st?.detail,st?.shortDetail].join(" ").toUpperCase();
 if(st?.completed!==true||/CANCEL|POSTPON|SUSPEND|ABANDON|FORFEIT|WALKOVER|AWARD/.test(status))return {status:"FINAL_UNCONFIRMED"};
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
 if(extra&&(!both(sums)||sums.home!==sums.away))return {status:"REGULATION_UNCONFIRMED",extra:true};
 if(!extra&&(!["STATUS_FULL_TIME","STATUS_FINAL"].includes(st?.name)||!both(totals)||st.name==="STATUS_FINAL"&&!both(sums)))return {status:"REGULATION_UNCONFIRMED",extra:false};
 if(!extra&&both(sums)&&["home","away"].some(s=>sums[s]!==totals[s]))return {status:"SCORE_CONFLICT",extra:false};
 if(extra&&["home","away"].some(s=>totals[s]!==null&&totals[s]<sums[s]))return {status:"SCORE_CONFLICT",extra:true};
 const q=extra?sums:totals,regulation={homeScore:q.home,awayScore:q.away};
 const stored=r.final,matching=stored?.homeScore===q.home&&stored?.awayScore===q.away;
 const side=(h,a)=>h>a?"win":h<a?"lose":"draw";
 return {status:matching?"MATCH":"MISMATCH",extra,regulation,stored,changedOutcome:!matching&&side(stored?.homeScore,stored?.awayScore)!==side(q.home,q.away)};
}
export async function auditRegulation(ledger,research,at,{fetchFn=fetch,limit=24}={}){
 const soccer=ledger.records.filter(r=>r.sport==="축구"),verified=soccer.filter(r=>r.verdict==="VERIFIED"),identity=identityAudit(ledger.records,at),bySource={},byEvidence={},risk={},pending={},researchTruthMismatch=[];
 const fixtures=Object.values(research.fixtures??{}),map=new Map(fixtures.map(r=>[r.id,r]));
 for(const r of verified){
  count(bySource,r.resultSource??"UNKNOWN");count(byEvidence,r.finalEvidence??"MISSING");
  count(risk,explicit(r)?"EXPLICIT_REGULATION_EVIDENCE":cup(r)?"CUP_REGULATION_REVIEW":"LEGACY_BASIS_UNPROVEN");
  const t=map.get(r.key)?.truth;
  if(t?.winner&&valid(r.final?.homeScore)!==null&&valid(r.final?.awayScore)!==null){const actual=r.final.homeScore>r.final.awayScore?"win":r.final.homeScore<r.final.awayScore?"lose":"draw";if(t.winner!==actual)researchTruthMismatch.push({key:r.key,truth:t.winner,ledger:actual});}
 }
 for(const r of soccer.filter(r=>r.verdict==="PENDING"))count(pending,r.checkReason??"UNKNOWN");
 const eligible=verified.filter(r=>cup(r)&&!explicit(r)&&directLeague(r)&&!identity.blocked.has(r.key)).map(r=>({r,ids:retainedIdentity(r,at).filter(i=>i.provider==="ESPN"&&i.scope==="축구:"+directLeague(r))})).filter(x=>x.ids.length===1).sort((a,b)=>b.r.startMs-a.r.startMs||a.r.key.localeCompare(b.r.key));
 const picked=eligible.slice(0,Math.max(0,Math.min(24,Number.isInteger(limit)?limit:0))),samples=[];
 for(let k=0;k<picked.length;k+=4)await Promise.all(picked.slice(k,k+4).map(async({r,ids:[i]})=>{
  let q;try{const res=await fetchFn("https://site.api.espn.com/apis/site/v2/sports/soccer/"+directLeague(r)+"/summary?event="+encodeURIComponent(i.id),{cache:"no-store",signal:AbortSignal.timeout(10000)});q=res.ok?inspectSummary(await res.json(),r,i,at):{status:"HTTP_"+res.status};}catch{q={status:"SOURCE_UNAVAILABLE"};}
  samples.push({key:r.key,league:r.league,home:r.home,away:r.away,gameId:i.id,...q});
 }));
 samples.sort((a,b)=>a.key.localeCompare(b.key));const summary={};for(const q of samples)count(summary,q.status);
 return {at:new Date(at).toISOString(),activeRows:ledger.records.length,soccer:soccer.length,verified:verified.length,pending:soccer.length-verified.length,bySource,byEvidence,risk,pendingReasons:pending,researchTruthMismatch,cupCandidatesWithUniqueEspnId:eligible.length,queried:samples.length,summary,samples,actualLedgerWrites:0,officialChanged:false,existingLocksChanged:false,trainingChanged:false,fullExternalVerification:false};
}
