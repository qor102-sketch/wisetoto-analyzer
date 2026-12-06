// Off-season archive acquisition, review only. Never modifies live records.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const D=86400000;
const config={KBO:{teams:10,games:720,perTeam:144},NPB:{teams:12,games:858,perTeam:143},MLB:{teams:30,games:2430,perTeam:162}};
export function validateSeason(s){
 const c=config[s?.league];
 if(!c||s.schema!=="baseball-season-review-v1"||![2025,2026].includes(s.season)||s.trainingApproved!==false||!Number.isFinite(Date.parse(s.retrievedAt))||!Array.isArray(s.rows)||(s.league==="MLB"?(s.rows.length<2000||s.rows.length>c.games):s.rows.length!==c.games))throw Error("SEASON_METADATA");
 const ids=new Set(),events=new Set(),counts=new Map();
 let ties=0;
 for(const r of s.rows){
  if(!Array.isArray(r)||r.length!==7)throw Error("ROW_SHAPE");
  const [id,date,start,h,a,hs,as]=r,t=Date.parse(start),key=JSON.stringify([t,h,a]);
  if(typeof id!=="string"||!id||ids.has(id)||events.has(key)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!date.startsWith(s.season+"-")||
   !Number.isFinite(t)||t+2*D>Date.parse(s.retrievedAt)||h===a||![h,a].every(x=>Number.isInteger(x)&&typeof s.teams?.[x]==="string"&&s.teams[x].length)||
   ![hs,as].every(x=>Number.isInteger(x)&&x>=0&&x<=40))throw Error("ROW_IDENTITY");
  if(s.league!=="MLB"&&(!start.startsWith(date+"T")||!start.endsWith("+09:00")))throw Error("LOCAL_TIME");
  if(s.league==="MLB"&&hs===as)throw Error("MLB_TIE");
  ids.add(id);events.add(key);for(const i of [h,a])counts.set(i,(counts.get(i)??0)+1);ties+=Number(hs===as);
 }
 if(counts.size!==c.teams||Object.keys(s.teams).length!==c.teams||[...counts.values()].some(n=>s.league==="MLB"?n>c.perTeam:n!==c.perTeam))throw Error("TEAM_COVERAGE");
 return {league:s.league,season:s.season,rows:s.rows.length,expected:c.games,missing:c.games-s.rows.length,complete:s.rows.length===c.games,teams:counts.size,ties,excluded:s.excluded??null,sha256:createHash("sha256").update(JSON.stringify(s.rows)).digest("hex"),trainingApproved:false};
}
export async function fetchMlbSeason(season,fetchFn=fetch,now=()=>Date.now()){
 if(![2025,2026].includes(season)||now()<Date.parse(season+"-11-01"))throw Error("CLOSED_SEASON_REQUIRED");
 const source="https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&season="+season;
 const res=await fetchFn(source,{signal:AbortSignal.timeout(30000),cache:"no-store"});
 if(!res.ok)throw Error("MLB_HTTP_"+res.status);
 const payload=await res.json();if(!Array.isArray(payload.dates))throw Error("MLB_SOURCE_SHAPE");
 const teams={},rows=[],excluded={nonFinal:0,nonRegular:0,identicalDuplicateRows:0,conflictingIds:0},byId=new Map(),conflicts=new Set();
 for(const d of payload.dates)for(const g of d.games??[]){
  if(g.gameType!=="R"){excluded.nonRegular++;continue;}
  if(g.status?.abstractGameState!=="Final"||g.status?.codedGameState!=="F"||g.status?.detailedState!=="Final"){excluded.nonFinal++;continue;}
  const h=g.teams?.home,a=g.teams?.away;
  if(!Number.isInteger(g.gamePk)||![h,a].every(x=>Number.isInteger(x?.team?.id)&&typeof x.team.name==="string"))throw Error("MLB_SOURCE_IDENTITY");
  for(const x of [h,a]){if(teams[x.team.id]&&teams[x.team.id]!==x.team.name)throw Error("MLB_TEAM_ALIAS");teams[x.team.id]=x.team.name;}
  const row=[String(g.gamePk),g.officialDate,g.gameDate,h.team.id,a.team.id,h.score,a.score];
  if(byId.has(g.gamePk)){
   if(JSON.stringify(byId.get(g.gamePk))===JSON.stringify(row))excluded.identicalDuplicateRows++;
   else conflicts.add(g.gamePk);
  }else byId.set(g.gamePk,row);
 }
 excluded.conflictingIds=conflicts.size;
 for(const [id,row] of byId)if(!conflicts.has(id))rows.push(row);
 const snapshot={schema:"baseball-season-review-v1",league:"MLB",season,source,sourceTier:"official schedule API",retrievedAt:new Date(now()).toISOString(),trainingApproved:false,columns:["sourceGameId","localDate","reportedStart","homeId","awayId","homeRuns","awayRuns"],teams,excluded,rows};
 validateSeason(snapshot);return snapshot;
}
export function auditLocal(){
 return ["kbo","npb"].flatMap(l=>[2025,2026].map(y=>validateSeason(JSON.parse(readFileSync(new URL("./history/"+l+"-"+y+"-season-review.json",import.meta.url),"utf8")))));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log("BASEBALL_LOCAL_ARCHIVE "+JSON.stringify(auditLocal()));
 if(process.argv[2]){
  mkdirSync(process.argv[2],{recursive:true});
  for(const year of [2025,2026]){
   const s=await fetchMlbSeason(year);
   writeFileSync(process.argv[2]+"/mlb-"+year+"-season-review.json",JSON.stringify(s)+"\n",{flag:"wx"});
   console.log("MLB_SEASON_ARCHIVE "+JSON.stringify(validateSeason(s)));
  }
 }
}
