// Non-overlapping June retrospective holdout, fixed candidate from PR #76.
// Review only; historical 48h availability is simulated, not observed.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {archivedMlb,validateMlbSnapshot} from "./mlb-history-training.mjs";
import {scoringModel} from "./sport-specific.mjs";
const DAY=86400000,MIN=60000,START="2026-06-01",END="2026-06-30";
const SOURCE="https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&startDate="+START+"&endDate="+END;
const round=x=>Number(x.toFixed(6));
export function auditJune(may,june){
 validateMlbSnapshot(may);
 if(june?.schema!=="mlb-history-review-v1"||june.source!==SOURCE||june.start!==START||june.end!==END||
    !Number.isFinite(june.retrievedAt)||june.retrievedAt<Date.parse(END)+3*DAY||june.trainingApproved!==false||
    !Number.isInteger(june.rejected)||june.rejected<0||!Number.isInteger(june.duplicates)||june.duplicates<0||!Array.isArray(june.rows)||!june.rows.length)
  throw Error("JUNE_METADATA");
 if(createHash("sha256").update(JSON.stringify(june.rows)).digest("hex")!==june.sha256)throw Error("JUNE_DIGEST");
 // Acquisition quarantines all occurrences of repeated accepted game IDs.
 // Retained rows must still have unique IDs/events; the quarantine count is disclosed.
 const canonical=new Map(may.rows.flatMap(r=>[[r.homeId,r.home],[r.awayId,r.away]]));
 const ids=new Set(may.rows.map(r=>r.gamePk)),events=new Set(may.rows.map(r=>JSON.stringify([r.homeId,r.awayId,r.kickoff]))),covered=new Set();
 for(const r of june.rows){
  const t=Date.parse(r.kickoff),d=Date.parse(r.officialDate+"T00:00:00Z"),event=JSON.stringify([r.homeId,r.awayId,r.kickoff]);
  if(!Number.isInteger(r.gamePk)||ids.has(r.gamePk)||events.has(event)||!Number.isFinite(t)||!Number.isFinite(d)||
    new Date(t).toISOString().replace(".000Z","Z")!==r.kickoff||new Date(d).toISOString().slice(0,10)!==r.officialDate||
    r.officialDate<START||r.officialDate>END||t<d||t>=d+2*DAY||t+2*DAY>june.retrievedAt||
    r.homeId===r.awayId||!canonical.has(r.homeId)||!canonical.has(r.awayId)||canonical.get(r.homeId)!==r.home||canonical.get(r.awayId)!==r.away||
    ![r.homeRuns,r.awayRuns].every(v=>Number.isInteger(v)&&v>=0&&v<=40)||r.homeRuns===r.awayRuns)throw Error("JUNE_ROW_IDENTITY");
  ids.add(r.gamePk);events.add(event);covered.add(r.homeId);covered.add(r.awayId);
 }
 if(covered.size!==30)throw Error("JUNE_TEAM_COVERAGE");
 const history=[...may.rows,...june.rows].sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff)||a.gamePk-b.gamePk);
 const sums=Object.fromEntries(["rawV5","priorHome","fixedHalfShrink"].map(k=>[k,{hits:0,brier:0,logLoss:0}]));
 let n=0;
 for(const r of june.rows){
  const asOf=Date.parse(r.kickoff)-65*MIN;
  const prior=history.filter(p=>Date.parse(p.kickoff)+2*DAY<=asOf).map(p=>({sport:"야구",league:"MLB",home:p.home,away:p.away,startMs:Date.parse(p.kickoff),featureDateOnly:true,knownAt:Date.parse(p.kickoff)+2*DAY,final:{homeScore:p.homeRuns,awayScore:p.awayRuns}}));
  const model=scoringModel({sport:"야구",league:"MLB",home:r.home,away:r.away},prior,asOf);if(!model)continue;
  const rawV5=model.prob.win,priorHome=(prior.filter(p=>p.final.homeScore>p.final.awayScore).length+10)/(prior.length+20);
  const y=Number(r.homeRuns>r.awayRuns);
  for(const [k,p] of Object.entries({rawV5,priorHome,fixedHalfShrink:(rawV5+priorHome)/2})){
   if(!Number.isFinite(p)||p<=0||p>=1)throw Error("JUNE_PROBABILITY");
   const s=sums[k];s.hits+=Number(Number(p>=.5)===y);s.brier+=2*(p-y)**2;s.logLoss-=Math.log(y?p:1-p);
  }
  n++;
 }
 const metrics=Object.fromEntries(Object.entries(sums).map(([k,s])=>[k,{graded:n,hits:s.hits,hitRate:n?round(s.hits/n):null,brier:n?round(s.brier/n):null,logLoss:n?round(s.logLoss/n):null}]));
 return {schema:"mlb-june-holdout-v1",start:START,end:END,mayRows:may.rows.length,juneRows:june.rows.length,teams:covered.size,sha256:june.sha256,rejected:june.rejected,quarantinedDuplicateIds:june.duplicates,graded:n,skipped:june.rows.length-n,metrics,shrinkWeight:.5,cutoffMinutes:65,simulatedAvailabilityHours:48,retrospective:true,nonOverlappingEvaluation:true,liveTrainingEnabled:false,officialChanged:false,roi:null};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const june=JSON.parse(readFileSync(process.argv[2],"utf8"));
 console.log("MLB_JUNE_HOLDOUT "+JSON.stringify(auditJune(archivedMlb(),june)));
}
