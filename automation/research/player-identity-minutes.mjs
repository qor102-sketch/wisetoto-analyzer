// Read-only, bounded player data research; never changes locked predictions.
import {retainedIdentity,identityAudit} from "./fixture-integrity.mjs";
import {finalProof} from "./poisson120-prospective.mjs";
import {lineupProof} from "./venue-player-audit.mjs";
const D=86400000,M=60000,F=Number.isFinite;
const leagues={"프랑스 리그1":"fra.1","잉글랜드 프리미어리그":"eng.1","스페인 라리가":"esp.1","이탈리아 세리에A":"ita.1","독일 분데스리가":"ger.1","네덜란드 에레디비시":"ned.1","포르투갈 프리메이라리가":"por.1"};
const norm=s=>String(s??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
const id=x=>/^\d+$/.test(String(x??""));
const num=x=>typeof x==="number"&&F(x)?x:typeof x==="string"&&/^\d+(\.\d+)?$/.test(x)?Number(x):null;
const stat=(stats,names)=>{const x=stats?.find?.(s=>names.includes(String(s.name??s.abbreviation??"").toLowerCase()));const v=num(x?.value??x?.displayValue);return v!==null&&v>=0?v:null;};
// Provider clock labels are not exact elapsed time. Never label a 90-minute proxy as actual minutes.
export function clockMinute(v){const m=String(v??"").trim().match(/^(\d{1,3})(?:\+(\d{1,2}))?['’]?$/);if(!m)return null;const n=Number(m[1])+Number(m[2]??0);return n<=130?n:null;}
export function substitutionEvidence(x){
 const flag=v=>typeof v==="boolean"?v:typeof v?.didSub==="boolean"?v.didSub:null;
 const a=flag(x.subbedIn),b=flag(x.subbedOut);
 const plays=(Array.isArray(x.plays)?x.plays:[]).filter(p=>p.substitution===true).map(p=>clockMinute(p.clock?.displayValue)).filter(F);
 const direct=v=>clockMinute(v?.clock?.displayValue),inClock=direct(x.subbedIn),outClock=direct(x.subbedOut);
 let enter=a===true?inClock:null,exit=b===true?outClock:null;
 if(a===true&&b===false&&enter===null&&plays.length===1)enter=plays[0];
 if(b===true&&a===false&&exit===null&&plays.length===1)exit=plays[0];
 if(a===true&&b===true&&plays.length===2&&plays[0]<=plays[1]){enter??=plays[0];exit??=plays[1];}
 if(x.starter===true&&a===true||enter!==null&&exit!==null&&exit<enter)return {enter:null,exit:null,regulationMinutesProxy:null};
 const red=stat(x.stats,["redcards"]),appeared=stat(x.stats,["appearances"]);
 let proxy=null;
 // Explicit substitution flags and participation; red cards must be known zero.
 if(red===0&&a!==null&&b!==null&&appeared===1&&(x.starter===true||a===true)){
  const start=x.starter===true?0:enter,end=b===true?exit:90;
  if(start!==null&&end!==null&&end>=start)proxy=Math.max(0,Math.min(90,end)-Math.min(90,start));
 }
 return {enter,exit,regulationMinutesProxy:proxy};
}
export function parseSummary(p,r,observedAt){
 const league=leagues[r.league],event=String(r.finalProviderGameId??"");
 if(!league||!id(event)||!F(observedAt)||!finalProof(r,observedAt)||r.resultSource!=="ESPN")return {reason:"FINAL_UNCONFIRMED"};
 const xi=lineupProof(r,observedAt);
 if(!xi)return {reason:"INDEPENDENT_XI_UNCONFIRMED"};
 const h=p?.header,match=h?.competitions?.[0],teams=match?.competitors;
 if(String(h?.id)!==event||h?.competitions?.length!==1||!Array.isArray(teams)||teams.length!==2||new Set(teams.map(x=>x.homeAway)).size!==2||!teams.every(x=>["home","away"].includes(x.homeAway)&&id(x.team?.id))||Math.abs(Date.parse(match.date)-r.startMs)>120*M||!F(Date.parse(match.date))||match.status?.type?.completed!==true||!["STATUS_FULL_TIME","STATUS_FINAL"].includes(match.status?.type?.name))return {reason:"EVENT_UNCONFIRMED"};
 const leagueSlug=h?.league?.slug??h?.leagues?.[0]?.slug;
 if(leagueSlug&&leagueSlug!==league)return {reason:"LEAGUE_MISMATCH"};
 if(!teams.every(x=>num(x.score?.value??x.score)===(x.homeAway==="home"?r.final.homeScore:r.final.awayScore)))return {reason:"SCORE_MISMATCH"};
 const rosters=p.rosters;if(!Array.isArray(rosters)||rosters.length!==2)return {reason:"ROSTERS_MISSING"};
 const output=[],seen=new Set();
 for(const team of teams){
  const side=team.homeAway,g=rosters.filter(x=>String(x.team?.id)===String(team.team.id));if(g.length!==1||!Array.isArray(g[0].roster))return {reason:"TEAM_ID_MISMATCH"};
  const starters=g[0].roster.filter(x=>x.starter===true);
  const names=starters.map(x=>norm(x.athlete?.displayName??x.athlete?.fullName));
  if(names.length!==11||new Set(names).size!==11||!xi[side].every(x=>names.includes(x)))return {reason:"STARTER_NAME_MISMATCH"};
  for(const x of g[0].roster){
   const a=x.athlete,playerId=String(a?.id??"");if(!id(playerId)||seen.has(playerId))return {reason:"PLAYER_ID_UNCONFIRMED"};seen.add(playerId);
   const minutes=stat(x.stats,["minutes","minutesplayed","min"]),goals=stat(x.stats,["totalgoals","goals","g"]),assists=stat(x.stats,["goalassists","assists","a"]),shots=stat(x.stats,["totalshots","shots","sh"]),tackles=stat(x.stats,["tackles","totaltackles"]);
   const subs=substitutionEvidence(x),saves=stat(x.stats,["saves"]),goalsConceded=stat(x.stats,["goalsconceded"]),shotsFaced=stat(x.stats,["shotsfaced"]),shotsOnTarget=stat(x.stats,["shotsontarget"]),ownGoals=stat(x.stats,["owngoals"]);
   output.push({playerId,teamId:String(team.team.id),side,starter:x.starter===true,minutes:minutes!==null&&minutes>=0&&minutes<=130?minutes:null,...subs,goals,assists,shots,tackles,saves,goalsConceded,shotsFaced,shotsOnTarget,ownGoals});
  }
 }
 const scoreConsistent=["home","away"].every(side=>{const a=output.filter(p=>p.side===side),b=output.filter(p=>p.side!==side);return a.every(p=>F(p.goals))&&b.every(p=>F(p.ownGoals))&&a.reduce((s,p)=>s+p.goals,0)+b.reduce((s,p)=>s+p.ownGoals,0)===(side==="home"?r.final.homeScore:r.final.awayScore);});
 return {reason:"VERIFIED",event,league,startMs:r.startMs,observedAt,players:output,scoreConsistent,source:"ESPN_SUMMARY_REVIEW_ONLY"};
}
export function priorPlayerFeatures(matches,teamId,t){
 const rows=matches.filter(r=>r.reason==="VERIFIED"&&F(r.observedAt)&&r.observedAt<=t&&r.startMs+2*D<=t&&r.startMs>=t-90*D&&r.players.some(p=>p.teamId===teamId)).sort((a,b)=>b.startMs-a.startMs).slice(0,5);
 if(new Set(rows.map(r=>r.event)).size!==rows.length)return null;
 const m=new Map();for(const r of rows)for(const p of r.players.filter(p=>p.teamId===teamId)){const a=m.get(p.playerId)??{playerId:p.playerId,starts:0,knownMinutes:0,minutes:0,goals:0,assists:0,knownAttackingGames:0,knownTackleGames:0,tackles:0,knownProxyGames:0,proxyMinutes:0,knownShotGames:0,shots:0,knownSaveGames:0,saves:0};a.starts+=Number(p.starter);if(F(p.minutes)){a.knownMinutes++;a.minutes+=p.minutes;}if(r.scoreConsistent&&F(p.goals)&&F(p.assists)){a.knownAttackingGames++;a.goals+=p.goals;a.assists+=p.assists;}if(F(p.regulationMinutesProxy)){a.knownProxyGames++;a.proxyMinutes+=p.regulationMinutesProxy;}if(F(p.shots)){a.knownShotGames++;a.shots+=p.shots;}if(F(p.saves)){a.knownSaveGames++;a.saves+=p.saves;}if(F(p.tackles)){a.knownTackleGames++;a.tackles+=p.tackles;}m.set(p.playerId,a);}
 return {matches:rows.length,players:[...m.values()],notAnInjuryReport:true,observedTimeRequired:true};
}
export async function probe(records,now,{fetchFn=fetch,limit=24}={}){
 const ix=identityAudit(records,now),g=records.filter(r=>r.sport==="축구"&&leagues[r.league]&&r.resultSource==="ESPN"&&r.startMs+2*D<=now&&r.startMs>=now-90*D&&!ix.blocked.has(r.key)&&finalProof(r,now)&&lineupProof(r,now)).sort((a,b)=>b.startMs-a.startMs);
 const seen=new Set(),targets=[...g.filter(r=>leagues[r.league]==="fra.1").slice(0,Math.ceil(limit/2)),...g.filter(r=>leagues[r.league]!=="fra.1").slice(0,Math.floor(limit/2))].filter(r=>{const k=r.finalProviderGameId;if(seen.has(k))return false;seen.add(k);return true;}).slice(0,limit);
 const results=[],schema={rosterKeys:{},statNames:{},boxPlayerGroups:{},subClockRows:0,explicitMinutesKeys:{}};const add=(g,k)=>g[k]=(g[k]??0)+1;for(const r of targets){
  const url="https://site.api.espn.com/apis/site/v2/sports/soccer/"+leagues[r.league]+"/summary?event="+encodeURIComponent(r.finalProviderGameId);
  try{const res=await fetchFn(url,{signal:AbortSignal.timeout(10000),cache:"no-store"});if(!res.ok){results.push({reason:"HTTP_"+res.status});continue;}const p=await res.json(),parsed=parseSummary(p,r,Date.now());results.push(parsed);
 if(parsed.reason==="VERIFIED"){
  for(const g of p.rosters??[])for(const x of g.roster??[]){
   for(const k of Object.keys(x))add(schema.rosterKeys,k);
   for(const z of Array.isArray(x.stats)?x.stats:[]){const name=String(z.name??z.abbreviation??"UNKNOWN");add(schema.statNames,name);}
   for(const k of Object.keys(x).filter(k=>/minute|playingtime/i.test(k)))add(schema.explicitMinutesKeys,k);
   if([x.subbedIn,x.subbedOut].some(v=>v?.didSub&&v.clock?.displayValue))schema.subClockRows++;
  }
  for(const g of p.boxscore?.players??[])for(const s of g.statistics??[])for(const k of s.names??s.keys??[])add(schema.boxPlayerGroups,String(k));
 }}catch(e){results.push({reason:"FETCH_OR_PARSE_ERROR"});}
 }
 const accepted=results.filter(r=>r.reason==="VERIFIED"),players=accepted.flatMap(r=>r.players),reasons={};for(const r of results)reasons[r.reason]=(reasons[r.reason]??0)+1;
 return {requested:targets.length,accepted:accepted.length,reasons,schema,playerRows:players.length,uniquePlayers:new Set(players.map(p=>p.playerId)).size,starters:players.filter(p=>p.starter).length,minutesRows:players.filter(p=>F(p.minutes)).length,goalsAssistsRows:players.filter(p=>F(p.goals)&&F(p.assists)).length,tackleRows:players.filter(p=>F(p.tackles)).length,scoreConsistentMatches:accepted.filter(r=>r.scoreConsistent).length,scoreConsistentAttackRows:accepted.filter(r=>r.scoreConsistent).flatMap(r=>r.players).filter(p=>F(p.goals)&&F(p.assists)).length,subClockRows:players.filter(p=>F(p.enter)||F(p.exit)).length,regulationMinutesProxyRows:players.filter(p=>F(p.regulationMinutesProxy)).length,shotsOnTargetRows:players.filter(p=>F(p.shotsOnTarget)).length,savesRows:players.filter(p=>F(p.saves)).length,goalsConcededRows:players.filter(p=>F(p.goalsConceded)).length,shotsFacedRows:players.filter(p=>F(p.shotsFaced)).length,france:accepted.filter(r=>r.league==="fra.1").length,teamFeatures:[...new Set(players.map(p=>p.teamId))].map(id=>priorPlayerFeatures(accepted,id,Date.now())).filter(Boolean).map(x=>({matches:x.matches,players:x.players.length})),injuryFeedVerified:false,expectedLineupFeedVerified:false,actualPastAvailabilityProven:false,permanentExternalDataStorage:false,newLocks:0,officialChanged:false};
}
