// Explicit v2 research data paths. No v1 ledger is read or written here.
import fs from "node:fs";
import assert from "node:assert/strict";
import {liveFeed} from "../feed.mjs";
import {planScan,normalizeGame,marketAudit,formFailure} from "./score-grid-scan-plan.mjs";
import {buildLock} from "./score-grid-ledger.mjs";
import {acquireV2Forms} from "./score-grid-v2-form.mjs";
import {lookupEspnPregameXi} from "./espn-pregame-lineup.mjs";
import {fetchDirectRange} from "./fixture-integrity.mjs";
import {assertV2,assertV2AppendOnly,appendV2,buildV2Lock,gradeV2,reportV2} from "./score-grid-v2-ledger.mjs";
const M=60000,base="https://wisetoto-analyzer.vercel.app",paths=process.argv.slice(2);
if(paths.length!==5||new Set(paths).size!==5)throw Error("V2_EXPLICIT_PATHS_REQUIRED");
const [priorPath,collectPath,historyPath,outPath,reportPath]=paths,raw=paths.slice(0,3).map(p=>fs.readFileSync(p,"utf8"));
const [prior,collect,official]=raw.map(JSON.parse);assertV2(prior);let next=prior;
const id=String(process.env.GITHUB_RUN_ID??"")+"-"+String(process.env.GITHUB_RUN_ATTEMPT??"");
if(!/^\d+-\d+$/.test(id))throw Error("V2_WORKFLOW_ID");
const began=Date.now(),formCache=new Map(),checks=[],finalChecks=[],issues=[],fixtures=[];
try{
 const one=await liveFeed(base),plan=planScan(one.payload.games,next.locks,Date.now(),{max:18});
 checks.push({phase:"DISCOVERY",ok:true,attempts:one.diagnostics});
 for(const batch of plan.batches){
  if(Date.now()-began>420000){for(const x of batch)x.reason="DEFERRED_TIME_BUDGET";continue;}
  const active=batch.filter(x=>{if(x.g.startMs-Date.now()<65*M){x.reason="CUTOFF_BEFORE_FORM";return false;}return true;});
  if(!active.length)continue;
  const forms=await acquireV2Forms(active.map(x=>x.g),collect.records??[],{cache:formCache,horizonMs:began+6*60*M});const ready=[];
  for(const x of active){
   const rr=forms.filter(r=>r.game.key===x.g.key),r=rr.length===1?rr[0]:null;
   x.homeCount=r?.homeCount??null;x.awayCount=r?.awayCount??null;x.coveredDays=r?.sourceCoverage?.coveredDays??null;x.requestedDays=r?.sourceCoverage?.requestedDays??null;x.requests=r?.sourceCoverage?.requests??null;x.sourceReasons=r?.sourceCoverage?Object.fromEntries([...new Set(r.sourceCoverage.windows.map(w=>w.reason??"OK"))].map(k=>[k,r.sourceCoverage.windows.filter(w=>(w.reason??"OK")===k).length])):null;
   if(!r?.research||r.reason!=="FORM_READY"){x.reason=formFailure(r?.reason);continue;}
   if(x.g.startMs-Date.now()<65*M){x.reason="CUTOFF_DURING_FORM";continue;}
   // Exact event-specific published XI only. Source capture time after the
   // request must still precede cutoff. Missing player evidence is not zero.
   const at=Date.now();let xi;
   try{xi=await lookupEspnPregameXi(x.g,{base,now:at,timeoutMs:4000});}catch(e){xi={status:"UNAVAILABLE",reason:"LINEUP_SOURCE_FAILURE"};}
   const observedAt=Date.now();
   const confirmed=xi?.status==="CONFIRMED"&&String(xi.gameId)===r.research.providerGameId&&observedAt<=x.g.startMs-65*M;
   r.playerEvidence={status:confirmed?"CONFIRMED":"UNAVAILABLE",reason:confirmed?xi.reason:xi?.reason??"NOT_CONFIRMED",observedAt,gameId:confirmed?String(xi.gameId):null,source:confirmed?xi.source:null,
    home:confirmed?xi.home:null,away:confirmed?xi.away:null,injury:null,suspension:null,recentMinutes:null,contribution:null};
   ready.push({x,r});
  }
  if(!ready.length)continue;
  let two;try{two=await liveFeed(base);checks.push({phase:"QUOTE_REFRESH",ok:true,attempts:two.diagnostics});}catch(e){checks.push({phase:"QUOTE_REFRESH",ok:false,attempts:e.diagnostics??[]});for(const {x} of ready)x.reason="QUOTE_SOURCE_FAILURE";continue;}
  for(const {x,r} of ready){
   const g=x.g,again=two.payload.games.map(normalizeGame).filter(q=>q.key===g.key&&q.startMs===g.startMs&&q.league===g.league&&q.home===g.home&&q.away===g.away),at=Date.now();
   if(g.startMs-at<65*M){x.reason="CUTOFF_AFTER_REFRESH";continue;}
   if(again.length!==1){x.reason="FRESH_OFFER_MISSING_OR_CONFLICT";continue;}
   const round=two.payload.round?.gmTs;x.marketAudit=marketAudit(again[0],round);
   if(!x.marketAudit.normal||x.marketAudit.conflict){x.reason="MARKET_INVALID_OR_CONFLICT";continue;}
   const validated=buildLock(again[0],r.research,{receivedAt:two.fetchedAt,serverAt:Date.parse(two.payload.fetchedAt),round},at);
   const lock=validated?buildV2Lock(validated,r,at,prior.createdAt):null;
   if(!lock){x.reason="LOCK_INPUT_OR_FRESHNESS_HELD";continue;}
   const before=next;next=appendV2(next,"locks",lock);x.reason=before===next?"DUPLICATE_NOOP":"LOCKED";x.playerStatus=r.playerEvidence.status;x.playerReason=r.playerEvidence.reason;
  }
 }
 fixtures.push(...plan.observations.map(({g,...r})=>({sourceFixtureId:g.key??null,home:g.home??null,away:g.away??null,league:g.league??null,startMs:g.startMs,...r})));
}catch(e){issues.push(String(e.message).slice(0,100));checks.push({phase:"DISCOVERY_OR_CAPTURE",ok:false,attempts:e.diagnostics??[]});}
const due=next.locks.filter(l=>l.startMs+120*M<=Date.now()&&!next.results.some(r=>r.fixtureId===l.fixtureId));
for(const l of due.slice(0,12)){
 try{const v=await fetchDirectRange(l.base.form.providerLeague,l.startMs,l.startMs),r=gradeV2(l,v.events,v.url,Date.now());if(r)next=appendV2(next,"results",r);finalChecks.push({id:l.fixtureId,reason:r?"VERIFIED":"RESULT_PENDING_OR_UNCONFIRMED"});}
 catch(e){finalChecks.push({id:l.fixtureId,reason:"RESULT_SOURCE_FAILURE"});}
}
next=appendV2(next,"attempts",{id,at:Date.now(),fixtures,checks,finalChecks,issues});assertV2AppendOnly(prior,next);for(let i=0;i<3;i++)assert.equal(fs.readFileSync(paths[i],"utf8"),raw[i]);
fs.writeFileSync(outPath,JSON.stringify(next,null,2)+"\n",{flag:"wx"});
const report={...reportV2(next,Date.now(),official.records??[]),newLocks:next.locks.length-prior.locks.length,newResults:next.results.length-prior.results.length,attempt:next.attempts.at(-1),
 newlyLocked:next.locks.slice(prior.locks.length).map(l=>({id:l.fixtureId,home:l.base.home,away:l.base.away,startMs:l.startMs,lockedAt:l.lockedAt,homeCount:l.base.form.home.all.n,awayCount:l.base.form.away.all.n,markets:l.markets.length,opponentCandidates:l.markets.filter(m=>m.candidatesV2.opponent10).length,playerStatus:l.playerEvidence?.status}))};
fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log("SCORE_GRID_V2_PROSPECTIVE",JSON.stringify(report));
