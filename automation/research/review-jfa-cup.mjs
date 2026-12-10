import {readFileSync,writeFileSync} from "node:fs";
import {parseOfficialCup,linkCup} from "./jfa-cup-review.mjs";
const [lp,ap,pp,out]=process.argv.slice(2),ledger=JSON.parse(readFileSync(lp)),archive=JSON.parse(readFileSync(ap)).archive,probe=JSON.parse(readFileSync(pp));
if(probe.schema!=="jfa-source-probe-v1"||!Array.isArray(probe.rows))throw Error("PROBE_SCHEMA");
const rows=[],rejected=[];
for(const r of probe.rows)try{const p=parseOfficialCup(r,archive,Date.parse(probe.retrievedAt));rows.push({...p,link:linkCup(p,ledger.records)});}catch(e){rejected.push({n:r.n,reason:String(e.message??e)});}
const summary={schema:"jfa-cup-regulation-review-v1",source:"https://www.jfa.jp/match/emperorscup_2026/schedule_result/",retrievedAt:probe.retrievedAt,verified:rows.length,rejected:rejected.length,extraTime:rows.filter(r=>r.extraTime).length,penalties:rows.filter(r=>r.penalties).length,linkedLedger:rows.filter(r=>r.link.key).length,pendingEvidence:rows.filter(r=>r.link.status==="PENDING_REGULATION_EVIDENCE").length,existingConflicts:rows.filter(r=>r.link.status==="EXISTING_RESULT_CONFLICT").length,bothSourceTeamIds:rows.filter(r=>r.homeId&&r.awayId).length,sourceTeams:new Set(rows.flatMap(r=>[r.home,r.away])).size,officialChanged:false,trainingApproved:false,settlementNotInferred:true};
writeFileSync(out,JSON.stringify({summary,rows,rejected},null,2)+"\n");console.log("JFA_CUP_REVIEW "+JSON.stringify({summary,rejected}));
