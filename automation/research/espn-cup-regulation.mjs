// Supported cups: direct, retained independent ESPN ID and explicit regulation proof.
import {espnLeague} from "./espn-fast-final.mjs";
import {identityAudit,retainedIdentity,same} from "./fixture-integrity.mjs";
const M=60000,F=Number.isFinite;
const cups=new Set(["ita.coppa_italia","fifa.intercontinental_cup","fra.coupe_de_france"]);
export const isRegulationCup=r=>r?.sport==="축구"&&cups.has(espnLeague(r));
const fail=(waitReason,attempted=true)=>({ok:false,waitReason,attempted});
const numeric=x=>typeof x==="number"&&Number.isInteger(x)&&x>=0&&x<=30?x:typeof x==="string"&&/^\d{1,2}$/.test(x)&&Number(x)<=30?Number(x):null;
const id=x=>/^\d+$/.test(String(x??""))&&Number(x)>0;
export function parseCupSummary(p,r,identity,now){
 const league=espnLeague(r),h=p?.header,c=h?.competitions?.[0],type=c?.status?.type;
 if(!isRegulationCup(r)||!identity||identity.provider!=="ESPN"||identity.scope!=="축구:"+league||!id(identity.id)||String(h?.id)!==identity.id||h?.competitions?.length!==1||String(c.id??h.id)!==identity.id)return fail("ESPN_CUP_EVENT_ID_MISMATCH");
 if(!F(r.startMs)||!F(identity.observedAt)||identity.observedAt>now||!F(Date.parse(c.date))||Math.abs(Date.parse(c.date)-r.startMs)>120*M)return fail("ESPN_CUP_KICKOFF_MISMATCH");
 const slug=h.league?.slug??h.leagues?.[0]?.slug;
 if(slug&&slug!==league)return fail("ESPN_CUP_LEAGUE_MISMATCH");
 if(now<r.startMs+150*M||type?.completed!==true)return fail("ESPN_CUP_FINAL_STATUS_UNCONFIRMED");
 const cs=c.competitors;
 if(!Array.isArray(cs)||cs.length!==2||new Set(cs.map(x=>x.homeAway)).size!==2||new Set(cs.map(x=>String(x.team?.id))).size!==2||!cs.every(x=>["home","away"].includes(x.homeAway)&&id(x.team?.id)&&[x.team?.displayName,x.team?.shortDisplayName].some(n=>same(r[x.homeAway],n,league,x.team.id))))return fail("ESPN_CUP_TEAM_IDENTITY_UNCONFIRMED");
 const name=String(type.name??"").toUpperCase(),status=[name,type.description,type.detail,type.shortDetail].join(" ").toUpperCase();
 if(/CANCEL|POSTPON|SUSPEND|ABANDON|FORFEIT|AWARD|WALKOVER/.test(status))return fail("ESPN_CUP_FINAL_STATUS_UNCONFIRMED");
 const extra=/PEN|SHOOT.?OUT|EXTRA|(?:^|[ _])ET(?:[ _]|$)|AET|(?:^|[ _])PK(?:[ _]|$)/.test(status)||cs.some(x=>Array.isArray(x.linescores)&&x.linescores.some(y=>Number(y.period)>2)||numeric(x.shootoutScore)>0);
 if(!extra&&!["STATUS_FULL_TIME","STATUS_FINAL"].includes(name))return fail("ESPN_CUP_FINAL_STATUS_UNCONFIRMED");
 if(extra&&!/FINAL|FULL.?TIME|PEN|EXTRA|AET|SHOOT/.test(status))return fail("ESPN_CUP_FINAL_STATUS_UNCONFIRMED");
 const totals={},periods={};
 for(const x of cs){
  totals[x.homeAway]=numeric(x.score?.value??x.score);
  const lines=x.linescores;
  if(!Array.isArray(lines))continue;
  const groups=[1,2].map(period=>lines.filter(y=>Number(y.period)===period));
  if(groups.some(g=>g.length!==1))continue;
  const values=groups.map(g=>numeric(g[0].value??g[0].displayValue));
  if(values.every(v=>v!==null)&&values[0]+values[1]<=30)periods[x.homeAway]=values[0]+values[1];
 }
 const explicit=["home","away"].every(s=>Number.isInteger(periods[s]));
 if(extra&&(!explicit||periods.home!==periods.away))return fail("ESPN_CUP_REGULATION_SCORE_UNCONFIRMED");
 if(!extra&&name==="STATUS_FINAL"&&!explicit)return fail("ESPN_CUP_REGULATION_SCORE_UNCONFIRMED");
 if(!extra&&(!["home","away"].every(s=>Number.isInteger(totals[s]))||explicit&&["home","away"].some(s=>totals[s]!==periods[s])))return fail("ESPN_CUP_FINAL_SCORE_CONFLICT");
 if(extra&&["home","away"].some(s=>totals[s]!==null&&totals[s]<periods[s]))return fail("ESPN_CUP_FINAL_SCORE_CONFLICT");
 const result=extra?periods:totals;
 return {ok:true,attempted:true,finalConfirmed:true,source:"ESPN",gameId:identity.id,sourceEvidence:extra?"ESPN_EXPLICIT_REGULATION_PERIODS_FINAL":"ESPN_CUP_SUMMARY_REGULATION_FINAL",result:{homeScore:result.home,awayScore:result.away}};
}
export async function lookupCupFinal(r,rows,now=Date.now(),{fetchFn=fetch}={}){
 if(!isRegulationCup(r)||r.verdict!=="PENDING"||!F(now)||now<r.startMs+150*M)return fail("ESPN_CUP_NOT_DUE",false);
 if(identityAudit(rows,now).blocked.has(r.key))return fail("ESPN_CUP_IDENTITY_COLLISION",false);
 const league=espnLeague(r),identities=retainedIdentity(r,now).filter(p=>p.provider==="ESPN"&&p.scope==="축구:"+league);
 if(identities.length!==1)return fail("ESPN_CUP_INDEPENDENT_ID_UNCONFIRMED",false);
 try{
  const res=await fetchFn("https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/summary?event="+encodeURIComponent(identities[0].id),{cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!res.ok)return fail("ESPN_CUP_HTTP_"+res.status);
  return parseCupSummary(await res.json(),r,identities[0],now);
 }catch(e){return fail("ESPN_CUP_SUMMARY_UNAVAILABLE");}
}

