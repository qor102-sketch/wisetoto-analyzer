// PR and research-executor only. This program cannot publish or push anything.
import fs from 'node:fs';
import {getRecords,TRACKER_KEY,eligibleAutoGame} from './logic.mjs';
import {assessTrackerRestore} from './official-pre-audit.mjs';
import {liveFeed,saveFeed} from './feed.mjs';
import {independentResults} from './official-handicap-shadow.mjs';
import {evaluateGoals} from './goal-input-shadow.mjs';
import {gradeOfficialSoccerPick} from '../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs';
import {fixtureKey as sourceKey} from './research/collect-first.mjs';
import {retainedIdentity} from './research/fixture-integrity.mjs';
import {auditLedger,prospectiveClock,reconcile,MIN_LEAD_MS,wilson,completeSoccerQuote} from './shadow-monitor.mjs';
import {CAPTURE_BRANCH,DATA_BRANCH,sha,hash,fixtureKey,loadLedger,planAppend,validateCapture,selectOffers} from './shadow-ledger.mjs';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2)+'\n');
const dir='automation-state',root=process.env.WISETOTO_STATE_ROOT,lroot=process.env.SHADOW_LEDGER_ROOT,runId=process.env.GITHUB_RUN_ID,attempt=process.env.GITHUB_RUN_ATTEMPT,ledgerCommit=process.env.SHADOW_LEDGER_COMMIT;
const branch=process.env.GITHUB_HEAD_REF||process.env.GITHUB_REF_NAME;
const dedicated=process.env.SHADOW_DEDICATED_REPO&&process.env.GITHUB_REPOSITORY===process.env.SHADOW_DEDICATED_REPO&&process.env.GITHUB_REPOSITORY!=='qor102-sketch/wisetoto-analyzer'&&['schedule','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)&&branch===process.env.SHADOW_DEDICATED_DEFAULT_BRANCH;
if(!root||!lroot||root===dir||!runId||!attempt||!/^([a-f0-9]{40})$/.test(ledgerCommit??'')||(![CAPTURE_BRANCH,'research/shadow-automation-20261229','research/shadow-automation-final-20261229'].includes(branch)&&!dedicated))throw Error('RESEARCH_BRANCH_ONLY');
const original=read(root+'/state.json'),pub=read(root+'/prior-public-history.json'),ledger=read(root+'/collect-first-state.json'),integrity=assessTrackerRestore(original,pub);
if(!integrity.ok)throw Error('OFFICIAL_ARCHIVE_INTEGRITY');
const rawHashes=Object.fromEntries(['state.json','prior-public-history.json','collect-first-state.json'].map(f=>[f,sha(fs.readFileSync(root+'/'+f))]));
const rows=getRecords(original),old=auditLedger(lroot);
const now=Date.now();
const F=Number.isFinite;

const counts={capture:old.captures.size,verified:old.results.size};
const scanKey='scan:'+runId+':'+attempt;
fs.mkdirSync(dir,{recursive:true});
if(process.argv[2]==='prepare'){
 const past=rows.filter(x=>x.verificationStatus==='VERIFIED'&&x.startMs<now&&F(x.verifiedAt)&&x.verifiedAt<now);
 write(dir+'/state.json',{schema:original.schema,localStorage:{[TRACKER_KEY]:JSON.stringify(past)},meta:{}});
 write(dir+'/collect-first-state.json',ledger);
 let observedAt=now,offers=[],sourceError=null;
 try{const f=await liveFeed('https://wisetoto-analyzer.vercel.app',{retries:2});observedAt=f.fetchedAt;offers=f.payload.games;
  const {selected:potential,counts,decisions}=selectOffers(offers,rows,old.captures,{now:observedAt,publishedAt:pub.publishedAt,eligible:(g,t)=>eligibleAutoGame(g,t)&&g.gameDateMs-t>=MIN_LEAD_MS});
  const selected=potential.filter(x=>{
   const ok=completeSoccerQuote(x.offer);
   if(!ok){counts.selected--;counts.incompleteQuote=(counts.incompleteQuote??0)+1;const d=decisions.find(y=>y.key===x.offer.key&&y.reason==='SELECTED');if(d)d.reason='INCOMPLETE_OR_SUSPENDED_QUOTE';}
   return ok;
  });
  for(const d of decisions)if(d.reason==='OUTSIDE_ELIGIBLE_WINDOW_OR_INVALID_OFFER')d.reason=!F(d.startMs)?'INVALID_START':d.startMs<=observedAt?'AFTER_KICKOFF':d.startMs-observedAt<MIN_LEAD_MS?'LEAD_LT65':d.startMs-observedAt>180*60000?'LEAD_GT180':'INVALID_OFFER';
  const games=selected.map(x=>x.offer);
  if(games.length)await saveFeed({...f,payload:{...f.payload,games,scopeExcluded:true,scopeOriginalGameCount:f.payload.games.length,scopeExcludedCount:f.payload.games.length-games.length}});
  write(dir+'/shadow-cycle-input.json',{selected,counts,decisions,observedAt,rawHashes,sourceError,officialPublishedAt:pub.publishedAt,offerCount:offers.length});
  if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'run='+String(games.length>0)+'\n');
  console.log('SHADOW_SELECTION',JSON.stringify({counts,observedAt,officialPublishedAt:pub.publishedAt,offerCount:offers.length,prior:old.captures.size}));
 }catch(e){
  sourceError=String(e.message).slice(0,300);write(dir+'/shadow-cycle-input.json',{selected:[],counts:{seen:0,selected:0},decisions:[],observedAt,rawHashes,sourceError,officialPublishedAt:pub.publishedAt,offerCount:0});
  if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'run=false\n');
  console.error('SHADOW_SOURCE_HELD',sourceError);
 }
}else if(process.argv[2]==='finish'){
 const input=read(dir+'/shadow-cycle-input.json'),state=read(dir+'/state.json'),fresh=getRecords(state),locks=state.meta?.officialGoalInputShadow?.locks??[];
 const runner=fs.existsSync(dir+'/official-pre-run.json')?read(dir+'/official-pre-run.json'):null;
 if(JSON.stringify(input.rawHashes)!==JSON.stringify(rawHashes))throw Error('OFFICIAL_SOURCE_MUTATED');
 const events=[],held=[],seen=new Set();let added=0;
 for(const lock of locks){
  try{
   const r=fresh.find(x=>x.id===lock.id),g=input.selected.filter(x=>x.official.id===r?.id&&fixtureKey(x.official)===fixtureKey(r)&&x.official.betmanIdentity===r.betmanIdentity);
   if(!r||g.length!==1||seen.has(r.id)||old.captures.has(r.id)||r.capturedAt<input.observedAt||now>=r.startMs)throw Error('NOT_EXACT_NEW_PREKICKOFF');
   const p=g[0].official;
   const c={lock,record:r,offer:g[0].offer,quoteObservedAt:input.observedAt,modelCommit:process.env.SHADOW_MODEL_COMMIT??process.env.GITHUB_SHA,runId,runAttempt:attempt};
   validateCapture(c);prospectiveClock(c);
   if(p.marketResults.length!==r.marketResults.length||p.marketResults.some(m=>!r.marketResults.some(x=>x.key===m.key&&x.market===m.market&&(x.marketSnapshot?.line??null)===(m.marketSnapshot?.line??null))))throw Error('SAME_MARKET_SET_REQUIRED');
   const provenance={kind:'official-pre-research',recordedBeforeKickoff:true,officialCapturedAt:p.capturedAt,officialPublishedAt:pub.publishedAt,officialPreDigest:hash({id:p.id,capturedAt:p.capturedAt,footballPre:p.footballPre,picks:p.picks,marketResults:p.marketResults}),officialPre:{id:p.id,capturedAt:p.capturedAt,footballPre:p.footballPre,picks:p.picks,marketResults:p.marketResults},officialArchiveHashes:rawHashes};
   events.push({kind:'capture',key:'capture:'+r.id,recordedAt:now,payload:{capture:c,provenance}});
   seen.add(r.id);added++;
  }catch(e){held.push({id:lock.id,reason:String(e.message).slice(0,160)});}
 }
 for(const x of input.selected)if(!seen.has(x.official.id)&&!held.some(h=>h.id===x.official.id))held.push({id:x.official.id,reason:process.env.SHADOW_RUNNER_OUTCOME==='failure'?'RUNNER_FAILED_BEFORE_LOCK':'NO_VALIDATED_CANDIDATE_LOCK'});
 const reconciliation=reconcile(input.selected,events,held);
 if(reconciliation.missing)throw Error('CAPTURE_ACCOUNTING_MISSING');
 const afterCaptures=planAppend(old,events),all=afterCaptures.captures,truth=independentResults(rows,ledger,now),pending=[],settled=[];
 // Existing exact official independently-confirmed results only. The archived
 // ESPN pregame identity must be retained by the independent source ledger.
 for(const [id,c] of all){
  const matches=rows.filter(r=>r.id===id&&fixtureKey(r)===fixtureKey(c.record)&&r.betmanIdentity===c.record.betmanIdentity);
  const r=matches[0],y=matches.length===1?truth.get(id):null;
  const led=ledger.records?.filter(z=>z.key===sourceKey({...c.record,gameDateMs:c.record.startMs}))??[],l=led.length===1?led[0]:null;
  const prior=old.results.get(id);
  if(prior){
   if(y&&(prior.homeScore!==y.h||prior.awayScore!==y.a))held.push({id,reason:'IMMUTABLE_RESULT_SOURCE_CONFLICT'});
   continue;
  }
  if(!y||!r||y.verifiedAt<=c.record.startMs||y.verifiedAt>now){pending.push({id,reason:matches.length>1?'OFFICIAL_ID_CONFLICT':'INDEPENDENT_FINAL_PENDING'});continue;}
  const s=c.lock.data.source,p=r.independentFinal;
  // If a source differs from the frozen ESPN event, do not assume equivalence.
  const provider=l?.resultSource??p?.source,providerGameId=String(l?.finalProviderGameId??p?.providerGameId??''),evidence=l?.finalEvidence??p?.evidence;
  const eps=l?retainedIdentity(l,now).some(x=>x.provider==='ESPN'&&x.scope==='축구:'+s.league&&x.id===String(s.id)):provider==='ESPN'&&providerGameId===String(s.id);
  if(provider!=='ESPN'||providerGameId!==String(s.id)||!eps||!evidence){pending.push({id,reason:'FROZEN_PROVIDER_ID_UNCONFIRMED'});continue;}
  const localDate=new Date(c.record.startMs).toISOString().slice(0,10).replaceAll('-','');
  const source={provider,providerGameId,evidence,url:'https://site.api.espn.com/apis/site/v2/sports/soccer/'+s.league+'/scoreboard?dates='+localDate,providerHomeId:s.homeId,providerAwayId:s.awayId,verifiedAt:y.verifiedAt,ledgerKey:l?.key??p?.ledgerKey??null,rawFinal:l?.final??r.result,officialIndependentFinal:p??null};
  // Manual independent league and club evidence reviewed 2026-12-29:
  // only attaches when fixture, frozen provider event and score ALL agree.
  if(id==='live:betman:코번트리시티|첼시|1798380000000|축구:1798380000000'&&s.id==='401878736'&&c.record.startMs===1798380000000&&c.record.league==='잉글랜드 프리미어리그'&&y.h===1&&y.a===3)source.leagueCrosscheck={provider:'Premier League',matchId:'2645356',home:'Coventry City',away:'Chelsea',kickoffUtc:'2026-12-27T14:00:00Z',score:[1,3],reviewDateKst:'2026-12-29',matchUrl:'https://www.premierleague.com/en/match/2645356/coventry-city-vs-chelsea/info',reportUrl:'https://www.premierleague.com/en/news/4807705/match-report-coventry-city-1-3-chelsea',clubReport:'https://www.chelseafc.com/en/news/article/match-report-coventry-city-1-3-chelsea'};
  events.push({kind:'verified',key:'verified:'+id,recordedAt:now,payload:{recordId:id,captureDigest:hash(c),fixtureKey:fixtureKey(c.record),homeScore:y.h,awayScore:y.a,verifiedAt:y.verifiedAt,regulation:true,source,officialArchiveHashes:rawHashes}});
  settled.push(id);
 }
 const withResults=planAppend(old,events),evalRows=[],proof=[];
 for(const [id,p] of withResults.results){
  const c=withResults.captures.get(id),r={...c.record,result:{homeScore:p.homeScore,awayScore:p.awayScore},verifiedAt:p.verifiedAt,verificationStatus:'VERIFIED'};
  r.marketResults=r.marketResults.map(m=>{const g=gradeOfficialSoccerPick(m,r.result);return g?{...m,...g}:m;});
  evalRows.push(r);proof.push({recordId:id,verifiedAt:p.verifiedAt});
 }
 const evaluation=evaluateGoals({locks:[...withResults.captures.values()].map(x=>x.lock)},evalRows,proof);
 // Keep point estimates and paired fixture changes, with intervals per independent market bucket.
 for(const [name,v] of Object.entries(evaluation.cohorts)){
  for(const m of Object.values(v.markets)){
   m.confidence95={baseline:wilson(Math.round(m.baseline.hit*m.n),m.n),candidate:wilson(Math.round(m.candidate.hit*m.n),m.n),official:wilson(Math.round(m.officialAccuracy*m.n),m.n)};
  }
  const fixtureChanges={improved:0,worsened:0,tied:0,compared:0},drawCalibration={};
  for(const r of evalRows){
   const c=withResults.captures.get(r.id);if(!c?.lock.data.variants[name])continue;
   const e=evaluateGoals({locks:[c.lock]},[r],[{recordId:r.id,verifiedAt:r.verifiedAt}]).cohorts[name];
   const ms=Object.entries(e?.markets??{}).filter(([k])=>k.endsWith(' CALIBRATED_FIXED_PRE_RULE'));
   if(ms.length){const delta=ms.reduce((a,[,m])=>a+m.candidate.hit-m.officialAccuracy,0);fixtureChanges.compared++;fixtureChanges[delta>0?'improved':delta<0?'worsened':'tied']++;}
   const buckets=new Set();
   for(const m of [...c.lock.data.markets].sort((a,b)=>a.key.localeCompare(b.key))){
    const p=r.marketResults.find(x=>x.key===m.key),b=m.calibrated?.baseline,q=m.calibrated?.[name];
    if(!p?.actualLabel||!b||!q||!Object.hasOwn(b,'무')||!Object.hasOwn(q,'무')||b[p.actualLabel]===undefined||q[p.actualLabel]===undefined||buckets.has(m.market))continue;
    buckets.add(m.market);
    const y=Number(p.actualLabel==='무'),v=drawCalibration[m.market]??={n:0,actual:0,baselineSum:0,candidateSum:0,baselineBrier:0,candidateBrier:0};v.n++;v.actual+=y;v.baselineSum+=b['무'];v.candidateSum+=q['무'];v.baselineBrier+=(b['무']-y)**2;v.candidateBrier+=(q['무']-y)**2;
   }
  }
  v.fixtureChangesVsOfficialFixedRule=fixtureChanges;
  v.drawCalibration=Object.fromEntries(Object.entries(drawCalibration).map(([k,d])=>[k,{n:d.n,actualRate:d.actual/d.n,actualRate95:wilson(d.actual,d.n),baselineProbability:d.baselineSum/d.n,candidateProbability:d.candidateSum/d.n,baselineBrier:d.baselineBrier/d.n,candidateBrier:d.candidateBrier/d.n}]));
 }
 const form=runner?.independentForm??null,allC=[...withResults.captures.values()],total=allC.length,five=allC.filter(x=>x.lock.data.formCounts?.every(n=>n>=5)).length,ten=allC.filter(x=>x.lock.data.formCounts?.every(n=>n>=10)).length;
 for(const [name,v] of Object.entries(evaluation.cohorts)){
  const cohort=evalRows.filter(r=>withResults.captures.get(r.id)?.lock?.data?.variants?.[name]);
  v.spanDays=cohort.length>1?(Math.max(...cohort.map(r=>r.startMs))-Math.min(...cohort.map(r=>r.startMs)))/86400000:0;
  v.progress={verified:cohort.length,target:80,days:v.spanDays,targetDays:28};v.manualReviewReady=false;
 }
 const stale=!F(Date.parse(pub.publishedAt))||now-Date.parse(pub.publishedAt)>2*3600000;
 const status=input.sourceError?'SOURCE_HELD':process.env.SHADOW_RUNNER_OUTCOME==='failure'?'RUNNER_FAILED':held.length?'REVIEW_REQUIRED':stale?'STALE_OFFICIAL_PRE':'OK';
 const summary={schema:'shadow-report-v1',generatedAt:new Date(now).toISOString(),runId,attempt,status,officialPublishedAt:pub.publishedAt,officialIntegrity:{published:integrity.publishedCount,restored:integrity.restoredCount,previousLocks:integrity.shadowIntegrity?.previous,restoredLocks:integrity.shadowIntegrity?.restored},newCaptures:added,newVerified:settled.length,totalCaptures:total,verified:withResults.results.size,pending:total-withResults.results.size,selection:input.counts,selectionDecisions:input.decisions,reconciliation,offerCount:input.offerCount,sourceError:input.sourceError,held,pendingReasons:pending,formCoverage:{captured:total,bothFive:five,bothTen:ten,run:form},candidateMetrics:evaluation,ledgerIntegrity:true,officialChanged:false,autoPromote:false,campaign:{target:80,targetDays:28,verified:withResults.results.size,spanDays:evalRows.length>1?(Math.max(...evalRows.map(r=>r.startMs))-Math.min(...evalRows.map(r=>r.startMs)))/86400000:0},runnerError:process.env.SHADOW_RUNNER_OUTCOME==='failure'?'RESEARCH_RUNNER_FAILURE':null};
 events.push({kind:'scan',key:scanKey,recordedAt:now,payload:{runId,attempt,status,summary}});
 const plan=planAppend(old,events);
 const result={schema:'shadow-append-plan-v1',targetBranch:DATA_BRANCH,baseCommit:ledgerCommit,baseIndexHash:hash(old.index),previousHead:old.index.head,index:plan.index,files:plan.files,summary,officialChanged:false};
 write('/tmp/shadow-append-plan.json',result);
 console.log('SHADOW_CYCLE_REPORT',JSON.stringify(summary));console.log('SHADOW_APPEND',JSON.stringify({baseCommit:ledgerCommit,previousHead:old.index.head,newHead:plan.index.head,entries:plan.index.entries.length,files:Object.keys(plan.files),oldCaptureCount:counts.capture,oldVerifiedCount:counts.verified}));
}else throw Error('UNKNOWN_MODE');
