// Repair review only: preserve the original reversed/placeholder-time archive.
import {readFileSync,writeFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {validateSeason} from "./baseball-season-archive.mjs";
import {parseCsv,teamLookup,resolve,matchPlayerRows,bullpenCoverage} from "./npb-player-identity.mjs";
const hash=x=>createHash("sha256").update(x).digest("hex");
const norm=x=>String(x??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const strip=s=>s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;|&#xA0;/gi," ").replace(/&amp;/gi,"&").replace(/&minus;|&#8722;/gi,"-").replace(/\s+/g," ").trim().normalize("NFKC");
const score=x=>/^\d+$/.test(String(x??""))&&Number(x)<=40?Number(x):null;
const key=(d,h,a,hs,as)=>JSON.stringify([d,h,a,hs,as]);
export function parseOfficialNpbMonth(html,season,month,teams){
 const lookup=teamLookup(teams),rows=[],seen=new Set();let date=null;
 for(const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=[...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>strip(x[1]));
  if(!cells.length)continue;
  const day=cells[0].match(/^(\d{1,2})\s*\/\s*(\d{1,2})(?:\s|\(|$)/);
  if(day){date=Number(day[1])===month?season+"-"+String(month).padStart(2,"0")+"-"+String(Number(day[2])).padStart(2,"0"):null;cells.shift();}
  if(!date)continue;
  const pairs=new Map();
  for(let i=0;i<cells.length;i++)for(let n=1;n<=Math.min(5,cells.length-i);n++){
   const t=cells.slice(i,i+n).join(" "),m=t.match(/^(.+?)\s*(\d{1,2})\s*[-－−‐–―]\s*(\d{1,2})\s*(.+?)$/);
   if(!m)continue;
   const h=lookup.get(norm(m[1])),a=lookup.get(norm(m[4])),hs=score(m[2]),as=score(m[3]);
   if(!Number.isInteger(h)||!Number.isInteger(a)||h===a||hs===null||as===null)continue;
   pairs.set(key(date,h,a,hs,as),{h,a,hs,as,end:i+n});
  }
  if(pairs.size!==1)continue;
  const p=[...pairs.values()][0],times=[...new Set(cells.slice(p.end).join(" ").match(/\b\d{1,2}:\d{2}\b/g)??[])];
  if(times.length!==1)continue;
  const [hh,mm]=times[0].split(":").map(Number);if(hh>23||mm>59)continue;
  const start=date+"T"+String(hh).padStart(2,"0")+":"+String(mm).padStart(2,"0")+":00+09:00",k=key(date,p.h,p.a,p.hs,p.as);
  if(seen.has(k))continue;seen.add(k);rows.push({date,homeId:p.h,awayId:p.a,homeRuns:p.hs,awayRuns:p.as,scheduledStart:start});
 }
 return rows;
}
export function correctedNpbReview(original,source,official){
 validateSeason(original);if(original.league!=="NPB")throw Error("NPB_REQUIRED");
 const lookup=teamLookup(original.teams),old=new Map(),proof=new Map(),sourceIds=new Map(),reasons={};
 const add=(map,k,v)=>{const a=map.get(k)??[];a.push(v);map.set(k,a);};
 const bump=k=>reasons[k]=(reasons[k]??0)+1;
 for(const r of original.rows)add(old,key(r[1],r[3],r[4],r[5],r[6]),r);
 for(const x of official)add(proof,key(x.date,x.homeId,x.awayId,x.homeRuns,x.awayRuns),x);
 for(const s of source)if(s.game_id)sourceIds.set(s.game_id,(sourceIds.get(s.game_id)??0)+1);
 const candidates=[];
 for(const s of source){
  if(String(s.season)!==String(original.season)||!["1","2","26"].includes(String(s.game_kind_id))||String(s.game_state)!=="2")continue;
  if(!s.game_id||sourceIds.get(s.game_id)!==1){bump("SOURCE_DUPLICATE");continue;}
  const h=resolve(s,"home",lookup),a=resolve(s,"away",lookup),hs=score(s.home_score),as=score(s.away_score),date=String(s.game_date).slice(0,10),hi=score(s.home_team_id)??Number(s.home_team_id),ai=score(s.away_team_id)??Number(s.away_team_id);
  if(!Number.isInteger(h)||!Number.isInteger(a)||h===a||hs===null||as===null||!Number.isInteger(hi)||!Number.isInteger(ai)||hi===ai){bump("SOURCE_IDENTITY");continue;}
  const k=key(date,h,a,hs,as),rev=key(date,a,h,as,hs),p=proof.get(k)??[],t=Date.parse(s.game_date);
  if(p.length!==1||!Number.isFinite(t)||Math.abs(Date.parse(p[0].scheduledStart)-t)>15*60000){bump("OFFICIAL_FINAL_TIME_UNCONFIRMED");continue;}
  const direct=old.get(k)??[],reverse=old.get(rev)??[];
  if(direct.length+reverse.length!==1){bump("ORIGINAL_PAIR_UNCONFIRMED");continue;}
  const prev=(direct.length?direct:reverse)[0],start=p[0].scheduledStart;
  candidates.push({sourceGameId:s.game_id,sourceHomeId:hi,sourceAwayId:ai,archive:[prev[0],date,start,h,a,hs,as],original:prev,orientation:direct.length?"UNCHANGED":"REVERSED",kickoffDifferenceMinutes:Math.abs(Date.parse(start)-t)/60000});
 }
 const byOriginal=new Map(),s2a=new Map(),a2s=new Map();
 for(const c of candidates){add(byOriginal,c.archive[0],c);for(const [s,a] of [[c.sourceHomeId,c.archive[3]],[c.sourceAwayId,c.archive[4]]]){add(s2a,s,a);add(a2s,a,s);}}
 const matches=candidates.filter(c=>{if(byOriginal.get(c.archive[0]).length!==1||[[c.sourceHomeId,c.archive[3]],[c.sourceAwayId,c.archive[4]]].some(([s,a])=>new Set(s2a.get(s)).size!==1||new Set(a2s.get(a)).size!==1)){bump("CROSS_ID_CONFLICT");return false;}return true;});
 return {matches,reasons,officialRows:official.length,originalRows:original.rows.length,correctedRows:matches.length,reversed:matches.filter(x=>x.orientation==="REVERSED").length,placeholderStartChanged:matches.filter(x=>x.original[2]!==x.archive[2]).length};
}
async function run(dir){
 const reports=[];
 for(const season of [2025,2026]){
  const original=JSON.parse(readFileSync(new URL("./history/npb-"+season+"-season-review.json",import.meta.url),"utf8"));
  const source=readFileSync(dir+"/npb-"+season+"-schedule-source.csv","utf8"),proof=[],sources=[],failures=[];
  for(let month=3;month<=10;month++){
   const url="https://npb.jp/games/"+season+"/schedule_"+String(month).padStart(2,"0")+"_detail.html";
   try{const res=await fetch(url,{signal:AbortSignal.timeout(20000),cache:"no-store"});if(!res.ok)throw Error("HTTP_"+res.status);const html=await res.text(),rows=parseOfficialNpbMonth(html,season,month,original.teams);if(!rows.length)throw Error("NO_OFFICIAL_ROWS");proof.push(...rows);sources.push({url,sha256:hash(html),rows:rows.length});}catch(e){failures.push({url,reason:String(e.message??e)});}
   await new Promise(r=>setTimeout(r,250));
  }
  const review=correctedNpbReview(original,parseCsv(source),proof),groups=new Map();
  for(const f of readdirSync(dir).filter(f=>f.startsWith("npb-"+season+"-")&&f.endsWith("-game-stats.csv")))for(const r of parseCsv(readFileSync(dir+"/"+f,"utf8"))){const g=groups.get(r.game_id)??[];g.push(r);groups.set(r.game_id,g);}
  const boxes=[],playerReasons={};
  for(const m of review.matches){try{boxes.push(matchPlayerRows(m,groups.get(m.sourceGameId)??[]));}catch(e){const k=String(e.message??e);playerReasons[k]=(playerReasons[k]??0)+1;}}
  const corrected={schema:"baseball-season-review-v1",league:"NPB",season,sourceTier:"official NPB schedule + SPAIA schedule + exact original team-score pair",sourceScheduleSha256:hash(source),officialSources:sources,originalPreserved:true,retrievedAt:new Date().toISOString(),trainingApproved:false,columns:original.columns,teams:original.teams,rows:review.matches.map(x=>x.archive)};
  let complete=false;try{validateSeason(corrected);complete=true;}catch{}
  const fatigue=complete?bullpenCoverage(corrected,boxes):[],report={season,originalRows:review.originalRows,officialRows:review.officialRows,correctedRows:review.correctedRows,reversed:review.reversed,placeholderStartChanged:review.placeholderStartChanged,fullScheduleValidated:complete,officialSources:sources,officialFailures:failures,reasons:review.reasons,playerReasons,matchedPlayerGames:boxes.length,starterRows:boxes.length*2,battingRows:boxes.reduce((n,b)=>n+b.home.batting.length+b.away.batting.length,0),pitchingRows:boxes.reduce((n,b)=>n+b.home.pitching.length+b.away.pitching.length,0),reliefRows:boxes.reduce((n,b)=>n+b.home.relief.appearances+b.away.relief.appearances,0),completeBullpen3DaySides:fatigue.reduce((n,b)=>n+Number(b.home.complete&&b.home.expectedGames>0)+Number(b.away.complete&&b.away.expectedGames>0),0),trainingApproved:false};
  reports.push(report);
  writeFileSync(dir+"/npb-"+season+"-corrected-schedule-review.json",JSON.stringify({corrected,report,mapping:review.matches.map(m=>({sourceGameId:m.sourceGameId,original:m.original,corrected:m.archive,orientation:m.orientation}))})+"\n",{flag:"wx"});
  writeFileSync(dir+"/npb-"+season+"-corrected-player-review.json",JSON.stringify({report,boxes,fatigue,trainingApproved:false})+"\n",{flag:"wx"});
 }
 writeFileSync(dir+"/npb-correction-summary.json",JSON.stringify(reports)+"\n",{flag:"wx"});
 console.log("NPB_SOURCE_CORRECTION_REVIEW "+JSON.stringify(reports));
 if(reports.some(x=>!x.fullScheduleValidated||!x.matchedPlayerGames||x.officialFailures.length))process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run(process.argv[2]??"/tmp/baseball-player-evidence");
