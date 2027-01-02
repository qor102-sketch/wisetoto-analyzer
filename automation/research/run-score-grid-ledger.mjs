// Research runner: reads one explicit prior ledger and produces a candidate
// append-only next state. Only the guarded branch workflow can persist it.
import fs from "node:fs";
import assert from "node:assert/strict";
import {liveFeed} from "../feed.mjs";
import {planScan,normalizeGame,marketAudit,formFailure,CAPTURE_BUDGET_MS} from "./score-grid-scan-plan.mjs";
import {prepareResearchForm} from "../official-form.mjs";
import {fetchDirectRange} from "./fixture-integrity.mjs";
import {buildLock,appendLock,independentlyGrade,appendResult,appendAttempt,assertLedger,assertAppendOnly,reportLedger} from "./score-grid-ledger.mjs";
const M=60000,D=86400000;
const [priorPath,officialCollectPath,officialHistoryPath,outPath,reportPath]=process.argv.slice(2);
if(!priorPath||!officialCollectPath||!officialHistoryPath||!outPath||!reportPath||new Set([priorPath,officialCollectPath,officialHistoryPath,outPath,reportPath]).size!==5)throw Error("RESEARCH_EXPLICIT_PATHS_REQUIRED");
const read=p=>fs.readFileSync(p,"utf8"),pRaw=read(priorPath),cRaw=read(officialCollectPath),hRaw=read(officialHistoryPath),prior=JSON.parse(pRaw),officialCollect=JSON.parse(cRaw),officialHistory=JSON.parse(hRaw);
assertLedger(prior);let next=prior,stage="NO_FEED",attempts=[],issues=[],eligible=0;
const runId=String(process.env.GITHUB_RUN_ID??"")+"-"+String(process.env.GITHUB_RUN_ATTEMPT??"");
if(!/^\d+-\d+$/.test(runId))throw Error("RESEARCH_WORKFLOW_RUN_ID_REQUIRED");
const feedChecks=[],resultChecks=[],began=Date.now();
const observeFeed=async phase=>{try{const x=await liveFeed(base);feedChecks.push({phase,ok:true,attempts:x.diagnostics});return x;}catch(e){feedChecks.push({phase,ok:false,attempts:e.diagnostics??[]});throw e;}};
const base="https://wisetoto-analyzer.vercel.app";
try{
 const one=await observeFeed("DISCOVERY"),at=Date.now(),plan=planScan(one.payload.games,next.locks,at);
 eligible=plan.eligible;stage=eligible?"CAPTURE_CHECKED":"NO_NEW_ELIGIBLE";
 for(const batch of plan.batches){
  if(Date.now()-began>=CAPTURE_BUDGET_MS){for(const x of batch)x.reason="DEFERRED_TIME_BUDGET";continue;}
  const ready=batch.filter(x=>{if(x.g.startMs-Date.now()<65*M){x.reason="CUTOFF_BEFORE_FORM";return false;}return true;});
  if(!ready.length)continue;
  let forms;
  try{forms=await prepareResearchForm(ready.map(x=>x.g),officialCollect.records??[]);assert.equal(forms.entries.length,0);}
  catch(e){for(const x of ready){x.reason=formFailure(e.message);x.detail=String(e.message).slice(0,100);}continue;}
  const complete=[];
  for(const x of ready){
   const g=x.g,rr=forms.report.results.filter(r=>r.home===g.home&&r.away===g.away&&r.league===g.league&&(!r.research||r.research.startMs===g.startMs)),row=rr.length===1?rr[0]:null;
   x.homeCount=row?.homeCount??null;x.awayCount=row?.awayCount??null;x.formDetail=row?.reason??"FORM_IDENTITY_MISSING";
   x.historyDaysAttempted=row?.historyDaysAttempted??null;x.expansionStatus=row?.expansionStatus??null;
   if(g.startMs-Date.now()<65*M)x.reason="CUTOFF_DURING_FORM";
   else if(!row?.research||row.reason!=="FORM_READY")x.reason=formFailure(x.formDetail);
   else complete.push({x,row});
  }
  if(!complete.length)continue;
  if(Date.now()-began>=CAPTURE_BUDGET_MS){for(const {x} of complete)x.reason="DEFERRED_TIME_BUDGET";continue;}
  let two;try{two=await observeFeed("QUOTE_REFRESH");}catch(e){for(const {x} of complete)x.reason="QUOTE_SOURCE_FAILURE";continue;}
  const f=two.payload,receivedAt=two.fetchedAt,serverAt=Date.parse(f.fetchedAt),round=f.round?.gmTs,offered=f.games.map(normalizeGame);
  for(const {x,row} of complete){
   const g=x.g,again=offered.filter(q=>q.key===g.key&&q.startMs===g.startMs&&q.sport===g.sport&&q.home===g.home&&q.away===g.away&&q.league===g.league);
   if(g.startMs-Date.now()<65*M){x.reason="CUTOFF_AFTER_REFRESH";continue;}
   if(again.length!==1){x.reason="FRESH_OFFER_MISSING_OR_CONFLICT";continue;}
   x.marketAudit=marketAudit(again[0],round);
   if(!x.marketAudit.normal||x.marketAudit.conflict){x.reason="MARKET_INVALID_OR_CONFLICT";continue;}
   const lock=buildLock(again[0],row.research,{receivedAt,serverAt,round},Date.now());
   if(!lock){x.reason="LOCK_INPUT_OR_FRESHNESS_HELD";continue;}
   const res=appendLock(next,lock);next=res.ledger;x.reason=res.reason;
  }
 }
 attempts=plan.observations.map(({g,...x})=>({sourceFixtureId:typeof g.key==="string"&&g.key?g.key:"INVALID_FEED_KEY",home:g.home??null,away:g.away??null,league:g.league??null,startMs:g.startMs,homeCount:null,awayCount:null,...x}));
}catch(e){stage="SOURCE_ERROR";issues.push(String(e?.message??e).slice(0,100));}
// Independent result acquisition is separate from offer retrieval. A failed
// feed is not a reason to lose prior locks or skip due final verification.
const due=next.locks.filter(l=>!next.results.some(r=>r.fixtureId===l.fixtureId)&&l.startMs+120*M<=Date.now());
const groups=new Map();
for(const l of due){const k=l.form.providerLeague+":"+new Date(l.startMs).toISOString().slice(0,10);const g=groups.get(k)??[];g.push(l);groups.set(k,g);}
let checked=0;
for(const ls of [...groups.values()].slice(0,12)){
 try{
  const v=await fetchDirectRange(ls[0].form.providerLeague,ls[0].startMs,ls[0].startMs);
  for(const l of ls){checked++;const result=independentlyGrade(l,v.events,v.url,Date.now());if(result){const x=appendResult(next,result);next=x.ledger;resultChecks.push({fixtureId:l.fixtureId,reason:x.reason});}else resultChecks.push({fixtureId:l.fixtureId,reason:"RESULT_PENDING_OR_UNCONFIRMED"});}
 }catch(e){issues.push("RESULT_SOURCE_"+String(e?.message??e).slice(0,80));for(const l of ls)resultChecks.push({fixtureId:l.fixtureId,reason:"RESULT_SOURCE_FAILURE"});}
}
next=appendAttempt(next,{id:runId,at:Date.now(),eligible,stage,fixtures:attempts,finalChecks:checked,issues,feedChecks,resultChecks});
assertAppendOnly(prior,next);assert.equal(read(priorPath),pRaw);assert.equal(read(officialCollectPath),cRaw);assert.equal(read(officialHistoryPath),hRaw);
fs.writeFileSync(outPath,JSON.stringify(next,null,2)+"\n",{flag:"wx"});
const report=reportLedger(next,Date.now(),officialHistory.records??[]);
const summary={...report,newLocks:next.locks.length-prior.locks.length,newResults:next.results.length-prior.results.length,attempt:next.attempts.at(-1),newlyLocked:next.locks.slice(prior.locks.length).map(l=>({fixtureId:l.fixtureId,home:l.home,away:l.away,league:l.league,startMs:l.startMs,lockedAt:l.lockedAt,homeCount:l.form.home.all.n,awayCount:l.form.away.all.n,markets:l.markets.length}))};
fs.writeFileSync(reportPath,JSON.stringify(summary,null,2)+"\n",{flag:"wx"});
console.log("SCORE_GRID_PROSPECTIVE_RESEARCH",JSON.stringify(summary));
