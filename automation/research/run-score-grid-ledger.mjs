// Research runner: reads one explicit prior ledger and produces a candidate
// append-only next state. Only the guarded branch workflow can persist it.
import fs from "node:fs";
import assert from "node:assert/strict";
import {liveFeed} from "../feed.mjs";
import {sportName} from "../logic.mjs";
import {prepareResearchForm} from "../official-form.mjs";
import {directLeague,fetchDirectRange} from "./fixture-integrity.mjs";
import {buildLock,appendLock,independentlyGrade,appendResult,appendAttempt,assertLedger,assertAppendOnly,reportLedger} from "./score-grid-ledger.mjs";
const M=60000,D=86400000;
const [priorPath,officialCollectPath,officialHistoryPath,outPath,reportPath]=process.argv.slice(2);
if(!priorPath||!officialCollectPath||!officialHistoryPath||!outPath||!reportPath||new Set([priorPath,officialCollectPath,officialHistoryPath,outPath,reportPath]).size!==5)throw Error("RESEARCH_EXPLICIT_PATHS_REQUIRED");
const read=p=>fs.readFileSync(p,"utf8"),pRaw=read(priorPath),cRaw=read(officialCollectPath),hRaw=read(officialHistoryPath),prior=JSON.parse(pRaw),officialCollect=JSON.parse(cRaw),officialHistory=JSON.parse(hRaw);
assertLedger(prior);let next=prior,stage="NO_FEED",attempts=[],issues=[],eligible=0;
const runId=String(process.env.GITHUB_RUN_ID??"")+"-"+String(process.env.GITHUB_RUN_ATTEMPT??"");
if(!/^\d+-\d+$/.test(runId))throw Error("RESEARCH_WORKFLOW_RUN_ID_REQUIRED");
const normalize=g=>({...g,sport:sportName(g.sport),startMs:Number(g.gameDateMs??Date.parse(g.gameDate))});
const base="https://wisetoto-analyzer.vercel.app";
try{
 const one=await liveFeed(base),at=Date.now(),all=one.payload.games.map(normalize).filter(g=>g.sport==="축구"&&g.startMs-at>=80*M&&g.startMs-at<=6*60*M&&directLeague(g));
 // Never select the same offer again once locked. Sorted by time, stable key.
 const unlocked=all.filter(g=>!next.locks.some(l=>l.sourceFixtureId===g.key||
  l.startMs===g.startMs&&l.home===g.home&&l.away===g.away&&l.league===g.league));
 eligible=unlocked.length;
 const chosen=unlocked.sort((a,b)=>a.startMs-b.startMs||String(a.key).localeCompare(String(b.key))).slice(0,3);
 stage="NO_NEW_ELIGIBLE";
 if(chosen.length){
  const forms=await prepareResearchForm(chosen,officialCollect.records??[]);
  assert.equal(forms.entries.length,0);
  // Refresh market odds AFTER collecting form. Both receipt and envelope
  // timestamps must be fresh at actual lock creation.
  const two=await liveFeed(base),f=two.payload,receivedAt=two.fetchedAt,serverAt=Date.parse(f.fetchedAt),round=f.round?.gmTs;
  stage="CAPTURE_CHECKED";
  for(const g of chosen){
   const rr=forms.report.results.filter(x=>x.home===g.home&&x.away===g.away&&x.league===g.league&&(!x.research||x.research.startMs===g.startMs));
   const row=rr.length===1?rr[0]:null,again=f.games.map(normalize).filter(x=>x.key===g.key&&x.startMs===g.startMs&&x.sport===g.sport&&x.home===g.home&&x.away===g.away&&x.league===g.league);
   let reason=row?.reason??"FORM_IDENTITY_MISSING";
   const lock=row?.research&&again.length===1?buildLock(again[0],row.research,{receivedAt,serverAt,round},Date.now()):null;
   if(lock){const x=appendLock(next,lock);next=x.ledger;reason=x.reason;}
   else if(again.length!==1)reason="FRESH_OFFER_MISSING_OR_CONFLICT";
   else if(row?.research&&row.reason==="FORM_READY")reason="CUTOFF_OR_MARKET_INPUT_HELD";
   attempts.push({sourceFixtureId:g.key,home:g.home,away:g.away,league:g.league,startMs:g.startMs,homeCount:row?.homeCount??null,awayCount:row?.awayCount??null,reason});
  }
 }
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
  for(const l of ls){checked++;const result=independentlyGrade(l,v.events,v.url,Date.now());if(result)next=appendResult(next,result).ledger;}
 }catch(e){issues.push("RESULT_SOURCE_"+String(e?.message??e).slice(0,80));}
}
next=appendAttempt(next,{id:runId,at:Date.now(),eligible,stage,fixtures:attempts,finalChecks:checked,issues});
assertAppendOnly(prior,next);assert.equal(read(priorPath),pRaw);assert.equal(read(officialCollectPath),cRaw);assert.equal(read(officialHistoryPath),hRaw);
fs.writeFileSync(outPath,JSON.stringify(next,null,2)+"\n",{flag:"wx"});
const report=reportLedger(next,Date.now(),officialHistory.records??[]);
const summary={...report,newLocks:next.locks.length-prior.locks.length,newResults:next.results.length-prior.results.length,attempt:next.attempts.at(-1),newlyLocked:next.locks.slice(prior.locks.length).map(l=>({fixtureId:l.fixtureId,home:l.home,away:l.away,league:l.league,startMs:l.startMs,lockedAt:l.lockedAt,homeCount:l.form.home.all.n,awayCount:l.form.away.all.n,markets:l.markets.length}))};
fs.writeFileSync(reportPath,JSON.stringify(summary,null,2)+"\n",{flag:"wx"});
console.log("SCORE_GRID_PROSPECTIVE_RESEARCH",JSON.stringify(summary));
