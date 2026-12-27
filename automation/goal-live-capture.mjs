// Isolated, same-time research runner; executes only from the research PR workflow.
// Never calls publish.mjs or writes the restored official archive.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {getRecords,TRACKER_KEY,eligibleAutoGame,dueGames,sportName} from './logic.mjs';
import {assessTrackerRestore} from './official-pre-audit.mjs';
import {liveFeed,saveFeed} from './feed.mjs';
import {prepareOfficialForm} from './official-form.mjs';
import {independentResults} from './official-handicap-shadow.mjs';
import {evaluateGoals} from './goal-input-shadow.mjs';
import {gradeOfficialSoccerPick} from '../WisetotoAnalyzer-LiveFree/src/lib/official-soccer-settlement.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2)+'\n');
const version='goal-live-capture-v1',dir='automation-state';
const root=process.env.WISETOTO_STATE_ROOT;
if(!root||root===dir||!process.env.GITHUB_RUN_ID||process.env.GITHUB_HEAD_REF!=='research/goal-input-quality-20261227')throw Error('RESEARCH_PR_ONLY');
const original=read(root+'/state.json'),pub=read(root+'/prior-public-history.json'),ledger=read(root+'/collect-first-state.json');
const integrity=assessTrackerRestore(original,pub);
if(!integrity.ok)throw Error('OFFICIAL_ARCHIVE_INTEGRITY');
const rows=getRecords(original);
const oldFile='/tmp/previous-goal-research.json';
const old=fs.existsSync(oldFile)?read(oldFile):null;
if(old&&(old.version!==version||hash(old.payload)!==old.digest||!Array.isArray(old.payload.captures)||new Set(old.payload.captures.map(x=>x.lock.id)).size!==old.payload.captures.length||old.payload.captures.some(x=>hash(x.lock.data)!==x.lock.digest)))throw Error('PRIOR_RESEARCH_INTEGRITY');
const captures=old?.payload.captures??[];
if(captures.some(x=>!x.record||x.lock.id!==x.record.id||x.lock.data.capturedAt!==x.record.capturedAt||x.lock.data.lockedAt>=x.record.startMs||x.quoteObservedAt>x.record.capturedAt))throw Error('PRIOR_RESEARCH_TIME_OR_ID');
const now=Date.now();
function fixtureKey(r){return JSON.stringify([r.league,r.home,r.away,r.startMs??r.gameDateMs??Date.parse(r.gameDate)]);}
if(process.argv[2]==='prepare'){
 // Official archive stays outside this directory. Only past VERIFIED rows seed
 // the local browser. Previously captured research fixtures are not repeated.
 fs.mkdirSync(dir,{recursive:true});
 const past=rows.filter(x=>x.verificationStatus==='VERIFIED'&&x.startMs<now&&Number.isFinite(x.verifiedAt)&&x.verifiedAt<now);
 const state={schema:original.schema,localStorage:{[TRACKER_KEY]:JSON.stringify(past)},meta:{}};
 write(dir+'/state.json',state);write(dir+'/collect-first-state.json',ledger);
 const f=await liveFeed('https://wisetoto-analyzer.vercel.app');
 const known=new Set(captures.map(x=>fixtureKey(x.record)));
 const eligible=f.payload.games.filter(g=>sportName(g.sport)==='축구'&&eligibleAutoGame(g,f.fetchedAt));
 const games=eligible.filter(g=>!known.has(fixtureKey(g)));
 const payload={...f.payload,games,scopeExcluded:true,scopeOriginalGameCount:f.payload.games.length,scopeExcludedCount:f.payload.games.length-games.length};
 if(games.length)await saveFeed({...f,payload});
 // An already sealed fixture can receive a separate quality diagnostic
 // before kickoff; never replace its sealed prediction or input conditions.
 const sealed=eligible.filter(g=>known.has(fixtureKey(g))).slice(0,3);
 const followup=sealed.length&&!games.length?await prepareOfficialForm(sealed,ledger.records??[],{researchTen:true}):null;
 write(dir+'/goal-live-input.json',{observedAt:f.fetchedAt,eligible:eligible.length,alreadySealed:eligible.length-games.length,games,followup,priorCount:captures.length,officialHash:hash(original)});
 console.log('GOAL_LIVE_OFFER',JSON.stringify({observedAt:f.fetchedAt,eligible:eligible.length,unsealed:games.length,priorCount:captures.length,fixtures:games.map(g=>[g.league,g.home,g.away,g.gameDateMs??g.gameDate])}));
 if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'run='+String(games.length>0)+'\n');
}else if(process.argv[2]==='finish'){
 const input=read(dir+'/goal-live-input.json'),state=read(dir+'/state.json'),fresh=getRecords(state),locks=state.meta?.officialGoalInputShadow?.locks??[],attempt=fs.existsSync(dir+'/official-pre-run.json')?read(dir+'/official-pre-run.json'):null;
 const seen=new Set(captures.map(c=>c.lock.id)),keys=new Set(captures.map(c=>fixtureKey(c.record))),added=[];
 for(const lock of locks){
  const d=lock.data,r=fresh.find(x=>x.id===lock.id),g=input.games.filter(x=>fixtureKey(x)===fixtureKey(r??{}));
  if(!r||g.length!==1||seen.has(lock.id)||keys.has(fixtureKey(r))||hash(d)!==lock.digest||d.lockedAt>=r.startMs||r.capturedAt<input.observedAt||r.capturedAt!==d.capturedAt||r.verificationStatus!=='PENDING'||r.result!=null)throw Error('RESEARCH_CAPTURE_INVALID');
  seen.add(lock.id);keys.add(fixtureKey(r));
  added.push({lock,record:r,offer:g[0],quoteObservedAt:input.observedAt,modelCommit:process.env.GITHUB_SHA,modelHead:process.env.WISETOTO_RESEARCH_HEAD_SHA??null,runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT});
 }
 const all=[...captures,...added];
 // Later runs may match exact research fixtures to independently confirmed
 // official finals. Settle research picks independently, never touch official.
 const truth=independentResults(rows,ledger,now),evalRows=[],proof=[];
 for(const c of all){
  const matches=rows.filter(r=>fixtureKey(r)===fixtureKey(c.record)&&r.sport===c.record.sport&&r.id===c.record.id);
  if(matches.length!==1)continue;
  const official=matches[0],y=truth.get(official.id);
  if(!y||y.verifiedAt<=c.record.startMs||y.verifiedAt>now)continue;
  const r={...c.record,result:{homeScore:y.h,awayScore:y.a},verifiedAt:y.verifiedAt,verificationStatus:'VERIFIED'};
  r.marketResults=r.marketResults.map(m=>{const g=gradeOfficialSoccerPick(m,r.result);return g?{...m,...g}:m;});
  evalRows.push(r);proof.push({recordId:r.id,verifiedAt:y.verifiedAt});
 }
 const evaluation=evaluateGoals({locks:all.map(x=>x.lock)},evalRows,proof);
 const prior=old?.payload.runs??[],run={runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,modelCommit:process.env.GITHUB_SHA,observedAt:input.observedAt,eligible:input.eligible,alreadySealed:input.alreadySealed,selected:attempt?.selected??0,baselineSaved:attempt?.savedIds?.length??0,form:attempt?.independentForm??null,followupForm:input.followup?.report??null,added:added.length,reason:attempt?.reason??'NO_ELIGIBLE_FIXTURE'};
 const payload={captures:all,runs:[...prior,{...run,followupSourceEntries:input.followup?.entries??[]}],evaluation,verified:evalRows.length,campaign:{required:80,daysRequired:28,spanDays:evalRows.length>1?(Math.max(...evalRows.map(r=>r.startMs))-Math.min(...evalRows.map(r=>r.startMs)))/86400000:0,autoPromote:false},officialChanged:false};
 write('/tmp/goal-research-capture.json',{version,payload,digest:hash(payload)});
 console.log('GOAL_LIVE_RESEARCH',JSON.stringify({run,locks:all.length,verified:evalRows.length,campaign:payload.campaign,evaluation,integrity,officialHashUnchanged:hash(read(root+'/state.json'))===input.officialHash,fixtures:added.map(c=>({id:c.record.id,home:c.record.home,away:c.record.away,league:c.record.league,capturedAt:c.record.capturedAt,startMs:c.record.startMs,variants:c.lock.data.variants,held:c.lock.data.held,formCounts:c.lock.data.formCounts}))}));
}else throw Error('UNKNOWN_MODE');
