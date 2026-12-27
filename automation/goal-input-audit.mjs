// Read-only archive audit. Reports actual official baseline and prospectively
// locked candidate metrics separately. Does not reconstruct historical PRE.
import fs from 'node:fs';
import {getRecords} from './logic.mjs';
import {assessTrackerRestore} from './official-pre-audit.mjs';
import {buildDrawCalibrationHistory} from './official-handicap-shadow.mjs';
import {evaluateGoals} from './goal-input-shadow.mjs';
const [statePath,publicPath,ledgerPath,outPath]=process.argv.slice(2);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),state=read(statePath),pub=read(publicPath),ledger=read(ledgerPath),integrity=assessTrackerRestore(state,pub);
if(!integrity.ok)throw Error('RESTORE_INTEGRITY_FAILED');
const rows=getRecords(state),proof=buildDrawCalibrationHistory(rows,ledger,Date.now()),ids=new Set(proof.map(x=>x.recordId)),soccer=rows.filter(r=>r.sport==='축구'),verified=soccer.filter(r=>ids.has(r.id)),F=Number.isFinite;
const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
const ready=r=>r.footballPre?.homeRecentSample>=5&&r.footballPre?.awayRecentSample>=5;
const metrics=rs=>{
 const r=rs.filter(r=>[r.footballPre?.expectedHome,r.footballPre?.expectedAway,r.result?.homeScore,r.result?.awayScore].every(F));
 const errors=r.map(x=>{const h=x.footballPre.expectedHome,a=x.footballPre.expectedAway,y=x.result.homeScore,z=x.result.awayScore;return [Math.abs(h-y),Math.abs(a-z),Math.abs(h+a-y-z),Math.abs(h-a-y+z)];});
 return {fixtures:r.length,mae:[0,1,2,3].map(i=>mean(errors.map(x=>x[i])))};
};
const source=soccer.filter(r=>['home','away'].every(s=>r.footballPre?.independentFormEvidence?.[s]?.source==='official-espn-form-v1'));
const ten=source.filter(r=>['home','away'].every(s=>r.footballPre.independentFormEvidence[s].eventIds?.length>=10));
const historicalTrace=0; // prior snapshots do not store complete source scores / stage trace
const report={integrity:{ok:true,publishedCount:integrity.publishedCount,restoredCount:integrity.restoredCount,shadowIntegrity:integrity.shadowIntegrity},coverage:{footballPre:soccer.length,bothFive:soccer.filter(ready).length,bothIndependentForm:source.length,bothTenEvidence:ten.length,strictVerified:verified.length,historicalFullTrace:historicalTrace},baseline:{all:metrics(verified),ready:metrics(verified.filter(ready)),insufficient:metrics(verified.filter(r=>!ready(r)))},research:evaluateGoals(state.meta?.officialGoalInputShadow,rows,proof),officialChanged:false,autoPromote:false};
fs.writeFileSync(outPath,JSON.stringify(report,null,2));console.log('GOAL_INPUT_AUDIT',JSON.stringify(report));
