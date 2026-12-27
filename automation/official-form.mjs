// PRE-only source enrichment. No prediction or result is written here.
// Observe exact competition, kickoff and oriented teams; then use provider
// team IDs to collect the five previous regulation finals (not the target).
import {directLeague,normalizeDirect,same,identityAudit,retainedIdentity,fetchDirectRange} from "./research/fixture-integrity.mjs";
import {fixtureKey} from "./research/collect-first.mjs";
import {parseEspnFinal} from "./research/espn-fast-final.mjs";
import {sportName} from "./logic.mjs";
import {opponentElo} from "./opponent-elo-research.mjs";

const D=86400000,M=60000,VERSION="official-espn-form-v1";
const sparseLeagues=new Set(["jpn.1","aus.1","esp.1","ita.1","ger.1","ned.1"]);
const supported=new Set(["jpn.1","jpn.2","aus.1","kor.1","kor.2","eng.1","eng.2","eng.3","esp.1","esp.2","ita.1","ita.2","ger.1","ger.2","fra.1","fra.2","ned.1","por.1","sco.1","bel.1","tur.1","bra.1","arg.1","usa.1","chn.1"]);
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const time=e=>Date.parse(e.date), side=(e,s)=>e.competitors.find(c=>c.homeAway===s);
const day=t=>new Date(t).toISOString().slice(0,10).replace(/-/g,"");
const exactKey=g=>{const start=Number(g.startMs??g.gameDateMs??Date.parse(g.gameDate));return fixtureKey({...g,sport:sportName(g.sport),gameDateMs:start});};
function uniqueEvents(events){
 const byId=new Map(),bad=new Set(),pair=new Map();
 for(const e of events){
  if(byId.has(e.id)&&JSON.stringify(byId.get(e.id))!==JSON.stringify(e))bad.add(e.id);
  byId.set(e.id,e);
  const key=[side(e,"home").teamId,side(e,"away").teamId,time(e)].join("|");
  const ids=pair.get(key)??new Set();ids.add(e.id);pair.set(key,ids);
 }
 for(const ids of pair.values())if(ids.size>1)for(const i of ids)bad.add(i);
 // Scoreboard may show a changed kickoff twice under different IDs.
 const schedule=new Map();
 for(const e of byId.values()){const k=side(e,"home").teamId+"|"+side(e,"away").teamId,a=schedule.get(k)??[];a.push(e);schedule.set(k,a);}
 for(const rows of schedule.values()){rows.sort((a,b)=>time(a)-time(b));for(let i=1;i<rows.length;i++)if(time(rows[i])-time(rows[i-1])<=2*60*M){bad.add(rows[i].id);bad.add(rows[i-1].id);}}
 // Any conflicting event anywhere in a response makes that ID unavailable.
 return [...byId.values()].filter(e=>!bad.has(e.id));
}
function recentFor(events,target,position,cutoff,league,name){
 const id=side(target,position).teamId;
 const candidates=events.filter(e=>e.id!==target.id&&time(e)>=cutoff-90*D&&time(e)<=cutoff-2*60*M&&["STATUS_FULL_TIME","STATUS_FINAL"].includes(e.statusName)&&
  [side(e,"home").teamId,side(e,"away").teamId].includes(id)).sort((a,b)=>time(b)-time(a));
 const fixtures=[];
 for(const e of candidates){
  const h=side(e,"home"),a=side(e,"away");
  const proof=parseEspnFinal({ok:true,league,events:[e]},{sport:"축구",league,home:h.name,away:a.name,startMs:time(e)},{now:cutoff,league});
  if(!proof.ok||proof.gameId!==e.id)continue;
  const venue=h.teamId===id?"home":"away",s=proof.result;
  fixtures.push({id:e.id,startTime:e.date,home:venue==="home"?name:h.name,away:venue==="away"?name:a.name,homeScore:s.homeScore,awayScore:s.awayScore,teamSide:venue,source:VERSION,providerLeague:league,providerHomeId:String(h.teamId),providerAwayId:String(a.teamId),providerSourceUrl:"https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/scoreboard?dates="+day(time(e))});
  if(fixtures.length===10)break;
 }
 if(fixtures.length<5)return {team:null,count:fixtures.length};
 const last=fixtures.slice(0,5),scored=last.map(x=>x.teamSide==="home"?x.homeScore:x.awayScore),allowed=last.map(x=>x.teamSide==="home"?x.awayScore:x.homeScore);
 const wins=scored.filter((x,i)=>x>allowed[i]).length,draws=scored.filter((x,i)=>x===allowed[i]).length,losses=5-wins-draws;
 const sum=a=>a.reduce((x,y)=>x+y,0);
 return {count:fixtures.length,team:{teamName:name,source:VERSION,fixtures,form:{played:5,wins,draws,losses,scored:sum(scored),conceded:sum(allowed),goalDifference:sum(scored)-sum(allowed),points:wins*3+draws,formPercent:(wins*3+draws)/15*100}}};
}
export function buildIndependentForm(game,events,observedAt,{ledgerRows=[],diagnosticOnly=false,cutoff=observedAt,researchElo=false}={}){
 const startMs=Number(game.startMs??game.gameDateMs??Date.parse(game.gameDate)),r={...game,sport:sportName(game.sport),startMs};
 const league=directLeague(r),key=exactKey(r);
 const fail=reason=>({key,reason,homeCount:0,awayCount:0,entry:null});
 if(!key||!supported.has(league)||!Number.isFinite(observedAt)||!Number.isFinite(cutoff)||cutoff>observedAt||cutoff>=startMs)return fail("INVALID_SCOPE_OR_TIME");
 if(!diagnosticOnly&&(observedAt>=startMs||observedAt!==cutoff))return fail("POST_KICKOFF_OR_HISTORICAL_REPLAY");
 // Compare candidate against the actual source history before dropping any
 // conflicting event. A duplicated target ID or schedule is ambiguous.
 const matches=events.filter(e=>time(e)===startMs&&["home","away"].every(s=>{const c=side(e,s);return [c.name,c.shortName].some(n=>same(r[s],n,league,c.teamId));}));
 const distinct=new Map(matches.map(e=>[e.id,e]));
 // Same name/alias assigned to two distinct source team IDs anywhere in this
 // competition is ambiguous, even if only one happens to match the kickoff.
 for(const position of ["home","away"]){
  const teamIds=new Set(events.flatMap(e=>e.competitors??[]).filter(c=>[c.name,c.shortName].some(n=>same(r[position],n,league,c.teamId))).map(c=>String(c.teamId)));
  if(teamIds.size!==1)return fail("AMBIGUOUS_TEAM_ID");
 }
 if(distinct.size!==1)return fail("CURRENT_IDENTITY_NOT_UNIQUE");
 const target=[...distinct.values()][0],safe=uniqueEvents(events);
 if(!safe.some(e=>e.id===target.id))return fail("CURRENT_EVENT_CONFLICT");
 const current=ledgerRows.filter(x=>x.key===key);
 if(current.length>1||current[0]?.identityQuarantine||current[0]&&norm(current[0].league)!==norm(r.league))return fail("LEDGER_IDENTITY_CONFLICT");
 if(ledgerRows.length){
  const audit=identityAudit(ledgerRows,observedAt);
  if(audit.blocked.has(key))return fail("LEDGER_IDENTITY_QUARANTINED");
  const ids=current[0]?retainedIdentity(current[0],observedAt).filter(p=>p.provider==="ESPN").map(p=>p.id):[];
  if(ids.some(x=>x!==target.id)||ledgerRows.some(x=>x.key!==key&&retainedIdentity(x,observedAt).some(p=>p.provider==="ESPN"&&p.scope==="축구:"+league&&p.id===target.id)))return fail("PROVIDER_ID_CONFLICT");
 }
 const h=recentFor(safe,target,"home",cutoff,league,r.home),a=recentFor(safe,target,"away",cutoff,league,r.away);
 let rating=null;
 if(researchElo&&!diagnosticOnly){
  const completed=safe.filter(e=>e.id!==target.id&&time(e)>=observedAt-90*D&&time(e)<=observedAt-2*60*M&&["STATUS_FULL_TIME","STATUS_FINAL"].includes(e.statusName)).flatMap(e=>{
   const h=side(e,"home"),a=side(e,"away"),proof=parseEspnFinal({ok:true,league,events:[e]},{sport:"축구",league,home:h.name,away:a.name,startMs:time(e)},{now:observedAt,league});
   if(!proof.ok||proof.gameId!==e.id||proof.sourceEvidence!=="ESPN_SCOREBOARD_FINAL")return [];
   return [{league,id:e.id,homeId:String(h.teamId),awayId:String(a.teamId),homeScore:proof.result.homeScore,awayScore:proof.result.awayScore,startMs:time(e),observedAt,evidence:proof.sourceEvidence,source:"https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/scoreboard?dates="+day(time(e))}];
  });
  rating=opponentElo(completed,{league,targetId:target.id,homeId:String(side(target,"home").teamId),awayId:String(side(target,"away").teamId),observedAt,startMs});
 }

 // A full five-match form is required on BOTH sides. Avoid a biased one-sided
 // model and do not fabricate missing matches or lineup/fixture linkage.
 const ok=h.team&&a.team,entry=ok?{version:VERSION,key,league:r.league,sport:r.sport,home:r.home,away:r.away,startMs,observedAt,providerLeague:league,providerGameId:target.id,
  providerHomeId:String(side(target,"home").teamId),providerAwayId:String(side(target,"away").teamId),recentSummary:{home:h.team,away:a.team},...(rating?{opponentRating:rating}:{})}:null;
 return {key,home:r.home,away:r.away,league:r.league,homeCount:h.count,awayCount:a.count,reason:ok?"FORM_READY":"TEAM_SAMPLE_LT5",...(rating?{opponentRatingDiagnostic:{status:rating.status,counts:rating.counts,trainingFixtures:rating.trainingFixtures,conflicts:rating.conflicts}}:{}),entry:diagnosticOnly?null:entry};
}
// The direct provider accepts individual competition dates reliably. Try the
// compact range first without a nonstandard limit parameter, then a bounded
// day-bucket plan; never pretend unqueried dates were exhaustive.
export function formDatePlan(from,to,knownDates=[],maxDays=24){
 const low=Math.floor(from/D)*D,high=Math.floor(to/D)*D;
 const valid=t=>Number.isFinite(t)&&t>=low&&t<=high;
 const known=[...new Set(knownDates.map(t=>Math.floor(t/D)*D).filter(valid))].sort((a,b)=>b-a);
 const recent=[];
 for(let t=high;t>=low;t-=D){const d=new Date(t).getUTCDay();if([0,1,5,6].includes(d))recent.push(t);}
 const mandatory=[high,high-D,high-2*D].filter(valid);
 // Mix locally observed competition days with the usual weekend match days.
 const days=[...new Set([...mandatory,...[...new Set([...known,...recent])].sort((a,b)=>b-a)])];
 return days.slice(0,maxDays);
}
// Additional bounded dates only for the observed sparse leagues. Cover
// older match weeks and omitted midweek rounds, never repeat a queried day.
export function expandedFormDatePlan(league,from,to,visited=[],knownDates=[],maxDays=36,allLeagues=false){
 if(!sparseLeagues.has(league)&&!allLeagues)return [];
 const low=Math.floor(from/D)*D,high=Math.floor(to/D)*D,seen=new Set(visited);
 const eligible=t=>Number.isFinite(t)&&t>=low&&t<=high&&!seen.has(t);
 const known=[...new Set(knownDates.map(t=>Math.floor(t/D)*D))].filter(eligible).sort((a,b)=>b-a);
 const midweek=[],weekend=[],other=[];
 for(let t=high;t>=low;t-=D)if(eligible(t)){
  const d=new Date(t).getUTCDay();
  if([2,3,4].includes(d))midweek.push(t);
  else if([0,1,5,6].includes(d))weekend.push(t);else other.push(t);
 }
 const mixed=[];
 for(let i=0;i<Math.max(midweek.length,weekend.length);i++){if(weekend[i]!=null)mixed.push(weekend[i]);if(midweek[i]!=null)mixed.push(midweek[i]);}
 return [...new Set([...known,...mixed,...other])].slice(0,maxDays);
}
async function fetchFormDays(league,days,{fetchFn=fetch,metadata=null}={}){
 const events=[];let successes=0,halt=false;
 const guarded=(url,options)=>fetchFn(url,{...options,signal:AbortSignal.timeout(3000)});
 for(let i=0;i<days.length&&!halt;i+=6){
  const batchDays=days.slice(i,i+6);if(metadata)metadata.visited.push(...batchDays);
  const batch=await Promise.all(batchDays.map(async t=>{
   try{return await fetchDirectRange(league,t,t,{fetchFn:guarded});}catch(e){if(/HTTP_(403|429)/.test(String(e.message)))halt=true;return null;}
  }));
  for(const b of batch)if(b){successes++;events.push(...b.events);}
  if(halt)throw Error("FORM_SOURCE_THROTTLED");
 }
 if(!successes)throw Error("FORM_DAILY_SOURCE_UNAVAILABLE");
 return events;
}
export async function fetchFormScoreboard(league,from,to,{fetchFn=fetch,knownDates=[],maxDays=24,metadata=null}={}){
 if(!supported.has(league)||!Number.isFinite(from)||!Number.isFinite(to)||to<from||to-from>95*D)throw Error("FORM_RANGE_OR_SCOPE");
 const url="https://site.api.espn.com/apis/site/v2/sports/soccer/"+league+"/scoreboard?"+new URLSearchParams({dates:day(from)+"-"+day(to)});
 const response=await fetchFn(url,{cache:"no-store",signal:AbortSignal.timeout(6000)});
 if(response.ok){
  const raw=await response.json();
  if(!Array.isArray(raw.events)||raw.events.length>=1000)throw Error("FORM_SCOREBOARD_TRUNCATED");
  return normalizeDirect(raw,league);
 }
 if(![400,404,422].includes(response.status))throw Error("FORM_HTTP_"+response.status);
 const days=formDatePlan(from,to,knownDates,maxDays);
 return fetchFormDays(league,days,{fetchFn,metadata});
}
export async function prepareOfficialForm(games,ledgerRows=[],{now=()=>Date.now(),fetchFn=fetch,diagnosticOnly=false,researchTen=false}={}){
 const started=now(),selected=games.slice(0,3).map(g=>({...g,sport:sportName(g.sport),startMs:Number(g.startMs??g.gameDateMs??Date.parse(g.gameDate))})).filter(g=>g.sport==="축구"&&supported.has(directLeague(g))&&(diagnosticOnly||g.startMs-started>=10*M));
 const leagues=new Map();
 for(const g of selected){const k=directLeague(g),a=leagues.get(k)??[];a.push(g);leagues.set(k,a);}
 const results=(await Promise.all([...leagues].map(async ([league,rows])=>{
  try{
   const cutoff=Math.min(...rows.map(g=>diagnosticOnly?g.startMs-10*M:started)),to=Math.max(...rows.map(g=>g.startMs));
   const knownDates=ledgerRows.filter(r=>r.sport==="축구"&&directLeague(r)===league&&r.startMs<=cutoff).map(r=>r.startMs);
   const from=cutoff-90*D,end=to+D,metadata={visited:[]};
   const events=await fetchFormScoreboard(league,from,end,{fetchFn,knownDates,metadata});
   const evaluate=()=>{const observedAt=now();return rows.map(g=>buildIndependentForm(g,events,observedAt,{ledgerRows,diagnosticOnly,cutoff:diagnosticOnly?g.startMs-10*M:observedAt,researchElo:researchTen}));};
   let results=evaluate(),extraDays=0,expansionStatus="NOT_REQUIRED";
   if((sparseLeagues.has(league)||researchTen)&&results.some(r=>r.reason==="TEAM_SAMPLE_LT5"||(researchTen&&r.reason==="FORM_READY"&&Math.min(r.homeCount,r.awayCount)<10))){
    const plan=expandedFormDatePlan(league,from,end,metadata.visited,knownDates,36,researchTen),before=metadata.visited.length;
    try{
     events.push(...await fetchFormDays(league,plan,{fetchFn,metadata}));
     results=evaluate();expansionStatus="EXPANDED";
    }catch(e){expansionStatus=String(e.message).slice(0,80);}
    extraDays=metadata.visited.length-before;
   }
   return results.map(r=>({...r,historyDaysAttempted:metadata.visited.length,extraHistoryDaysAttempted:extraDays,expansionStatus}));
  }catch(e){return rows.map(g=>({key:exactKey(g),home:g.home,away:g.away,league:g.league,reason:String(e.message).slice(0,120),entry:null}));}
 }))).flat();
 return {entries:results.map(r=>r.entry).filter(Boolean),report:{version:VERSION,requested:games.slice(0,3).length,eligible:selected.length,ready:results.filter(r=>r.reason==="FORM_READY").length,tenReady:results.filter(r=>r.reason==="FORM_READY"&&r.homeCount>=10&&r.awayCount>=10).length,researchTen,diagnosticOnly,results:results.map(({entry,...x})=>x)}};
}
