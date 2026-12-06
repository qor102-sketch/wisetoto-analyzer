// Historical evidence only. Never updates official PRE/TOP1 or live research locks.
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {fetchMlbSeason,validateSeason} from "./baseball-season-archive.mjs";
const DAY=86400000,MIN=60000;
const sha=x=>createHash("sha256").update(x).digest("hex");
const round=x=>Number.isFinite(x)?Number(x.toFixed(6)):null;
const count=x=>Number.isInteger(x)&&x>=0?x:null;
const value=x=>x!==null&&x!==undefined&&x!==""&&Number.isFinite(Number(x))?Number(x):null;
const ratio=(a,b)=>a!==null&&b!==null&&b>0?round(a/b):null;
const sum=(a)=>a.every(x=>x!==null)?a.reduce((n,x)=>n+x,0):null;
export function inningsToOuts(ip){
 if(typeof ip!=="string"&&!Number.isFinite(ip))return null;
 const m=/^(\d+)(?:\.([012]))?$/.exec(String(ip));
 return m?Number(m[1])*3+Number(m[2]??0):null;
}
export function battingMetrics(s){
 const ab=count(s.atBats),h=count(s.hits),bb=count(s.baseOnBalls),hbp=count(s.hitByPitch),sf=count(s.sacFlies);
 const d=count(s.doubles),t=count(s.triples),hr=count(s.homeRuns);
 const tb=sum([h,d,t===null?null:2*t,hr===null?null:3*hr]);
 const avg=ratio(h,ab),obp=ratio(sum([h,bb,hbp]),sum([ab,bb,hbp,sf])),slg=ratio(tb,ab);
 return {ab,h,bb,hbp,sf,doubles:d,triples:t,hr,totalBases:tb,pa:count(s.plateAppearances),strikeOuts:count(s.strikeOuts),avg,obp,slg,ops:obp!==null&&slg!==null?round(obp+slg):null};
}
export function pitchingMetrics(s){
 const outs=count(s.outs)??inningsToOuts(s.inningsPitched),er=count(s.earnedRuns),h=count(s.hits),bb=count(s.baseOnBalls),k=count(s.strikeOuts);
 return {outs,er,h,bb,k,runs:count(s.runs),hr:count(s.homeRuns),pitches:count(s.numberOfPitches)??count(s.pitchesThrown),era:ratio(er===null?null:27*er,outs),whip:ratio(sum([h,bb])===null?null:3*(h+bb),outs),k9:ratio(k===null?null:27*k,outs)};
}
// Calendar schedule only: no assertion about player rest or historical publication.
export function scheduleFeatures(snapshot){
 validateSeason(snapshot);
 const rows=[...snapshot.rows].sort((a,b)=>a[1].localeCompare(b[1])||a[2].localeCompare(b[2])||a[0].localeCompare(b[0]));
 const prior=new Map(),out=[];
 for(let i=0;i<rows.length;){
  let j=i+1;while(j<rows.length&&rows[j][1]===rows[i][1])j++;
  for(const r of rows.slice(i,j)){
   const [id,date,start,h,a]=r,day=Date.parse(date+"T00:00:00Z");
   const side=team=>{
    const p=prior.get(team)??[],last=p.at(-1),days=last?Math.floor((day-last.day)/DAY):null;
    return {previousGameDate:last?.date??null,calendarDaysSincePreviousGame:days,offDaysBetween:days===null?null:Math.max(0,days-1),gamesPrevious3CalendarDays:p.filter(x=>x.day>=day-3*DAY).length,gamesPrevious7CalendarDays:p.filter(x=>x.day>=day-7*DAY).length,priorGames:p.length};
   };
   out.push({id,date,reportedStart:start,homeId:h,awayId:a,home:side(h),away:side(a),sameDayExcluded:true,asOfMs:Date.parse(start)-65*MIN});
  }
  for(const r of rows.slice(i,j))for(const team of [r[3],r[4]]){const p=prior.get(team)??[];p.push({date:r[1],day:Date.parse(r[1]+"T00:00:00Z")});prior.set(team,p);}
  i=j;
 }
 return {league:snapshot.league,season:snapshot.season,sourceCoverage:validateSeason(snapshot),historicalPublicationVerified:false,trainingApproved:false,rows:out};
}
export function parseMlbBox(box,row,retrievedAt){
 const [id,date,start,h,a,hs,as]=row;
 if(!Number.isFinite(retrievedAt)||Date.parse(start)+2*DAY>retrievedAt)throw Error("BOX_NOT_HISTORICAL");
 const sides={};
 for(const [side,teamId,score] of [["home",h,hs],["away",a,as]]){
  const t=box?.teams?.[side];
  if(t?.team?.id!==teamId||t?.teamStats?.batting?.runs!==score||!Array.isArray(t.pitchers)||!t.pitchers.length||new Set(t.pitchers).size!==t.pitchers.length)throw Error("BOX_IDENTITY_OR_SCORE");
  const player=i=>t.players?.["ID"+i];
  const pitching=t.pitchers.map((i,n)=>{
   const p=player(i),s=p?.stats?.pitching;
   if(p?.person?.id!==i||!s||typeof s!=="object"||Object.keys(s).length===0)throw Error("BOX_PITCHER");
   if(n===0&&count(s.gamesStarted)!==null&&s.gamesStarted!==1)throw Error("BOX_STARTER");
   if(n>0&&s.gamesStarted===1)throw Error("BOX_MULTIPLE_STARTERS");
   return {id:i,name:p.person.fullName??null,role:n===0?"ACTUAL_STARTER":"ACTUAL_RELIEF",...pitchingMetrics(s)};
  });
  const batting=Object.values(t.players??{}).filter(p=>p?.stats?.batting&&Object.keys(p.stats.batting).length).map(p=>{
   if(!Number.isInteger(p.person?.id))throw Error("BOX_BATTER");
   const order=typeof p.battingOrder==="string"&&/^\d{3}$/.test(p.battingOrder)?p.battingOrder:null;
   return {id:p.person.id,name:p.person.fullName??null,actualBattingOrder:order,actualStartingSlot:order&&order.endsWith("00")?Number(order[0]):null,...battingMetrics(p.stats.batting)};
  });
  const starting=batting.filter(x=>x.actualStartingSlot!==null),relief=pitching.slice(1);
  if(new Set(batting.map(x=>x.id)).size!==batting.length||new Set(starting.map(x=>x.actualStartingSlot)).size!==starting.length)throw Error("BOX_LINEUP_IDENTITY");
  sides[side]={teamId,actualStarter:pitching[0],actualStartingLineup:starting,batting,pitching,relief:{appearances:relief.length,outs:sum(relief.map(p=>p.outs)),earnedRuns:sum(relief.map(p=>p.er)),pitches:sum(relief.map(p=>p.pitches))},teamBatting:battingMetrics(t.teamStats.batting)};
 }
 return {gameId:id,date,reportedStart:start,source:"https://statsapi.mlb.com/api/v1/game/"+id+"/boxscore",retrievedAt:new Date(retrievedAt).toISOString(),availability:"POSTGAME_ONLY",historicalPregameLineupProven:false,trainingApproved:false,...sides};
}
export function priorSeasonAllowed(statSeason,fixtureSeason){
 return Number.isInteger(statSeason)&&Number.isInteger(fixtureSeason)&&statSeason<fixtureSeason;
}
async function get(url,as="json"){
 const res=await fetch(url,{signal:AbortSignal.timeout(25000),cache:"no-store"});
 if(!res.ok)throw Error("HTTP_"+res.status);
 return as==="text"?await res.text():await res.json();
}
async function mlbSeasonPlayers(season,group){
 const source="https://statsapi.mlb.com/api/v1/stats?stats=season&group="+group+"&sportIds=1&gameType=R&playerPool=ALL&limit=10000&season="+season;
 const data=await get(source),blocks=data?.stats;
 if(!Array.isArray(blocks)||blocks.length!==1||!Array.isArray(blocks[0].splits))throw Error("SEASON_PLAYER_SHAPE");
 const splits=blocks[0].splits,total=blocks[0].totalSplits;
 if(splits.length<300||splits.length>=10000||(Number.isInteger(total)&&total!==splits.length))throw Error("SEASON_PLAYER_COVERAGE");
 const seen=new Set(),rows=[];
 for(const x of splits){
  if(String(x.season)!==String(season)||!Number.isInteger(x.player?.id)||!x.stat)throw Error("SEASON_PLAYER_IDENTITY");
  const key=JSON.stringify([x.player.id,x.team?.id??null]);if(seen.has(key))throw Error("SEASON_PLAYER_DUPLICATE");seen.add(key);
  const s=x.stat,metrics=group==="hitting"?battingMetrics(s):pitchingMetrics(s);
  rows.push({playerId:x.player.id,name:x.player.fullName??null,teamId:x.team?.id??null,games:count(s.gamesPlayed)??count(s.gamesPitched),starts:count(s.gamesStarted),saves:count(s.saves),holds:count(s.holds),...metrics});
 }
 return {schema:"mlb-player-season-review-v1",season,group,source,retrievedAt:new Date().toISOString(),availability:"POSTSEASON_TOTAL_ONLY",trainingApproved:false,rows};
}
function csvRows(s){
 const rows=[];let r=[],v="",q=false;
 for(let i=0;i<s.length;i++){const c=s[i];if(q){if(c==='"'){if(s[i+1]==='"'){v+='"';i++;}else q=false;}else v+=c;}else if(c==='"'&&v==="")q=true;else if(c===","){r.push(v);v="";}else if(c==="\n"){r.push(v.replace(/\r$/,""));rows.push(r);r=[];v="";}else v+=c;}
 if(r.length||v)rows.push([...r,v]);if(q)throw Error("CSV_UNTERMINATED");
 return rows;
}
async function npbRelease(month){
 const source="https://github.com/armstjc/Nippon-Baseball-Data-Repository/releases/download/player_game_stats/"+month+"_game_stats.csv";
 const raw=await get(source,"text"),[head,...rows]=csvRows(raw.replace(/^\uFEFF/,""));
 if(!head||head.length<8||rows.length<100||rows.some(r=>r.length!==head.length))throw Error("NPB_CSV_SHAPE");
 const gameCol=head.findIndex(k=>["game_id","gameid","game_pk","gamepk"].includes(k.toLowerCase())),playerCol=head.findIndex(k=>["player_id","playerid","id"].includes(k.toLowerCase()));
 return {raw,summary:{month,source,sha256:sha(raw),rows:rows.length,columns:head,gameIdColumn:gameCol>=0?head[gameCol]:null,playerIdColumn:playerCol>=0?head[playerCol]:null,distinctSourceGameIds:gameCol>=0?new Set(rows.map(r=>r[gameCol]).filter(Boolean)).size:null,distinctPlayerIds:playerCol>=0?new Set(rows.map(r=>r[playerCol]).filter(Boolean)).size:null,identityMappedToArchive:false,trainingApproved:false}};
}
export async function collect(out){
 mkdirSync(out,{recursive:true});
 const summary={schedule:[],mlbSeasonPlayers:[],mlbBoxes:[],npbRelease:[],errors:[],trainingApproved:false};
 const write=(name,obj)=>writeFileSync(out+"/"+name,JSON.stringify(obj)+"\n",{flag:"wx"});
 for(const l of ["kbo","npb"])for(const y of [2025,2026]){
  const s=JSON.parse(readFileSync(new URL("./history/"+l+"-"+y+"-season-review.json",import.meta.url),"utf8")),f=scheduleFeatures(s);
  write(l+"-"+y+"-schedule-features.json",f);summary.schedule.push({league:f.league,season:y,rows:f.rows.length});
 }
 for(const y of [2025,2026]){
  try{
   const s=await fetchMlbSeason(y),f=scheduleFeatures(s);write("mlb-"+y+"-season-review.json",s);write("mlb-"+y+"-schedule-features.json",f);summary.schedule.push({league:"MLB",season:y,rows:f.rows.length});
   const selected=s.rows.filter(r=>r[1]>=y+"-06-01"&&r[1]<=y+"-06-03").sort((a,b)=>a[2].localeCompare(b[2])).slice(0,40),boxes=[],failures=[];
   for(const row of selected){
    try{const box=await get("https://statsapi.mlb.com/api/v1/game/"+row[0]+"/boxscore");boxes.push(parseMlbBox(box,row,Date.now()));}
    catch(e){failures.push({gameId:row[0],reason:String(e.message??e)});}
    await new Promise(r=>setTimeout(r,180));
   }
   write("mlb-"+y+"-boxscore-review.json",{schema:"mlb-boxscore-review-v1",season:y,requested:selected.length,failures,rows:boxes,trainingApproved:false});
   summary.mlbBoxes.push({season:y,requested:selected.length,accepted:boxes.length,failures,starterRows:boxes.length*2,battingRows:boxes.reduce((n,b)=>n+b.home.batting.length+b.away.batting.length,0),pitchingRows:boxes.reduce((n,b)=>n+b.home.pitching.length+b.away.pitching.length,0),completeActualLineupSides:boxes.reduce((n,b)=>n+Number(b.home.actualStartingLineup.length===9)+Number(b.away.actualStartingLineup.length===9),0)});
  }catch(e){summary.errors.push({source:"MLB_SCHEDULE_BOX_"+y,reason:String(e.message??e)});}
 }
 for(const y of [2024,2025,2026])for(const group of ["hitting","pitching"]){
  try{const s=await mlbSeasonPlayers(y,group);write("mlb-"+y+"-"+group+"-season-players.json",s);summary.mlbSeasonPlayers.push({season:y,group,rows:s.rows.length,sha256:sha(JSON.stringify(s.rows))});}
  catch(e){summary.errors.push({source:"MLB_PLAYER_"+y+"_"+group,reason:String(e.message??e)});}
 }
 // Public monthly release; its own README asks for visible attribution. Do not
 // claim match identity or publish raw records into the repository.
 for(const month of ["2025-03","2025-04","2025-05","2025-06","2025-07","2025-08","2025-09","2025-10","2026-03","2026-04","2026-05","2026-06","2026-07","2026-08"]){
  try{const p=await npbRelease(month);writeFileSync(out+"/npb-"+month+"-game-stats.csv",p.raw,{flag:"wx"});summary.npbRelease.push(p.summary);}
  catch(e){summary.errors.push({source:"NPB_"+month,reason:String(e.message??e)});}
 }
 write("summary.json",summary);
 writeFileSync(out+"/NPB-SOURCE.txt","This uses data sourced from the Nippon Baseball Data Repository, which can be accessed here:\nhttps://github.com/armstjc/Nippon-Baseball-Data-Repository\n");
 console.log("BASEBALL_PLAYER_EVIDENCE "+JSON.stringify(summary));
 if(!summary.mlbBoxes.some(x=>x.accepted>0)||!summary.npbRelease.length||summary.errors.length)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await collect(process.argv[2]??"/tmp/baseball-player-evidence");
