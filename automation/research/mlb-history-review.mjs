// Read-only MLB regular-season results acquisition; never settle Betman from this.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const D=86400000,F=Number.isFinite;
export function parseMlbSchedule(payload,{start,end,retrievedAt}){
 if(!Array.isArray(payload?.dates)||!F(retrievedAt)||!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end)throw Error("MLB_INVALID_SOURCE");
 const rows=[],ids=new Set(),duplicate=new Set();let rejected=0;
 for(const d of payload.dates)for(const g of d.games??[]){
  const date=g.officialDate,t=Date.parse(g.gameDate),h=g.teams?.home,a=g.teams?.away;
  if(g.gameType!=="R"||g.status?.abstractGameState!=="Final"||g.status?.codedGameState!=="F"||
   g.status?.detailedState!=="Final"||!Number.isInteger(g.gamePk)||!F(t)||t+2*D>retrievedAt||
   !/^\d{4}-\d{2}-\d{2}$/.test(date??"")||date<start||date>end||
   !Number.isInteger(h?.team?.id)||!Number.isInteger(a?.team?.id)||h.team.id===a.team.id||
   ![h.score,a.score].every(x=>Number.isInteger(x)&&x>=0&&x<=40)||h.score===a.score||
   !h.team.name||!a.team.name){rejected++;continue;}
  if(ids.has(g.gamePk))duplicate.add(g.gamePk);ids.add(g.gamePk);
  rows.push({gamePk:g.gamePk,officialDate:date,kickoff:g.gameDate,homeId:h.team.id,awayId:a.team.id,home:h.team.name,away:a.team.name,homeRuns:h.score,awayRuns:a.score});
 }
 return {rows:rows.filter(r=>!duplicate.has(r.gamePk)).sort((a,b)=>a.gamePk-b.gamePk),rejected,duplicates:duplicate.size};
}
export async function fetchMlbHistory({start,end,fetchFn=fetch,now=()=>Date.now()}){
 const span=(Date.parse(end)-Date.parse(start))/D;
 if(!F(span)||span<0||span>31||Date.parse(end)+3*D>now())throw Error("MLB_HISTORICAL_WINDOW_REQUIRED");
 const url="https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&startDate="+start+"&endDate="+end;
 const res=await fetchFn(url,{signal:AbortSignal.timeout(20000),cache:"no-store"});
 if(!res.ok)throw Error("MLB_HTTP_"+res.status);
 const data=await res.json(),retrievedAt=now(),parsed=parseMlbSchedule(data,{start,end,retrievedAt});
 if(!parsed.rows.length)throw Error("MLB_NO_VERIFIED_FINALS");
 return {schema:"mlb-history-review-v1",source:url,retrievedAt,start,end,...parsed,sha256:createHash("sha256").update(JSON.stringify(parsed.rows)).digest("hex"),trainingApproved:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const snapshot=await fetchMlbHistory({start:process.argv[2],end:process.argv[3]});
 console.log("MLB_HISTORY_REVIEW "+JSON.stringify({start:snapshot.start,end:snapshot.end,rows:snapshot.rows.length,rejected:snapshot.rejected,duplicates:snapshot.duplicates,sha256:snapshot.sha256,trainingApproved:false}));
 if(process.argv[4]){const fs=await import("node:fs/promises");await fs.writeFile(process.argv[4],JSON.stringify(snapshot)+"\n",{flag:"wx"});}
}
