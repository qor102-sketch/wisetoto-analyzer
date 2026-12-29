import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {blank,hash,planAppend,writePlan} from './shadow-ledger.mjs';
import {auditLedger,prospectiveClock,reconcile,verifyMonitoredPlan,wilson,completeSoccerQuote} from './shadow-monitor.mjs';
import {publicationGate} from './shadow-scheduler-guard.mjs';
const t=1798400000000,base='a'.repeat(40),root=()=>fs.mkdtempSync(path.join(os.tmpdir(),'shadow-final-'));
const empty=()=>({index:blank(),captures:new Map(),results:new Map(),events:[],keys:new Set()});
test('orphan event and missing indexed file detected; existing chain stays intact',()=>{
 const r=root(),old=empty(),s={kind:'scan',key:'scan:1:1',recordedAt:t,payload:{runId:'1',attempt:'1',status:'OK'}},p=planAppend(old,[s]);writePlan(r,p);assert.equal(auditLedger(r).events.length,1);
 const f=path.join(r,'events','orphan.json');fs.writeFileSync(f,'{}');assert.throws(()=>auditLedger(r),/ORPHAN/);fs.unlinkSync(f);fs.unlinkSync(path.join(r,p.index.entries[0].path));assert.throws(()=>auditLedger(r));
});
test('65-minute lock and five-minute freshness including late artifact',()=>{
 const c={record:{startMs:t,capturedAt:t-65*60000-1000},lock:{data:{lockedAt:t-65*60000,source:{observedAt:t-65*60000-1000}}},quoteObservedAt:t-65*60000-1000};
 assert.doesNotThrow(()=>prospectiveClock(c,t-65*60000));
 assert.throws(()=>prospectiveClock(c,t-65*60000+1),/ARTIFACT_LEAD/);
 assert.throws(()=>prospectiveClock({...c,quoteObservedAt:t-71*60000}),/STALE_QUOTE/);
 const x=structuredClone(c);x.lock.data.source.observedAt=t-71*60000;assert.throws(()=>prospectiveClock(x),/STALE_FORM/);
 x.lock.data.lockedAt=t-64*60000;assert.throws(()=>prospectiveClock(x),/LOCK_LEAD/);
});
test('complete market quote requires exact labels and real numerical odds',()=>{
 const q={type:'moneyline',selections:['승','무','패'].map(label=>({label,odds:2}))},g={markets:[q]};
 assert.equal(completeSoccerQuote(g),true);
 for(const mutate of [x=>x.markets[0].selections.pop(),x=>x.markets[0].selections[0].odds=null,x=>x.markets[0].selections[0].odds='2',x=>x.markets[0].selections[0].label='무',x=>x.markets[0].status={buyReject:'Y'},x=>x.markets[0].type='handicap']){
  const y=structuredClone(g);mutate(y);assert.equal(completeSoccerQuote(y),false);
 }
});
test('selected fixtures accounted; unknown/duplicate capture and missing decisions detected',()=>{
 const selected=['a','b'].map(id=>({official:{id}})),events=[{kind:'capture',payload:{capture:{record:{id:'a'}}}}];
 assert.equal(reconcile(selected,events,[]).missing,1);
 const r=reconcile(selected,events,[{id:'b',reason:'NO_VALIDATED_CANDIDATE_LOCK'}]);assert.equal(r.missing,0);assert.equal(r.unexplained,1);assert.equal(r.locked,1);assert.equal(r.held,1);
 assert.throws(()=>reconcile(selected,[...events,...events],[]),/UNEXPECTED_CAPTURE/);
 assert.throws(()=>reconcile([...selected,selected[0]],events,[]),/DUPLICATE_ID/);
});
test('prior attempt artifact, interrupted capture, expired plan and unknown jobs block next cycle',()=>{
 const r={id:1,run_number:1,run_attempt:1,display_title:'shadow-collect'},current={id:2,run_number:2,run_attempt:1},index=blank();
 const a=(name,expired=false)=>({name,expired,workflow_run:{id:1}});
 assert.equal(publicationGate(index,[r],[],current).blocks[0].reason,'NO_PROOF_CAPTURE_NOT_STARTED');
 assert.equal(publicationGate(index,[r],[a('shadow-intent-1-1')],current).blocks[0].reason,'INTENT_WITHOUT_PLAN');
 assert.equal(publicationGate(index,[r],[a('shadow-append-plan-1-1')],current).blocks[0].reason,'PLAN_UNPUBLISHED');
 assert.equal(publicationGate(index,[r],[a('shadow-append-plan-1-1',true)],current).blocks[0].reason,'PLAN_EXPIRED');
 const p={...index,entries:[{key:'scan:1:1'}]};assert.equal(publicationGate(p,[r],[a('shadow-append-plan-1-1')],current).ok,true);
 const skipped={...r,attemptJobs:{1:[{name:'collect',steps:[{name:'Persist capture intent',conclusion:'skipped'}]}]}};assert.equal(publicationGate(index,[skipped],[],current).ok,true);
 assert.throws(()=>publicationGate(index,[r],[a('shadow-append-plan-1-1'),a('shadow-append-plan-1-1')],current),/DUPLICATE/);
 const retry={...r,run_attempt:2};assert.equal(publicationGate(index,[retry],[a('shadow-intent-1-1')],retry).ok,false);
});
test('publication counts and exact summary verified, malformed accounting rejected',()=>{
 const old=empty(),summary={runId:'1',attempt:'1',newCaptures:0,newVerified:0,totalCaptures:0,verified:0,pending:0,selection:{selected:0},reconciliation:reconcile([],[],[])};
 const e={kind:'scan',key:'scan:1:1',recordedAt:t,payload:{runId:'1',attempt:'1',status:'OK',summary}},p=planAppend(old,[e]),plan={schema:'shadow-append-plan-v1',targetBranch:'research/shadow-ledger-20261229',officialChanged:false,baseCommit:base,baseIndexHash:hash(old.index),previousHead:null,index:p.index,files:p.files,summary};
 const opts={currentCommit:base,artifactCreatedAt:t+1000,runId:'1',attempt:'1'};
 assert.equal(verifyMonitoredPlan(old,plan,opts).index.entries.length,1);
 assert.throws(()=>verifyMonitoredPlan(old,{...plan,summary:{...summary,newCaptures:1}},opts),/SCAN_SUMMARY/);
 const bad=structuredClone(e);bad.payload.summary.newCaptures=1;const b=planAppend(old,[bad]);assert.throws(()=>verifyMonitoredPlan(old,{...plan,index:b.index,files:b.files,summary:bad.payload.summary},opts),/SCAN_COUNT/);
});
test('Wilson confidence intervals only with actual nonzero sample',()=>{
 assert.equal(wilson(0,0),null);const [a,b]=wilson(1,1);assert.ok(a>.20&&a<.21&&b<=1.000001);const [c,d]=wilson(0,1);assert.equal(c,0);assert.ok(d>.79&&d<.80);
});
