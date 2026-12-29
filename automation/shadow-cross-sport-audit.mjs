// Read-only audit of actual archived non-soccer PRE fields, never new predictions.
// Full historical quote vectors are not reconstructed from the selected price.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [checkout,statePath]=process.argv.slice(2),lib=path.join(checkout,'WisetotoAnalyzer-LiveFree','src/lib');
const {marketSequence,consistentNumber,uniqueQuote,quoteReady,decimal,timestamp}=await import(pathToFileURL(path.join(lib,'market-input-guard.mjs')));
const {scorePlausibility}=await import(pathToFileURL(path.join(lib,'postmatch-guards.mjs')));
const {getRecords}=await import(pathToFileURL(path.join(checkout,'automation/logic.mjs')));
const state=JSON.parse(fs.readFileSync(statePath,'utf8')),records=getRecords(state),bySport={},issues=[];
const id=q=>({win:'home',lose:'away',home:'home',away:'away',draw:'draw',over:'over',under:'under',odd:'odd',even:'even'})[q.side]??(/^(승|홈)/.test(q.label)?'home':/^(패|원정)/.test(q.label)?'away':/^(무|1)$/.test(q.label)?'draw':/언더|under/i.test(q.label)?'under':/오버|over/i.test(q.label)?'over':q.label==='홀'?'odd':q.label==='짝'?'even':null);
for(const r of records.filter(x=>x.sport!=='축구')){
 const b=bySport[r.sport]??={fixtures:0,markets:0,validSelectedFields:0,partialQuoteBlocked:0,completeHistoricalQuote:0,invalidFinalScore:0};b.fixtures++;
 const ts=timestamp(r.startMs),cs=timestamp(r.capturedAt),rows=r.marketResults??[],snapshots=rows.map(m=>m.marketSnapshot??{});
 if(r.verificationStatus==='VERIFIED'&&!scorePlausibility(r.sport,r.result?.homeScore,r.result?.awayScore).ok){b.invalidFinalScore++;issues.push({sport:r.sport,id:r.id,reason:'EXISTING_FINAL_SCORE_REVIEW'});}
 for(const m of rows){
  b.markets++;const q=m.marketSnapshot??{},line=consistentNumber([q.line,q.handicap,q.baseValue,q.value,q.standard,q.criterion,q.point]);
  const valid=ts!==null&&cs!==null&&cs<ts&&marketSequence(q)!==null&&'seq:'+marketSequence(q)===m.key&&uniqueQuote(q,snapshots)&&decimal(m.odds)>1&&(!['handicap','total'].includes(q.type)||line!==null&&Number.isInteger(line*2)&& (q.type!=='total'||line>=0));
  if(valid)b.validSelectedFields++;else issues.push({sport:r.sport,id:r.id,key:m.key,reason:'SELECTED_PRE_FIELD_INVALID'});
  // Partial input using only actually saved selected price; never impute opponents' prices.
  const partial={...q,selections:[{label:m.pick,odds:m.odds}]};
  if(!quoteReady(partial,r.sport,id,line))b.partialQuoteBlocked++;
  if(Array.isArray(q.selections)&&q.selections.length>1)b.completeHistoricalQuote++;
 }
}
const report={bySport,issues,officialChanged:false,scope:'archive_selected_fields_and_incomplete_quote_guard_not_complete_market_replay'};
console.log('CROSS_SPORT_ARCHIVE_AUDIT',JSON.stringify(report));if(process.env.CROSS_SPORT_REPORT)fs.writeFileSync(process.env.CROSS_SPORT_REPORT,JSON.stringify(report,null,2)+'\n');
