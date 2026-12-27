import fs from "node:fs/promises";
import path from "node:path";
import {TRACKER_KEY,APPEND_KEY,STATE_FILE,getRecords,dueGames,dueVerifications,preserveFrozenRecords,auditChanges,sportCounts} from "./logic.mjs";
import {liveFeed,loadFeed,saveFeed,validFeed,FEED_PATH} from "./feed.mjs";
import {purgeNbaTrackerStorage} from "./nba-policy.mjs";
import {focusFeed,splitFocusStorage,restoreFocusStorage,focusRows} from "./sport-focus.mjs";
import {auditSelectedLocks} from "./official-pre-audit.mjs";
import {createPreWatchdog,preBatchBudget,unresolvedPreFixtures} from "./pre-watchdog.mjs";
import {appendGoalLocks} from "./goal-input-shadow.mjs";
import {prepareOfficialForm} from "./official-form.mjs";
import {lockHandicapShadows,buildDrawCalibrationHistory} from "./official-handicap-shadow.mjs";

const base=(process.env.WISETOTO_URL||"https://wisetoto-analyzer.vercel.app").replace(/\/+$/,"");
await fs.mkdir(path.dirname(STATE_FILE),{recursive:true});
const rawOld=await fs.readFile(STATE_FILE,"utf8").then(JSON.parse).catch(e=>{if(e.code==="ENOENT")return {localStorage:{},meta:{}};throw e;});
const cleansed=purgeNbaTrackerStorage(rawOld.localStorage??{});
const split=splitFocusStorage(cleansed.storage);
const old={...rawOld,localStorage:split.active};
if(cleansed.changedKeys.length)console.log("NBA_LEGACY_TRACKER_PURGED "+JSON.stringify({
 changedKeys:cleansed.changedKeys.length,preserveNonNba:true}));
const previous=getRecords(old);
const now=Date.now();
async function atomicJSON(file,value){await fs.writeFile(file+".tmp",JSON.stringify(value,null,2)+"\n");await fs.rename(file+".tmp",file);}
const verifyOnly=process.argv.includes("--verify-only");
let due=[],feedCounts={},sourceError=null,feedPayload=null,feedOrigin="none",feedObservedAt=null;
if(!verifyOnly)try {
  // The preflight and browser MUST share the same verified offers. A second
  // upstream request is both unreliable and can silently lose valid fixtures.
  feedPayload=process.argv.includes("--preflight")?null:await loadFeed(now);
  if(feedPayload){feedOrigin="preflight-fresh-snapshot";}
  else{
    if(process.env.WISETOTO_ISOLATED_GOAL_CAPTURE==="1")throw Error("RESEARCH_FRESH_FEED_REQUIRED");
    const fetched=await liveFeed(base);
    feedPayload=focusFeed(fetched.payload);
    feedOrigin="fresh-fetch-attempt-"+fetched.attempt;
    await saveFeed({...fetched,payload:feedPayload});
  }
  feedPayload=focusFeed(feedPayload);
  // Independent challenger uses exactly the saved offer supplied to Chromium.
  const saved=await fs.readFile(FEED_PATH,"utf8").then(JSON.parse).catch(()=>null);
  if(saved&&JSON.stringify(focusFeed(saved.payload))===JSON.stringify(feedPayload))feedObservedAt=saved.fetchedAt;
  feedCounts=sportCounts(feedPayload.games);
  due=dueGames(feedPayload.games,previous,now);
} catch(e){sourceError=String(e); console.error("SOURCE_ERROR: "+sourceError);}
if(process.env.WISETOTO_ISOLATED_GOAL_CAPTURE==="1"&&sourceError)throw Error(sourceError);
const pending=dueVerifications(previous,now);
const verifyDue=pending.length>0; // fair, bounded result check on every scan; never starve overdue fixtures
const runBrowser=due.length>0||verifyDue;
if(process.argv.includes("--preflight")){
  const health={schema:"wisetoto-auto-scan-health-v1",scannedAt:new Date(now).toISOString(),
    expectedIntervalMinutes:10,sourceOk:!sourceError,sourceError:sourceError?sourceError.slice(0,300):null,
    feedSports:feedCounts,eligibleForPregame:due.length,eligibleBySport:sportCounts(due),
    awaitingPostmatch:pending.length,feedOrigin,
    note:"A completed scan is not proof that every Betman game was captured before kickoff."};
  await fs.writeFile("automation-state/scan-health.json",JSON.stringify(health,null,2)+"\n");
  console.log(JSON.stringify({date:new Date(now).toISOString(),frequency:"10 minutes (best effort)",feedSports:feedCounts,feedOrigin,upcoming:due.length,dueSports:sportCounts(due),verifyPending:pending.length,runBrowser,sourceError}));
  if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,
    "run_browser="+String(runBrowser)+"\n"+"pregame_due="+String(due.length>0)+"\n"+"verify_due="+String(verifyDue)+"\n");
  if(sourceError)process.exitCode=1; // mark source outage even when independent postmatch verification can continue
}else{
  // Keep the bounded working list in Chromium; the full immutable archive
  // remains in the runner, including original append-only/shadow snapshots.
  const browserRows=[...previous].sort((a,b)=>Number(b.startMs>=now||dueVerifications([b],now).length>0)-Number(a.startMs>=now||dueVerifications([a],now).length>0)||Number(b.capturedAt)-Number(a.capturedAt)).slice(0,300);
  const browserSeed={[TRACKER_KEY]:JSON.stringify(browserRows)};
  let runReport={runnerDue:due.length,selected:0,savedIds:[],rejected:0,analysisCompleted:0,analysisFailed:0,reason:"PRE_NOT_STARTED"};
  let priorDrawHistory=[],goalFormEntries=[];
  const shadowLock=rows=>{
    if(!rows.length||verifyOnly)return;
    const summary=runReport.handicapCapture??{attemptedFixtures:0,newLocks:0,moneylineNewLocks:0,eligibleHandicapMarkets:0,eligibleMoneylineMarkets:0,reasons:{},moneylineReasons:{}};
    const soccer=rows.filter(r=>r.sport==="축구");
    summary.attemptedFixtures+=soccer.length;
    runReport.handicapCapture=summary;
    if(!soccer.length)return;
    if(!feedPayload){summary.reasons.FEED_UNAVAILABLE=(summary.reasons.FEED_UNAVAILABLE??0)+soccer.length;summary.moneylineReasons.FEED_UNAVAILABLE=(summary.moneylineReasons.FEED_UNAVAILABLE??0)+soccer.length;return;}
    try{
      const s=lockHandicapShadows(old.meta?.officialHandicapShadow,rows,feedPayload,feedObservedAt,Date.now(),priorDrawHistory);
      old.meta={...old.meta,officialHandicapShadow:s.state};
      // Opt-in research only; never backfill or alter the official PRE/shadow campaigns.
      if(process.env.WISETOTO_GOAL_INPUT_RESEARCH==="1"){
        const ids=new Map(priorDrawHistory.map(x=>[x.recordId,x.verifiedAt]));
        const history=previous.filter(x=>ids.has(x.id)).map(x=>({id:x.id,league:x.league,startMs:x.startMs,verifiedAt:ids.get(x.id),homeScore:x.result?.homeScore,awayScore:x.result?.awayScore}));
        try{
          const goal=appendGoalLocks(old.meta.officialGoalInputShadow,rows,goalFormEntries,s.state.locks,history,Date.now(),feedPayload);
          old.meta={...old.meta,officialGoalInputShadow:goal.state};
          console.log("GOAL_INPUT_SHADOW",JSON.stringify({added:goal.added,held:goal.held}));
        }catch(e){console.error("GOAL_INPUT_SHADOW_HELD",String(e.message).slice(0,100));}
      }
      for(const k of ["newLocks","moneylineNewLocks","eligibleHandicapMarkets","eligibleMoneylineMarkets"])summary[k]+=s.report[k];
      for(const k of ["reasons","moneylineReasons"])for(const [reason,count] of Object.entries(s.report[k]))summary[k][reason]=(summary[k][reason]??0)+count;
      console.log("OFFICIAL_HANDICAP_PRE_LOCK "+JSON.stringify(s.report));
    }catch(e){summary.reasons.SHADOW_ERROR=(summary.reasons.SHADOW_ERROR??0)+soccer.length;summary.moneylineReasons.SHADOW_ERROR=(summary.moneylineReasons.SHADOW_ERROR??0)+soccer.length;console.error("OFFICIAL_HANDICAP_SHADOW_HELD",String(e.message).slice(0,100));}
  };
  const saveRun=async()=>{if(!verifyOnly)await atomicJSON("automation-state/official-pre-run.json",runReport);};
  await saveRun();
  const {chromium}=await import("playwright");
  const browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:900},locale:"ko-KR",timezoneId:"Asia/Seoul"});
  await context.addInitScript((stored)=>{for(const [k,v] of Object.entries(stored||{})){try{if(typeof v==="string")localStorage.setItem(k,v);}catch{}}},browserSeed);
  // Bound independent history to the first three eligible PRE candidates;
  // unavailable source gracefully retains the existing model/quality gate.
  if(!verifyOnly&&due.length){
    const ledger=await fs.readFile("automation-state/collect-first-state.json","utf8").then(JSON.parse).catch(()=>null);
    // This is the immutable original tracker, not the current batch. Only
    // results verified before the exact preflight quote may train the model.
    try{priorDrawHistory=buildDrawCalibrationHistory(previous,ledger,feedObservedAt);console.log("OFFICIAL_DRAW_PRIOR_HISTORY "+JSON.stringify({rows:priorDrawHistory.length,asOf:feedObservedAt}));}
    catch(e){console.error("OFFICIAL_DRAW_PRIOR_HELD",String(e.message).slice(0,120));}

    const enriched=await prepareOfficialForm(due,ledger?.records??[],{researchTen:process.env.WISETOTO_GOAL_INPUT_RESEARCH==="1"});
    goalFormEntries=enriched.entries;
    await context.addInitScript(value=>{window.__wisetotoRecentFormV1=value;},enriched.entries);
    runReport.independentForm=enriched.report;await saveRun();
    console.log("OFFICIAL_PRE_INDEPENDENT_FORM "+JSON.stringify(enriched.report));
  }
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  try{
    if(feedPayload&&validFeed(feedPayload)){
      // Serve the *fresh preflight Betman offer snapshot* to the original
      // frontend model. No synthetic games; no post-kickoff backdating.
      await page.route("**/api/betman*",route=>route.fulfill({
        status:200,contentType:"application/json",
        body:JSON.stringify(feedPayload),
        headers:{"cache-control":"no-store"}
      }));
    }
    await page.goto(base+"/?automation=1",{waitUntil:"domcontentloaded",timeout:90000});
    // A result-only verification must not require the live Betman list UI to load.
    // The archived tracker is the authority for pending results, while fresh
    // Betman offers are required only for *new* prekickoff analysis.
    await page.waitForFunction(()=>Boolean(window.__wisetotoAutomation),null,{timeout:90000});
    await page.waitForFunction(expected => {
      const state=window.__wisetotoAutomation?.snapshot();
      return !!state && state.trackerCount >= expected;
    },browserRows.length,{timeout:45000});
    if(due.length>0){
      await page.waitForFunction(()=>!!window.__wisetotoAutomation?.snapshot().feedReady,null,{timeout:90000});
    }
    console.log("Ready",JSON.stringify(await page.evaluate(()=>window.__wisetotoAutomation.snapshot())));
    const bridge=await page.evaluate(()=>window.__wisetotoAutomation.snapshot());
    if(!verifyOnly&&due.length>0&&bridge.preAuditVersion!==1){
      runReport.reason="BRIDGE_VERSION_UNCONFIRMED";await saveRun();throw Error("PRE_BRIDGE_VERSION_UNCONFIRMED");
    }
    const analysisStartedAt=Date.now();
    const jobStartedAt=process.env.WISETOTO_JOB_STARTED_AT_MS;
    const analysis=verifyOnly?{started:false,count:0,reason:"VERIFY_ONLY"}:
      due.length===0?{started:false,count:0,reason:"NO_DUE_GAME"}:
      preBatchBudget(analysisStartedAt,jobStartedAt)===0?{started:false,count:0,reason:"JOB_BUDGET_EXHAUSTED"}:
      await page.evaluate(()=>window.__wisetotoAutomation.analyze());
    console.log("Analysis",JSON.stringify(analysis));
    const selected=Array.isArray(analysis.selectedFixtures)?analysis.selectedFixtures:[];
    if(analysis.started&&(selected.length!==analysis.count||selected.length>3||selected.length===0)){
      runReport.reason="BRIDGE_VERSION_UNCONFIRMED";await saveRun();throw Error("PRE_SELECTION_UNCONFIRMED");
    }
    runReport={...runReport,selected:selected.length,reason:analysis.reason??"ANALYSIS_STARTED"};
    await saveRun();
    if(analysis.started && analysis.count < due.length)console.log("Later due games queued for following 10-minute scan:",due.length-analysis.count);
    let batchTimedOut=false;
    const confirmed=[];
    const watchdog=analysis.started?createPreWatchdog({startedAt:analysisStartedAt,selected:selected.length,jobStartedAt}):null;
    let watchdogState=null;
    // Checkpoint genuine new records after each completed match. React state
    // is read-only and exact-selection-bound; a failed localStorage write
    // does not discard a valid PRE captured before kickoff.
    async function checkpoint(){
      if(!analysis.started)return;
      const rows=await page.evaluate(selected=>window.__wisetotoAutomation.checkpoint(selected),selected);
      const result=auditSelectedLocks([...previous,...confirmed],rows,selected,{startedAt:analysisStartedAt,now:Date.now()});
      if(!result.accepted.length)return;
      confirmed.push(...result.accepted);
      shadowLock(result.accepted);
      const retained=[...confirmed,...previous];
      const active={...old.localStorage,[TRACKER_KEY]:JSON.stringify(retained)};
      const localStorage=restoreFocusStorage(active,split.legacy);
      await atomicJSON(STATE_FILE,{schema:"wisetoto-auto-v1",localStorage,meta:{...old.meta,lastRunAt:Date.now(),lastBase:base}});
      await fs.writeFile("automation-state/checkpoint-ready",new Date().toISOString()+"\n");
      runReport.savedIds=confirmed.map(r=>r.id);await saveRun();
      console.log("OFFICIAL_PRE_CHECKPOINT "+JSON.stringify({saved:confirmed.length,selected:selected.length,elapsedMs:Date.now()-analysisStartedAt,locks:result.accepted.map(r=>({betmanIdentity:r.betmanIdentity,capturedAt:r.capturedAt,startMs:r.startMs}))}));
    }
    if(analysis.started){
      await page.waitForTimeout(1000);
      while(true){
        await checkpoint();
        const s=await page.evaluate(()=>window.__wisetotoAutomation.snapshot());
        watchdogState=watchdog.observe({now:Date.now(),batchRunning:s.batchRunning,completed:s.batchCompleted,failed:s.batchFailed,saved:confirmed.length});
        if(watchdogState.progressed||watchdogState.stop){
          runReport.watchdog=watchdogState;await saveRun();
          console.log("OFFICIAL_PRE_PROGRESS "+JSON.stringify({...watchdogState,status:s.status}));
        }
        if(watchdogState.stop){
          batchTimedOut=watchdogState.reason!=="BATCH_FINISHED";
          if(batchTimedOut)console.error("BATCH_WATCHDOG_TIMEOUT: retaining genuine PRE checkpoints",watchdogState.reason);
          break;
        }
        await page.waitForTimeout(2000);
      }
      if(!batchTimedOut){
        await page.waitForTimeout(1500);await checkpoint();
        const s=await page.evaluate(()=>window.__wisetotoAutomation.snapshot());
        watchdogState=watchdog.observe({now:Date.now(),batchRunning:false,completed:s.batchCompleted,failed:s.batchFailed,saved:confirmed.length});
      }
    }
    const completeSnapshot=await page.evaluate(()=>window.__wisetotoAutomation.snapshot());
    console.log("Batch result",JSON.stringify(completeSnapshot));
    // Dedicated verifier is scheduled independently after PRE, even when PRE fails.
    const verify=verifyOnly && !completeSnapshot.batchRunning
      ? await page.evaluate(()=>window.__wisetotoAutomation.verify())
      : {started:false,reason:verifyOnly?"BATCH_STILL_RUNNING":"INDEPENDENT_VERIFY_JOB"};
    console.log("Result verification",JSON.stringify(verify));
    let verificationTimedOut=false;
    if(verify.started){
      old.meta={...old.meta,lastVerifyAttempt:Date.now()};
      await page.waitForTimeout(1500);
      try{
        await page.waitForFunction(()=>!window.__wisetotoAutomation.snapshot().validationLoading,null,{timeout:180000});
        await page.waitForTimeout(1500);
      }catch(e){verificationTimedOut=true;console.error("VERIFY_TIMEOUT_CHECKPOINT",String(e));}
    }
    const storage=await page.evaluate(()=>{
      const result={};
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i);
        if(k&&/^wisetoto_v13_8_(1_live_tracker|66_live_tracker_append_only|65_live_tracker_shadow)/.test(k))result[k]=localStorage.getItem(k);
      }
      return result;
    });
    const after=focusRows(getRecords({localStorage:storage}));
    const existing=[...previous,...confirmed],existingIds=new Set(existing.map(r=>String(r.id)));
    const proof=auditSelectedLocks(existing,after,selected,{startedAt:analysisStartedAt,now:Date.now()});
    shadowLock(proof.accepted);
    const protectedRows=preserveFrozenRecords(existing,[...after.filter(r=>existingIds.has(String(r.id))),...proof.accepted]);
    const acceptedIds=new Set(protectedRows.map(r=>String(r.id)));
    // Keep original archives and merge new real append-only snapshots by key,
    // rather than relying on array length or replacing existing evidence.
    const active={...old.localStorage,[TRACKER_KEY]:JSON.stringify(protectedRows)};
    const report=auditChanges(previous,protectedRows);
    const cleanedNewStorage=restoreFocusStorage(purgeNbaTrackerStorage(active).storage,split.legacy);
    const readAppend=raw=>{try{const a=JSON.parse(raw||"[]");return Array.isArray(a)?a:[];}catch{return [];}};
    const oldAppend=readAppend(cleansed.storage?.[APPEND_KEY]);
    const appendKeys=new Set(oldAppend.filter(x=>typeof x?.snapshotKey==="string").map(x=>x.snapshotKey)),additions=[];
    for(const x of readAppend(storage[APPEND_KEY])){
      if(typeof x?.snapshotKey==="string"&&acceptedIds.has(String(x.record?.id))&&!appendKeys.has(x.snapshotKey)){appendKeys.add(x.snapshotKey);additions.push(x);}
    }
    if(oldAppend.length||additions.length)cleanedNewStorage[APPEND_KEY]=JSON.stringify([...oldAppend,...additions]);
    await atomicJSON(STATE_FILE,{schema:"wisetoto-auto-v1",localStorage:cleanedNewStorage,meta:{
      ...old.meta,lastRunAt:Date.now(),lastBase:base,browserErrors:errors.slice(0,5)
    }});
    runReport={...runReport,savedIds:protectedRows.filter(r=>!previous.some(x=>x.id===r.id)).map(r=>r.id),rejected:proof.rejected,analysisCompleted:completeSnapshot.batchCompleted??0,analysisFailed:completeSnapshot.batchFailed??0};
    if(analysis.started){
      const newIds=new Set(runReport.savedIds);
      runReport.unresolved=unresolvedPreFixtures(selected,protectedRows.filter(r=>newIds.has(r.id)),Date.now());
      runReport.watchdog=watchdogState;
      console.log("OFFICIAL_PRE_RETRY_STATUS "+JSON.stringify(runReport.unresolved));
    }
    await saveRun();
    await fs.writeFile("automation-state/checkpoint-ready",new Date().toISOString()+"\n");
    await fs.writeFile("automation-state/audit.json",JSON.stringify(report,null,2));
    const lines=[
      "## Wisetoto 자동 PRE/사후검증","- 실행: "+report.generatedAt,
      "- 이번 회차 PRE: "+report.created,"- 신규 종료검증: "+report.verified.length,
      "- 신규 TOP1 미적중: "+report.missed,"- 수집/등급 검토대상: "+report.suspicious.length,
      "- 전체 잠금: "+protectedRows.length,"- 브라우저 오류: "+errors.length,
      "- Betman 원본 조회: "+(sourceError?"실패 — "+sourceError:"정상 ("+feedOrigin+")"),
      "- 10분 주기 Betman 검색 종목별 경기 수: "+JSON.stringify(feedCounts),
      "- 금회 분석대상: "+due.length+"건 · 브라우저 배치: "+String(analysis.count??0)+"건",
      "- 배치 성공/실패: "+String(completeSnapshot.batchCompleted)+"/"+String(completeSnapshot.batchFailed),
      ...report.verified.slice(0,15).map(x=>"- "+x.game+" · "+x.actual+" · "+x.picks.map(p=>p.pick+":"+p.outcome).join(",")),
      "","Frozen PRE 불변, 모델 자동 튜닝 및 무승인 main 병합 금지."
    ];
    await fs.writeFile("automation-state/report.md",lines.join("\n")+"\n");
    if(report.suspicious.length){
      const kst=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      await fs.writeFile("automation-state/review-title.txt","[Wisetoto OOS 점검] "+kst);
      await fs.writeFile("automation-state/review.md",[
        "# 자동 검토 후보",...report.suspicious.map(x=>"- "+x.game+": "+x.reason+" ("+x.stage+")"),
        "","데이터 소스·리그·팀 identity를 먼저 조사하세요. 확률을 경기 결과에 맞춰 튜닝하지 마세요.",
        "수정은 테스트/Preview API를 거친 별도 PR에서 수동 승인 후 병합합니다."
      ].join("\n")+"\n");
    }
    console.log("Completed",JSON.stringify({newPredictions:report.created,newVerified:report.verified.length,anomalies:report.suspicious.length,sourceError}));
    if(batchTimedOut){console.error("BATCH_INCOMPLETE_CHECKPOINTED");process.exitCode=1;}
    if(verificationTimedOut){console.error("VERIFY_RETRY_NEXT_SCAN");process.exitCode=1;}
    if(sourceError)process.exitCode=1; // never call a source-outage scan SUCCESS
    if(!verifyOnly&&due.length>0&&analysis.count===0){console.error("DUE_GAMES_NOT_ANALYZED:",due.length);process.exitCode=1;}
    if(!verifyOnly&&analysis.started&&(runReport.savedIds.length!==analysis.count||runReport.rejected>0)){console.error("OFFICIAL_PRE_INCOMPLETE",JSON.stringify({selected:analysis.count,saved:runReport.savedIds.length,rejected:runReport.rejected}));process.exitCode=1;}
    if(completeSnapshot.batchFailed>0){console.error("BATCH_FAILURES:",completeSnapshot.batchFailed);process.exitCode=1;}
  }finally{await browser.close();}
}

