// Exact archived MLB source, separately audited. No settlement, no live alias guess.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {scoringModel} from "./sport-specific.mjs";
const D=86400000,M=60000,F=Number.isFinite;
const SHA="e76229e5962317ec0a9a20d0ad50fe9bc35147a6398a87298755643974b305e5";
const SOURCE="https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&startDate=2026-05-01&endDate=2026-05-31";
const IDS=new Set([108,109,110,111,112,113,114,115,116,117,118,119,120,121,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,158]);
const norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
const round=x=>Number(x.toFixed(6));
export function validateMlbSnapshot(snapshot){
 if(snapshot?.schema!=="mlb-history-review-v1"||snapshot.source!==SOURCE||snapshot.start!=="2026-05-01"||snapshot.end!=="2026-05-31"||snapshot.retrievedAt!==1796519838848||snapshot.trainingApproved!==false||snapshot.sha256!==SHA||snapshot.rejected!==7||snapshot.duplicates!==0||!Array.isArray(snapshot.rows)||snapshot.rows.length!==419)throw Error("MLB_ARCHIVE_METADATA");
 if(createHash("sha256").update(JSON.stringify(snapshot.rows)).digest("hex")!==SHA)throw Error("MLB_ARCHIVE_DIGEST");
 const seen=new Set(),events=new Set(),teams=new Map(),names=new Map(),counts=new Map();
 for(const r of snapshot.rows){
  const t=Date.parse(r.kickoff),d=Date.parse(r.officialDate+"T00:00:00Z"),event=JSON.stringify([r.homeId,r.awayId,r.kickoff]);
  if(!Number.isInteger(r.gamePk)||seen.has(r.gamePk)||events.has(event)||!F(t)||!F(d)||new Date(t).toISOString().replace(".000Z","Z")!==r.kickoff||
    new Date(d).toISOString().slice(0,10)!==r.officialDate||r.officialDate<snapshot.start||r.officialDate>snapshot.end||
    t<d||t>=d+2*D||t+2*D>snapshot.retrievedAt||r.homeId===r.awayId||
    ![r.homeRuns,r.awayRuns].every(v=>Number.isInteger(v)&&v>=0&&v<=40)||r.homeRuns===r.awayRuns)throw Error("MLB_ARCHIVE_ROW");
  seen.add(r.gamePk);events.add(event);
  for(const side of ["home","away"]){
   const id=r[side+"Id"],name=r[side],n=norm(name);
   if(!IDS.has(id)||!n||(teams.has(id)&&teams.get(id)!==name)||(names.has(n)&&names.get(n)!==id))throw Error("MLB_ARCHIVE_TEAM_ID");
   teams.set(id,name);names.set(n,id);counts.set(id,(counts.get(id)??0)+1);
  }
 }
 if(teams.size!==30)throw Error("MLB_ARCHIVE_TEAM_COVERAGE");
 return {rows:snapshot.rows.length,teams:teams.size,uniqueGameIds:seen.size,uniqueEvents:events.size,teamGamesMin:Math.min(...counts.values()),teamGamesMax:Math.max(...counts.values()),sha256:SHA,offlineResearchEligible:true,liveMappingApproved:false};
}
export function archivedMlb(){const data=JSON.parse(readFileSync(new URL("./history/mlb-2026-05-original.json",import.meta.url),"utf8"));validateMlbSnapshot(data);return data;}
function feature(r,knownAt){return {sport:"야구",league:"MLB",home:r.home,away:r.away,startMs:Date.parse(r.kickoff),featureDateOnly:true,knownAt,sourceGamePk:r.gamePk,final:{homeScore:r.homeRuns,awayScore:r.awayRuns}};}
// Offline only: simulate two-day availability, because the archive was retrieved
// in December, not at historical kickoff. No claim of real-time availability.
export function offlineMlbValidation(snapshot){
 const audit=validateMlbSnapshot(snapshot),rows=[...snapshot.rows].sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff)||a.gamePk-b.gamePk);
 const eligible=rows.filter(r=>r.officialDate>="2026-05-15");let n=0,hits=0,homeHits=0,bs=0,homeBs=0,loss=0,homeLoss=0;
 for(const r of eligible){
  const kickoff=Date.parse(r.kickoff),asOf=kickoff-65*M;
  const prior=rows.filter(p=>Date.parse(p.kickoff)+2*D<=asOf).map(p=>feature(p,Date.parse(p.kickoff)+2*D));
  const p=scoringModel({sport:"야구",league:"MLB",home:r.home,away:r.away},prior,asOf);
  if(!p)continue;
  // Baseline uses the same strictly prior history and weak 20-game 50% shrink.
  const baseline=(prior.filter(p=>p.final.homeScore>p.final.awayScore).length+10)/(prior.length+20);
  const y=Number(r.homeRuns>r.awayRuns),q=p.prob.win;
  n++;hits+=Number(Number(q>=.5)===y);homeHits+=Number(Number(baseline>=.5)===y);
  bs+=2*(q-y)**2;homeBs+=2*(baseline-y)**2;
  loss-=Math.log(y?q:1-q);homeLoss-=Math.log(y?baseline:1-baseline);
 }
 const metric=(h,b,l)=>({graded:n,hits:h,hitRate:n?round(h/n):null,brier:n?round(b/n):null,logLoss:n?round(l/n):null});
 return {audit,evaluationStart:"2026-05-15",evaluationEnd:snapshot.end,eligible:eligible.length,skipped:eligible.length-n,model:metric(hits,bs,loss),matchedPriorHomeBaseline:metric(homeHits,homeBs,homeLoss),marketOddsAvailable:false,roi:null,simulatedPriorAvailability:true,liveTrainingEnabled:false};
}
// A prospective feature preview is only allowed after real retrieval. Current
// Betman MLB names are not audited; do not wire this helper into production.
export function previewMlbFeatures(snapshot,fixture,asOf){
 validateMlbSnapshot(snapshot);
 if(!F(asOf)||asOf<snapshot.retrievedAt||fixture?.sport!=="야구"||norm(fixture.league)!=="mlb")return null;
 const names=new Map(snapshot.rows.flatMap(r=>[[norm(r.home),r.home],[norm(r.away),r.away]]));
 const home=names.get(norm(fixture.home)),away=names.get(norm(fixture.away));
 if(!home||!away||home===away)return null;
 return {fixture:{...fixture,home,away,league:"MLB"},rows:snapshot.rows.filter(r=>Date.parse(r.kickoff)+2*D<=asOf&&Date.parse(r.kickoff)>=asOf-450*D).map(r=>feature(r,snapshot.retrievedAt)),reviewOnly:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log("MLB_ARCHIVE_VALIDATION "+JSON.stringify(offlineMlbValidation(archivedMlb())));
