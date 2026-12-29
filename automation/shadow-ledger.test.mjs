import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {blank,hash,planAppend,writePlan,loadLedger,validateCapture,selectOffers,fixtureKey} from './shadow-ledger.mjs';
const t=1798400000000,make=()=>{
 const m={key:'seq:1',market:'승무패',marketSnapshot:{type:'moneyline',line:null},pick:'승',odds:2,probability:45};
 const r={id:'r1',sport:'축구',league:'L',home:'A',away:'B',fixtureKey:'a:b',betmanIdentity:'a|b|'+t+'|축구',startMs:t,capturedAt:t-10000,verificationStatus:'PENDING',result:null,marketResults:[m]};
 const g={sport:'soccer',league:'L',home:'A',away:'B',gameKey:'a:b',key:'a|b|'+t+'|soccer',gameDateMs:t,markets:[{matchSeq:1,type:'moneyline',line:null,selections:[{label:'승',odds:2},{label:'무',odds:3},{label:'패',odds:4}]}]};
 const d={recordId:r.id,modelVersion:'goal-input-shadow-v1',capturedAt:r.capturedAt,startMs:t,lockedAt:t-9000,source:{provider:'ESPN',league:'eng.1',id:'123',homeId:'1',awayId:'2',observedAt:t-11000},variants:{baseline:[1.2,1],noSecondShrink:[1.3,1.1]},markets:[{key:m.key,market:m.market,officialPick:m.pick,officialProbability:45,probabilities:{baseline:{승:.45,무:.3,패:.25},noSecondShrink:{승:.46,무:.29,패:.25}},choices:{baseline:'승',noSecondShrink:'승'}}]};
 return {record:r,offer:g,lock:{id:r.id,data:d,digest:hash(d)},quoteObservedAt:t-12000,modelCommit:'a'.repeat(40)};
};
const empty=()=>({index:blank(),captures:new Map(),results:new Map(),events:[]});
const event=c=>({kind:'capture',key:'capture:'+c.record.id,recordedAt:t-8000,payload:{capture:c,provenance:{kind:'official-pre-research',recordedBeforeKickoff:true,officialCapturedAt:t-20000}}});
test('append, identical retry, conflict, immutable old event and index crash recovery',()=>{
 const c=make(),e=event(c),p=planAppend(empty(),[e]),root=fs.mkdtempSync(path.join(os.tmpdir(),'shadow-ledger-'));writePlan(root,p);
 const old=loadLedger(root),original=fs.readFileSync(path.join(root,old.index.entries[0].path),'utf8');
 assert.equal(old.captures.size,1);assert.equal(planAppend(old,[e]).index.head,old.index.head);
 const bad=structuredClone(e);bad.recordedAt++;assert.throws(()=>planAppend(old,[bad]),/DUPLICATE_CONFLICT/);
 const result={kind:'verified',key:'verified:r1',recordedAt:t+10000000,payload:{recordId:'r1',captureDigest:hash(c),fixtureKey:fixtureKey(c.record),homeScore:1,awayScore:0,verifiedAt:t+9000000,regulation:true,source:{provider:'ESPN',providerGameId:'123',evidence:'ESPN_SCOREBOARD_FINAL',url:'https://example.test'}}};
 const next=planAppend(old,[result]),file=Object.keys(next.files)[0];fs.writeFileSync(path.join(root,file),JSON.stringify(next.files[file]));assert.equal(loadLedger(root).results.size,0);writePlan(root,next);
 assert.equal(loadLedger(root).results.size,1);assert.equal(fs.readFileSync(path.join(root,old.index.entries[0].path),'utf8'),original);
 fs.writeFileSync(path.join(root,file),'{}');assert.throws(()=>loadLedger(root),/CHAIN_HASH/);
});
test('kickoff, duplicate fixture, malformed vector and market IDs fail closed',()=>{
 const c=make();assert.doesNotThrow(()=>validateCapture(c));
 for(const mutate of [x=>x.lock.data.lockedAt=t,x=>x.lock.data.source.observedAt=t,x=>x.lock.data.markets[0].probabilities.baseline.승=.9,x=>x.offer.markets[0].matchSeq=2]){
  const x=structuredClone(c);mutate(x);x.lock.digest=hash(x.lock.data);assert.throws(()=>validateCapture(x));
 }
 const p=planAppend(empty(),[event(c)]),x=make();x.record.id='r2';x.lock.id=x.lock.data.recordId='r2';x.lock.digest=hash(x.lock.data);assert.throws(()=>planAppend({index:p.index,captures:p.captures,results:p.results,events:Object.values(p.files)},[event(x)]),/DUPLICATE_FIXTURE/);
});
test('only exact already-saved official PRE and fresh snapshot; no NBA or after kickoff',()=>{
 const c=make(),opts={now:t-20000,publishedAt:new Date(t-30000).toISOString(),eligible:()=>true},r={...c.record,capturedAt:t-30000};
 assert.equal(selectOffers([c.offer],[r],new Map(),opts).selected.length,1);
 assert.equal(selectOffers([c.offer],[],new Map(),opts).counts.missingOfficial,1);
 assert.equal(selectOffers([c.offer],[r,r],new Map(),opts).counts.identityConflict,1);
 assert.equal(selectOffers([c.offer],[r],new Map([['r1',c]]),opts).counts.duplicate,1);
 assert.equal(selectOffers([c.offer],[r],new Map(),{...opts,publishedAt:new Date(0).toISOString()}).counts.staleOfficial,1);
 assert.equal(selectOffers([c.offer],[r],new Map(),{...opts,eligible:()=>false}).counts.notEligible,1);
 const bad=structuredClone(c.offer);bad.markets[0].line=1;assert.equal(selectOffers([bad],[r],new Map(),opts).counts.marketConflict,1);
 assert.equal(selectOffers([{...c.offer,sport:'basketball'}],[r],new Map(),opts).selected.length,0);
});

test('publisher rejects stale ref, modified prefix, late artifact and missing scan',async()=>{
 const {verifyAppendPlan}=await import('./shadow-ledger.mjs'),old={...empty(),keys:new Set()},c=make();c.runId='1';c.runAttempt='2';
 const s={kind:'scan',key:'scan:1:2',recordedAt:t-7000,payload:{runId:'1',attempt:'2',status:'OK'}};
 const p=planAppend(old,[event(c),s]),plan={schema:'shadow-append-plan-v1',targetBranch:'research/shadow-ledger-20261229',baseCommit:'a'.repeat(40),baseIndexHash:hash(old.index),previousHead:null,index:p.index,files:p.files,summary:{runId:'1',attempt:'2'},officialChanged:false};
 const opts={currentCommit:'a'.repeat(40),artifactCreatedAt:t-6000,runId:'1',attempt:'2'};
 assert.equal(verifyAppendPlan(old,plan,opts).captures.size,1);
 assert.throws(()=>verifyAppendPlan(old,plan,{...opts,currentCommit:'b'.repeat(40)}),/PUBLISH_BASE/);
 assert.throws(()=>verifyAppendPlan(old,plan,{...opts,artifactCreatedAt:t+1}),/PUBLISH_LATE_CAPTURE/);
 const x=structuredClone(plan);x.files[x.index.entries[0].path].payload.capture.record.id='tampered';assert.throws(()=>verifyAppendPlan(old,x,opts),/PUBLISH_EVENT/);
 assert.equal(selectOffers([c.offer,c.offer],[{...c.record,capturedAt:t-30000}],new Map(),{now:t-20000,publishedAt:new Date(t-30000).toISOString(),eligible:()=>true}).counts.identityConflict,2);
});
