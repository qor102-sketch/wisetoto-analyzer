// Research-only repair of one official schedule/actual-start discrepancy.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {validateSeason} from "./baseball-season-archive.mjs";
import {parseCsv,matchPlayerRows} from "./npb-player-identity.mjs";
import {parseOfficialNpbMonth} from "./npb-source-correction.mjs";
const sha=x=>createHash("sha256").update(x).digest("hex");
const read=(d,n)=>JSON.parse(readFileSync(d+"/"+n,"utf8"));
const write=(d,n,x)=>writeFileSync(d+"/"+n,JSON.stringify(x)+"\n",{flag:"wx"});
export const exceptional={id:"2025032900109",sourceGameId:"2021029045",date:"2025-03-29",scheduledStart:"2025-03-29T14:00:00+09:00",actualStart:"2025-03-29T14:30:00+09:00",homeId:3003,awayId:3005,homeRuns:0,awayRuns:1,officialSchedule:"https://npb.jp/games/2025/schedule_03_detail.html",officialResult:"https://npb.jp/bis/2025/games/s2025032900109.html"};
export function repairOne(original,review,source,officialRows,actualHtml){
 const x=exceptional,missing=original.rows.filter(r=>!review.corrected.rows.some(c=>c[0]===r[0]));
 if(missing.length!==1||missing[0][0]!==x.id||JSON.stringify(missing[0].slice(3))!==JSON.stringify([x.awayId,x.homeId,x.awayRuns,x.homeRuns]))throw Error("UNEXPECTED_ORIGINAL_GAP");
 const proof=officialRows.filter(p=>p.date===x.date&&p.homeId===x.homeId&&p.awayId===x.awayId&&p.homeRuns===x.homeRuns&&p.awayRuns===x.awayRuns&&p.scheduledStart===x.scheduledStart);
 const text=actualHtml.replace(/<[^>]*>/g," ").normalize("NFKC").replace(/\s+/g," ");
 if(proof.length!==1||!/開始\s*14\s*:\s*30/.test(text)||!text.includes("横浜DeNA")||!text.includes("中日"))throw Error("OFFICIAL_DELAY_NOT_CONFIRMED");
 const s=source.filter(r=>r.game_id===x.sourceGameId);
 if(s.length!==1||s[0].season!=="2025"||s[0].game_state!=="2"||s[0].home_team_id!=="3"||s[0].away_team_id!=="4"||s[0].home_score!=="0"||s[0].away_score!=="1"||Date.parse(s[0].game_date)!==Date.parse(x.actualStart))throw Error("THIRD_PARTY_DELAY_NOT_CONFIRMED");
 const row=[x.id,x.date,x.scheduledStart,x.homeId,x.awayId,x.homeRuns,x.awayRuns];
 const corrected={...review.corrected,rows:[...review.corrected.rows,row],exceptionalDelay:{...x,actualResultSha256:sha(actualHtml),cutoffUsesScheduledStart:true}};
 validateSeason(corrected);
 return {corrected,match:{sourceGameId:x.sourceGameId,sourceHomeId:3,sourceAwayId:4,archive:row,kickoffDifferenceMinutes:30},original:missing[0]};
}
async function get(url){const r=await fetch(url,{signal:AbortSignal.timeout(20000),cache:"no-store"});if(!r.ok)throw Error("NPB_HTTP_"+r.status);return await r.text();}
export async function repairDirectory(dir){
 const original=JSON.parse(readFileSync(new URL("./history/npb-2025-season-review.json",import.meta.url),"utf8")),review=read(dir,"npb-2025-corrected-schedule-review.json");
 const [schedule,result]=await Promise.all([get(exceptional.officialSchedule),get(exceptional.officialResult)]);
 const fix=repairOne(original,review,parseCsv(readFileSync(dir+"/npb-2025-schedule-source.csv","utf8")),parseOfficialNpbMonth(schedule,2025,3,original.teams),result);
 const player=read(dir,"npb-2025-corrected-player-review.json"),rows=parseCsv(readFileSync(dir+"/npb-2025-03-game-stats.csv","utf8")).filter(r=>r.game_id===exceptional.sourceGameId);
 let box=null,playerError=null;try{box=matchPlayerRows(fix.match,rows);}catch(e){playerError=String(e.message??e);}
 const boxes=box?[...player.boxes,box]:player.boxes;
 write(dir,"npb-2025-schedule-validated-v2.json",fix.corrected);
 write(dir,"npb-2025-players-validated-v2.json",{boxes,trainingApproved:false});
 const report={schedule:validateSeason(fix.corrected),matchedPlayerGames:boxes.length,addedBox:!!box,playerError,officialScheduleSha256:sha(schedule),officialResultSha256:sha(result),originalPreserved:true,actualStart:exceptional.actualStart,scheduledStart:exceptional.scheduledStart};
 write(dir,"npb-delay-repair-summary.json",report);console.log("NPB_DELAY_REPAIR "+JSON.stringify(report));return report;
}
