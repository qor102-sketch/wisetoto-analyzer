// Research-only bounded acquisition and explicitly simulated historical player-feature replay.
import {parseSummary} from "./player-identity-minutes.mjs";
import {identityAudit} from "./fixture-integrity.mjs";
import {finalProof,recentHistory} from "./poisson120-prospective.mjs";
import {lineupProof} from "./venue-player-audit.mjs";
import {fixtureKey} from "./collect-first.mjs";
import {loadCompetitionArchive} from "./competition-cc0.mjs";
import {loadLongArchive} from "./extended-history-replay.mjs";
import {predict,scoreProb} from "./goal-distribution-research.mjs";
import {metric,validProb} from "./competition-strength.mjs";
const D=86400000,M=60000,F=Number.isFinite,S=["win","draw","lose"];
const leagues={"프랑스 리그1":"fra.1","잉글랜드 프리미어리그":"eng.1","스페인 라리가":"esp.1","이탈리아 세리에A":"ita.1","독일 분데스리가":"ger.1","네덜란드 에레디비시":"ned.1","포르투갈 프리메이라리가":"por.1"};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),group=(rs,fn)=>{const m=new Map();for(const r of rs){const k=fn(r),g=m.get(k)??[];g.push(r);m.set(k,g);}return m;};
const key=r=>fixtureKey({sport:r.sport,home:r.home,away:r.away,gameDateMs:r.startMs});
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
export function selectDepth(records,now,limit=96){
 if(!F(now)||!Number.isInteger(limit)||limit<1||limit>96)throw Error("LIMIT");
 const ix=identityAudit(records,now),keys=group(records,r=>r.key),ids=group(records.filter(r=>r.finalProviderGameId&&r.resultSource==="ESPN"),r=>String(r.finalProviderGameId));
 const g=records.filter(r=>r.sport==="축구"&&leagues[r.league]&&r.resultSource==="ESPN"&&F(r.startMs)&&r.startMs+2*D<=now&&r.startMs>=now-90*D&&r.key===key(r)&&keys.get(r.key)?.length===1&&ids.get(String(r.finalProviderGameId))?.length===1&&!ix.blocked.has(r.key)&&finalProof(r,now)&&lineupProof(r,now)).sort((a,b)=>b.startMs-a.startMs||a.key.localeCompare(b.key));
 // Select complete history packs on fixture identity/timestamps only, never outcomes.
 const france=g.filter(r=>leagues[r.league]==="fra.1"),teamKey=(r,n)=>JSON.stringify([r.league,norm(n)]),byTeam=new Map();
 for(const r of g)for(const n of [r.home,r.away]){const k=teamKey(r,n),v=byTeam.get(k)??[];v.push(r);byTeam.set(k,v);}
 const packs=[];for(const r of g){const t=r.startMs-65*M,h=byTeam.get(teamKey(r,r.home)).filter(x=>x.startMs+2*D<=t&&x.verifiedAt<=t).slice(0,5),a=byTeam.get(teamKey(r,r.away)).filter(x=>x.startMs+2*D<=t&&x.verifiedAt<=t).slice(0,5);if(h.length===5&&a.length===5)packs.push({target:r,rows:[...new Map([r,...h,...a].map(x=>[x.key,x])).values()]});}
 const chosen=new Map(),add=rows=>{for(const r of rows)if(chosen.size<limit)chosen.set(r.key,r);};
 // Retain up to a third of the budget for Ligue 1; complete packs take precedence thereafter.
 add(france.slice(0,Math.ceil(limit/3)));
 let remaining=[...packs];
 while(remaining.length&&chosen.size<limit){
  const cost=p=>p.rows.filter(r=>!chosen.has(r.key)).length;
  remaining.sort((a,b)=>cost(a)-cost(b)||Number(b.target.league==="프랑스 리그1")-Number(a.target.league==="프랑스 리그1")||b.target.startMs-a.target.startMs||a.target.key.localeCompare(b.target.key));
  const p=remaining.shift();if(cost(p)+chosen.size<=limit)add(p.rows);else break;
 }
 // Complete five-match team histories before filling spare slots.
 const teamPacks=[...byTeam.values()].filter(v=>v.length>=5).map(v=>v.slice(0,5));
 while(chosen.size<limit&&teamPacks.length){teamPacks.sort((a,b)=>a.filter(x=>!chosen.has(x.key)).length-b.filter(x=>!chosen.has(x.key)).length||b[0].startMs-a[0].startMs||a[0].key.localeCompare(b[0].key));const p=teamPacks.shift();if(p.filter(x=>!chosen.has(x.key)).length+chosen.size<=limit)add(p);else break;}
 add(g);
 return {targets:[...chosen.values()],eligible:g.length,franceEligible:france.length,eligibleTeamsAtLeast5:[...byTeam.values()].filter(v=>v.length>=5).length,eligibleCompletePacks:packs.length,selectedCompletePacks:packs.filter(p=>p.rows.every(r=>chosen.has(r.key))).length};
}
const prior=(g,t,simulated)=>g.filter(r=>r.startMs+2*D<=t&&r.verifiedAt<=t&&(simulated||r.observedAt<=t));
export function teamFeatures(matches,team,t,{simulated=false}={}){
 const g=prior(matches.filter(r=>r.scoreConsistent&&(r.home===team||r.away===team)),t,simulated).sort((a,b)=>b.startMs-a.startMs).slice(0,5);
 if(g.length<5||new Set(g.map(r=>r.event)).size!==5)return null;
 const players=new Map(),teamIds=new Set();let shots=0,goals=0,against=0,proxy=0;
 for(const r of g){
  const side=r.home===team?"home":"away",a=r.players.filter(p=>p.side===side),b=r.players.filter(p=>p.side!==side);
  if(a.length<11||!a.every(p=>F(p.shotsOnTarget)&&F(p.goals)&&F(p.assists))||!b.every(p=>F(p.shotsOnTarget)))return null;
  const teamId=a[0].teamId;if(!a.every(p=>p.teamId===teamId))return null;teamIds.add(teamId);
  shots+=a.reduce((s,p)=>s+p.shotsOnTarget,0);goals+=a.reduce((s,p)=>s+p.goals,0);against+=b.reduce((s,p)=>s+p.shotsOnTarget,0);
  for(const p of a){
   const v=players.get(p.playerId)??{starts:0,shot:0,known:0,minutes:0,contribution:0};
   v.starts+=Number(p.starter);v.shot+=p.shotsOnTarget;v.contribution+=p.goals+.5*p.assists;
   if(F(p.regulationMinutesProxy)){v.known++;v.minutes+=p.regulationMinutesProxy;proxy++;}
   players.set(p.playerId,v);
  }
 }
 if(teamIds.size!==1)return null;
 // Expected XI proxy based only on prior starts, with no current lineup/absence claim.
 const ranked=[...players.values()].sort((a,b)=>b.starts-a.starts||b.minutes-a.minutes);
 const probable=ranked.slice(0,11),allStarts=ranked.reduce((s,p)=>s+p.starts,0);
 return {games:5,shots:shots/5,against:against/5,goals:goals/5,continuity:probable.reduce((s,p)=>s+p.starts,0)/Math.max(1,allStarts),shotShare:probable.reduce((s,p)=>s+p.shot,0)/Math.max(1,shots),attackShare:probable.reduce((s,p)=>s+p.contribution,0)/Math.max(1,ranked.reduce((s,p)=>s+p.contribution,0)),proxyRows:proxy,playerN:players.size};
}
export function replayPlayer(matches,records){
 const base=loadCompetitionArchive(),extended=loadLongArchive(base.rows),archive={...base,rows:extended.rows},rows=[],skips={};const skip=k=>skips[k]=(skips[k]??0)+1;
 for(const r of [...matches].sort((a,b)=>a.startMs-b.startMs||a.event.localeCompare(b.event))){
  const t=r.startMs-65*M,league=r.league,h=base.resolve(r.homeLabel),a=base.resolve(r.awayLabel);
  if(!h||!a||h===a){skip("TEAM_LINK");continue;}
  const latest=Math.max(0,...archive.rows.filter(x=>x.competition===league).map(x=>Math.floor(x.startMs/D)));
  const added=recentHistory(archive,records,t).added.filter(x=>x.competition===league&&Math.floor(x.startMs/D)>latest);
  const hist=[...archive.rows,...added],q=predict({id:null,competition:league,home:h,away:a,startMs:r.startMs},hist,t,{simulated:true});
  if(!validProb(q?.p120)){skip("SCORE_BASELINE");continue;}
  const g=matches.filter(x=>x.league===league),H=teamFeatures(g,r.home,t,{simulated:true}),A=teamFeatures(g,r.away,t,{simulated:true});
  if(!H||!A){skip("FIVE_PRIOR_MATCHES");continue;}
  const leaguePrior=prior(g.filter(x=>x.scoreConsistent&&x.players.every(p=>F(p.shotsOnTarget))),t,true);
  if(leaguePrior.length<20){skip("LEAGUE_SAMPLE");continue;}
  const mean=leaguePrior.reduce((s,x)=>s+x.players.reduce((z,p)=>z+(p.shotsOnTarget??0),0),0)/(2*leaguePrior.length);
  if(mean<=0){skip("SHOT_BASE");continue;}
  // Prespecified, conservative fixed weights, not optimized on outcomes.
  const shot=(x,y)=>clamp(Math.sqrt((x.shots+5*mean)/(6*mean)*(y.against+5*mean)/(6*mean)),.85,1.15);
  const share=x=>clamp(1+.15*(x.shotShare-.75)+.1*(x.continuity-.75),.9,1.1);
  const lh=clamp(q.meanHome*shot(H,A),.15,5),la=clamp(q.meanAway*shot(A,H),.15,5);
  const p=scoreProb(lh,la),player=scoreProb(clamp(lh*share(H),.15,5),clamp(la*share(A),.15,5));
  rows.push({id:r.event,league,y:r.y,baseline:q.p120,shot:p,player});
 }
 const keys=["baseline","shot","player"],summary=g=>Object.fromEntries(keys.map(k=>[k,metric(g,k)]));
 return {n:rows.length,skips,overall:summary(rows),france:summary(rows.filter(r=>r.league==="fra.1")),simulated48h:true,actualPlayerAvailabilityProven:false,weightsFixed:true,previouslyExaminedResults:true,marketComparisonAvailable:false,officialChanged:false,autoPromote:false};
}
export async function depthProbe(records,now,{fetchFn=fetch,limit=96}={}){
 const s=selectDepth(records,now,limit),accepted=[],reasons={};let requested=0;const inc=k=>reasons[k]=(reasons[k]??0)+1;
 for(const r of s.targets){
  requested++;
  try{
   const url="https://site.api.espn.com/apis/site/v2/sports/soccer/"+leagues[r.league]+"/summary?event="+encodeURIComponent(r.finalProviderGameId),res=await fetchFn(url,{signal:AbortSignal.timeout(8000),cache:"no-store"});
   if(!res.ok){inc("HTTP_"+res.status);if([429,403].includes(res.status))break;continue;}
   const p=parseSummary(await res.json(),r,Date.now());inc(p.reason);if(p.reason!=="VERIFIED")continue;
   accepted.push({...p,home:JSON.stringify([p.league,norm(r.home)]),away:JSON.stringify([p.league,norm(r.away)]),homeLabel:r.home,awayLabel:r.away,verifiedAt:r.verifiedAt,y:finalProof(r,now)});
  }catch(e){inc("FETCH_OR_PARSE_ERROR");}
 }
 const g=accepted.filter(r=>r.scoreConsistent),teams=new Set(g.flatMap(r=>[r.home,r.away])),at=Date.now(),depth=[...teams].map(team=>g.filter(r=>r.home===team||r.away===team).length),players=accepted.flatMap(r=>r.players);
 const eligible=[...teams].filter(team=>teamFeatures(g,team,at));
 return {requested,planned:s.targets.length,eligible:s.eligible,franceEligible:s.franceEligible,eligibleTeamsAtLeast5:s.eligibleTeamsAtLeast5,eligibleCompletePacks:s.eligibleCompletePacks,selectedCompletePacks:s.selectedCompletePacks,accepted:accepted.length,scoreConsistent:g.length,france:g.filter(r=>r.league==="fra.1").length,reasons,playerRows:players.length,uniquePlayers:new Set(players.map(p=>p.playerId)).size,explicitMinutes:players.filter(p=>F(p.minutes)).length,proxyMinutes:players.filter(p=>F(p.regulationMinutesProxy)).length,subClockRows:players.filter(p=>F(p.enter)||F(p.exit)).length,attackRows:g.flatMap(r=>r.players).filter(p=>F(p.goals)&&F(p.assists)&&F(p.shotsOnTarget)).length,tackleRows:players.filter(p=>F(p.tackles)).length,teams:teams.size,teamsAtLeast3:depth.filter(n=>n>=3).length,teamsAtLeast5:depth.filter(n=>n>=5).length,featureReadyTeams:eligible.length,franceFeatureReadyTeams:eligible.filter(x=>JSON.parse(x)[0]==="fra.1").length,replay:replayPlayer(g,records),permanentExternalStorage:false,actualNewLocks:0};
}
