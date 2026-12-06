// Match third-party NPB game/player records to already archived finals.
// Exact identity and final-score agreement; no PRE or live settlement.
import {readFileSync,writeFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {validateSeason} from "./baseball-season-archive.mjs";
import {battingMetrics,pitchingMetrics} from "./baseball-player-evidence.mjs";
const D=86400000,M=60000;
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const N=x=>x!==null&&x!==undefined&&String(x).trim()!==""&&Number.isFinite(Number(x))?Number(x):null;
const C=x=>Number.isInteger(N(x))&&N(x)>=0?N(x):null;
const hash=x=>createHash("sha256").update(x).digest("hex");
const aliases={
 "Yomiuri Giants":["Giants","巨人","読売","読売ジャイアンツ"],
 "Tokyo Yakult Swallows":["Yakult Swallows","Swallows","ヤクルト","東京ヤクルト"],
 "Yokohama DeNA BayStars":["DeNA BayStars","Yokohama BayStars","BayStars","DeNA","横浜DeNA"],
 "Chunichi Dragons":["Dragons","中日"],
 "Hanshin Tigers":["Tigers","阪神"],
 "Hiroshima Toyo Carp":["Hiroshima Carp","Carp","広島"],
 "Hokkaido Nippon-Ham Fighters":["Hokkaido Nippon Ham Fighters","Nippon-Ham Fighters","Nippon Ham Fighters","Fighters","日本ハム","北海道日本ハム"],
 "Fukuoka SoftBank Hawks":["SoftBank Hawks","Hawks","ソフトバンク","福岡ソフトバンク"],
 "Chiba Lotte Marines":["Lotte Marines","Marines","ロッテ","千葉ロッテ"],
 "Saitama Seibu Lions":["Seibu Lions","Lions","西武","埼玉西武"],
 "Orix Buffaloes":["Buffaloes","オリックス"],
 "Tohoku Rakuten Golden Eagles":["Rakuten Golden Eagles","Rakuten Eagles","Golden Eagles","Eagles","楽天","東北楽天"]
};
export function parseCsv(s){
 const rows=[];let r=[],v="",q=false;
 s=s.replace(/^\uFEFF/,"");
 for(let i=0;i<s.length;i++){const c=s[i];if(q){if(c==='"'){if(s[i+1]==='"'){v+='"';i++;}else q=false;}else v+=c;}else if(c==='"'&&v==="")q=true;else if(c===","){r.push(v);v="";}else if(c==="\n"){r.push(v.replace(/\r$/,""));rows.push(r);r=[];v="";}else v+=c;}
 if(r.length||v)rows.push([...r,v]);if(q||!rows.length)throw Error("CSV_INVALID");
 const [head,...body]=rows;if(new Set(head).size!==head.length||body.some(x=>x.length!==head.length))throw Error("CSV_SHAPE");
 return body.map(r=>Object.fromEntries(head.map((k,i)=>[k,r[i]])));
}
export function teamLookup(teams){
 const lookup=new Map();
 for(const [id,name] of Object.entries(teams)){
  const canonical=Object.keys(aliases).find(x=>norm(x)===norm(name));
  for(const n of [name,...(canonical?aliases[canonical]:[])]){
   const k=norm(n);if(lookup.has(k)&&lookup.get(k)!==Number(id))throw Error("NPB_ALIAS_CONFLICT");lookup.set(k,Number(id));
  }
 }return lookup;
}
export function resolve(r,side,lookup){
 const keys=[side+"_team_name_en",side+"_team_name_en_short",side+"_team_short_name"];
 const hits=[...new Set(keys.map(k=>lookup.get(norm(r[k]))).filter(Number.isInteger))];
 return hits.length===1?hits[0]:null;
}
export function matchNpbSchedule(snapshot,source){
 validateSeason(snapshot);if(snapshot.league!=="NPB")throw Error("NPB_REQUIRED");
 const lookup=teamLookup(snapshot.teams),matches=[],reason={};
 const bump=k=>reason[k]=(reason[k]??0)+1;
 const index=new Map();for(const row of snapshot.rows){const k=JSON.stringify([row[1],row[3],row[4],row[5],row[6]]),a=index.get(k)??[];a.push(row);index.set(k,a);}
 const sourceIds=new Map();for(const s of source){if(!s.game_id)continue;sourceIds.set(s.game_id,(sourceIds.get(s.game_id)??0)+1);}
 for(const s of source){
  if(String(s.season)!==String(snapshot.season)||!s.game_id||sourceIds.get(s.game_id)!==1){bump("SOURCE_ID_OR_SEASON");continue;}
  const h=resolve(s,"home",lookup),a=resolve(s,"away",lookup),hs=C(s.home_score),as=C(s.away_score);
  const date=String(s.game_date??"").slice(0,10),time=Date.parse(s.game_date),hi=C(s.home_team_id),ai=C(s.away_team_id);
  if(!Number.isInteger(h)||!Number.isInteger(a)||h===a||hi===null||ai===null||hi===ai){bump("TEAM_NAME_UNRESOLVED");continue;}
  if(hs===null||as===null||!Number.isFinite(time)||!/^\d{4}-\d{2}-\d{2}$/.test(date)){bump("SOURCE_SCORE_TIME_MISSING");continue;}
  const k=JSON.stringify([date,h,a,hs,as]),c=(index.get(k)??[]).filter(r=>Math.abs(Date.parse(r[2])-time)<=15*M);
  if(c.length!==1){bump(c.length?"AMBIGUOUS_MATCH":"NO_EXACT_FINAL_MATCH");continue;}
  matches.push({sourceGameId:s.game_id,sourceHomeId:hi,sourceAwayId:ai,archive:c[0],kickoffDifferenceMinutes:Math.abs(Date.parse(c[0][2])-time)/M});
 }
 const archiveCounts=new Map(),sourceToArchive=new Map(),archiveToSource=new Map();
 for(const m of matches){
  archiveCounts.set(m.archive[0],(archiveCounts.get(m.archive[0])??0)+1);
  for(const [x,y] of [[m.sourceHomeId,m.archive[3]],[m.sourceAwayId,m.archive[4]]]){
   const a=sourceToArchive.get(x)??new Set(),b=archiveToSource.get(y)??new Set();a.add(y);b.add(x);sourceToArchive.set(x,a);archiveToSource.set(y,b);
  }
 }
 const valid=matches.filter(m=>{
  if(archiveCounts.get(m.archive[0])!==1){bump("ARCHIVE_MATCH_AMBIGUOUS");return false;}
  if([[m.sourceHomeId,m.archive[3]],[m.sourceAwayId,m.archive[4]]].some(([x,y])=>sourceToArchive.get(x).size!==1||archiveToSource.get(y).size!==1)){bump("TEAM_ID_CONFLICT");return false;}return true;
 });
 return {matches:valid,reasons:reason,sourceRows:source.length,archiveRows:snapshot.rows.length};
}
function batting(r){
 return {id:r.player_id,name:r.player_name_jap??null,actualStarter:C(r.batting_GS)===1,runs:C(r.batting_R),...battingMetrics({atBats:C(r.batting_AB),hits:C(r.batting_H),baseOnBalls:C(r.batting_BB),hitByPitch:C(r.batting_HBP),sacFlies:C(r.batting_SF),doubles:C(r.batting_2B),triples:C(r.batting_3B),homeRuns:C(r.batting_HR),plateAppearances:C(r.batting_PA),strikeOuts:C(r.batting_SO)})};
}
function pitcher(r){
 const order=C(r.pitcher_order_number);
 return {id:r.player_id,name:r.player_name_jap??null,order,role:order===1?"ACTUAL_STARTER":"ACTUAL_RELIEF",...pitchingMetrics({inningsPitched:r.pitching_IP_str,earnedRuns:C(r.pitching_ER),hits:C(r.pitching_H),baseOnBalls:C(r.pitching_BB),strikeOuts:C(r.pitching_SO),runs:C(r.pitching_R),homeRuns:C(r.pitching_HR),numberOfPitches:C(r.pitching_PI)})};
}
export function matchPlayerRows(m,rows){
 const [id,date,start,h,a,hs,as]=m.archive;
 if(!rows.length||rows.some(r=>r.game_id!==m.sourceGameId||String(r.game_date).slice(0,10)!==date||!r.player_id||![m.sourceHomeId,m.sourceAwayId].includes(C(r.team_id))))throw Error("PLAYER_GAME_IDENTITY");
 if(new Set(rows.map(r=>r.team_id+"|"+r.player_id)).size!==rows.length)throw Error("PLAYER_DUPLICATE");
 const sides={};
 for(const [side,sourceId,teamId,score,allowed] of [["home",m.sourceHomeId,h,hs,as],["away",m.sourceAwayId,a,as,hs]]){
  const g=rows.filter(r=>C(r.team_id)===sourceId);
  const bat=g.filter(r=>C(r.batting_G)===1).map(batting),pit=g.filter(r=>C(r.pitching_G)===1).map(pitcher).sort((a,b)=>a.order-b.order);
  if(!bat.length||!pit.length||pit[0].order!==1||pit.some(p=>!Number.isInteger(p.order)||p.order<1)||new Set(pit.map(p=>p.order)).size!==pit.length)throw Error("PLAYER_ROLE");
  if(bat.some(p=>p.runs===null)||pit.some(p=>p.runs===null)||bat.reduce((n,p)=>n+p.runs,0)!==score||pit.reduce((n,p)=>n+p.runs,0)!==allowed)throw Error("PLAYER_SCORE_RECONCILIATION");
  const rp=pit.slice(1),sums=key=>rp.every(p=>Number.isInteger(p[key]))?rp.reduce((n,p)=>n+p[key],0):null;
  sides[side]={teamId,actualStarter:pit[0],actualStartingBatters:bat.filter(x=>x.actualStarter).map(x=>x.id),batting:bat,pitching:pit,relief:{appearances:rp.length,outs:sums("outs"),pitches:sums("pitches"),earnedRuns:sums("er")}};
 }
 return {archiveGameId:id,sourceGameId:m.sourceGameId,date,reportedStart:start,kickoffDifferenceMinutes:m.kickoffDifferenceMinutes,availability:"POSTGAME_ONLY",historicalPregameLineupProven:false,...sides};
}
// Aggregate only previous calendar dates whose source records are present.
// No missing record is silently interpreted as a zero-pitch day.
export function bullpenCoverage(snapshot,boxes){
 const byId=new Map(boxes.map(b=>[b.archiveGameId,b])),result=[];
 for(const g of snapshot.rows){
  const day=Date.parse(g[1]+"T00:00:00Z"),sides={};
  for(const [side,team] of [["home",g[3]],["away",g[4]]]){
   const prior=snapshot.rows.filter(r=>[r[3],r[4]].includes(team)&&Date.parse(r[1]+"T00:00:00Z")>=day-3*D&&r[1]<g[1]);
   const b=prior.map(r=>{const x=byId.get(r[0]);return x?(x.home.teamId===team?x.home:x.away):null;});
   const complete=b.every(x=>x&&Number.isInteger(x.relief.pitches));
   sides[side]={expectedGames:prior.length,observedGames:b.filter(Boolean).length,complete,reliefPitches:complete?b.reduce((n,x)=>n+x.relief.pitches,0):null};
  }
  result.push({gameId:g[0],date:g[1],asOfMs:Date.parse(g[2])-65*M,previousCalendarDays:3,simulatedAvailability:true,...sides});
 }
 return result;
}
async function run(dir){
 const summary=[];
 for(const season of [2025,2026]){
  const url="https://github.com/armstjc/Nippon-Baseball-Data-Repository/releases/download/schedule/"+season+"_npb_schedule.csv";
  const res=await fetch(url,{signal:AbortSignal.timeout(30000),cache:"no-store"});if(!res.ok)throw Error("NPB_SCHEDULE_HTTP_"+res.status);
  const raw=await res.text(),archive=JSON.parse(readFileSync(new URL("./history/npb-"+season+"-season-review.json",import.meta.url),"utf8"));
  const map=matchNpbSchedule(archive,parseCsv(raw)),groups=new Map();
  for(const file of readdirSync(dir).filter(f=>f.startsWith("npb-"+season+"-")&&f.endsWith("-game-stats.csv")))for(const row of parseCsv(readFileSync(dir+"/"+file,"utf8"))){const a=groups.get(row.game_id)??[];a.push(row);groups.set(row.game_id,a);}
  const accepted=[],reasons={};
  for(const m of map.matches){try{accepted.push(matchPlayerRows(m,groups.get(m.sourceGameId)??[]));}catch(e){const k=String(e.message??e);reasons[k]=(reasons[k]??0)+1;}}
  const fatigue=bullpenCoverage(archive,accepted),count=(pred)=>accepted.reduce((n,b)=>n+Number(pred(b.home))+Number(pred(b.away)),0);
  const report={season,source:url,sourceSha256:hash(raw),sourceRows:map.sourceRows,archiveRows:map.archiveRows,matchedSchedules:map.matches.length,acceptedGames:accepted.length,sourcePlayerGames:groups.size,matchReasons:map.reasons,playerReasons:reasons,starterRows:accepted.length*2,actualStartingBatterSides:count(x=>x.actualStartingBatters.length===9),battingRows:accepted.reduce((n,b)=>n+b.home.batting.length+b.away.batting.length,0),pitchingRows:accepted.reduce((n,b)=>n+b.home.pitching.length+b.away.pitching.length,0),reliefRows:accepted.reduce((n,b)=>n+b.home.relief.appearances+b.away.relief.appearances,0),completeBullpen3DaySides:fatigue.reduce((n,b)=>n+Number(b.home.complete&&b.home.expectedGames>0)+Number(b.away.complete&&b.away.expectedGames>0),0),trainingApproved:false};
  summary.push(report);
  writeFileSync(dir+"/npb-"+season+"-schedule-source.csv",raw,{flag:"wx"});
  writeFileSync(dir+"/npb-"+season+"-identity-player-review.json",JSON.stringify({schema:"npb-player-identity-review-v1",report,boxes:accepted,fatigue,trainingApproved:false})+"\n",{flag:"wx"});
 }
 writeFileSync(dir+"/npb-identity-summary.json",JSON.stringify(summary)+"\n",{flag:"wx"});
 console.log("NPB_IDENTITY_REVIEW "+JSON.stringify(summary));
 if(summary.some(x=>x.acceptedGames===0))process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run(process.argv[2]??"/tmp/baseball-player-evidence");
