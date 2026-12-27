import test from 'node:test';
import assert from 'node:assert/strict';
import {appendGoalLocks,candidateInputs,evaluateGoals} from './goal-input-shadow.mjs';
const t=1798330000000,league='네덜란드 에레디비시';
const fixtures=(team,start,side)=>Array.from({length:5},(_,i)=>({id:String(start+i),startTime:new Date(t-(i+2)*86400000).toISOString(),teamSide:side,providerLeague:'ned.1',providerHomeId:side==='home'?team:String(700+i),providerAwayId:side==='away'?team:String(800+i),homeScore:1,awayScore:1,source:'official-espn-form-v1',providerSourceUrl:'https://site.api.espn.com/apis/site/v2/sports/soccer/ned.1/scoreboard?dates=20261220'}));
const entry={version:'official-espn-form-v1',providerLeague:'ned.1',league,providerGameId:'100',providerHomeId:'101',providerAwayId:'102',home:'A',away:'B',startMs:t+10000,observedAt:t-1000,recentSummary:{home:{fixtures:fixtures('101',200,'home')},away:{fixtures:fixtures('102',300,'away')}}};
const evidence=side=>({source:entry.version,observedAt:entry.observedAt,providerGameId:entry.providerGameId,eventIds:entry.recentSummary[side].fixtures.map(x=>x.id)});
const r={id:'r',sport:'축구',league,home:'A',away:'B',startMs:entry.startMs,capturedAt:t,verificationStatus:'PENDING',footballPre:{expectedHome:1.25,expectedAway:1.17,homeRecentSample:5,awayRecentSample:5,homeVenueSample:5,awayVenueSample:5,independentFormEvidence:{home:evidence('home'),away:evidence('away')}},marketResults:[{key:'seq:1',market:'승무패',pick:'승',probability:40,marketSnapshot:{type:'moneyline'}}]};
const q={'승':.4,'무':.2,'패':.4};
test('original formula reproduction, no second shrink and venue candidate use exact preobserved input',()=>{
 const x=candidateInputs(entry,r,q);assert.equal(x.reason,'READY');assert.ok(x.variants.noSecondShrink[0]<1.25);assert.ok(x.variants.venue);assert.equal(x.held.opponent,'NO_PREOBSERVED_PROVIDER_RATING_SERIES');
});
test('hold missing proof, future observations, mismatched identity, incorrect original lambda',()=>{
 const e=structuredClone(entry);e.recentSummary.home.fixtures[0].providerHomeId='999';assert.equal(candidateInputs(e,r,q).reason,'PROVEN_FORM_MISSING');
 assert.equal(candidateInputs({...entry,observedAt:t+1},r,q).reason,'IDENTITY_OR_TIME_OR_MARKET_MISSING');
 assert.equal(candidateInputs(entry,{...r,footballPre:{...r.footballPre,expectedHome:1.7}},q).reason,'BASELINE_REPRODUCTION_MISMATCH');
});
test('walk-forward history excludes target and future; preserve previous research locks',()=>{
 const history=Array.from({length:12},(_,i)=>({id:'prior'+i,league,startMs:t-86400000,verifiedAt:t-10000,homeScore:2,awayScore:1}));
 assert.ok(candidateInputs(entry,r,q,history).variants.league);
 assert.ok(!candidateInputs(entry,r,q,history.map(x=>({...x,verifiedAt:t+1}))).variants.league);
 const args=[ [r],[entry],[{recordId:r.id,line:0,market:q}],history,t+1];
 const x=appendGoalLocks(null,...args);assert.equal(x.added,1);const original=JSON.stringify(x.state);
 assert.equal(appendGoalLocks(x.state,...args).added,0);assert.equal(JSON.stringify(x.state),original);
 assert.equal(appendGoalLocks(null,...args.slice(0,-1),r.startMs).added,0);
 assert.equal(evaluateGoals(x.state,[r],[]).locks,1);
 const final={...r,result:{homeScore:0,awayScore:0},marketResults:r.marketResults.map(m=>({...m,resultStatus:'MISS'}))};
 const v=evaluateGoals(x.state,[final],[{recordId:r.id}]);assert.equal(v.cohorts.noSecondShrink.fixtures,1);assert.equal(v.cohorts.noSecondShrink.markets['1X2 RAW'].n,1);
 const tampered=structuredClone(x.state);tampered.locks[0].data.startMs++;assert.throws(()=>evaluateGoals(tampered,[],[]),/INTEGRITY/);
});

test('calibrated argmax is separate from fixed original selection rule',async()=>{
 const {createHash}=await import('node:crypto');
 const market={key:'seq:2',market:'U/O 3.5',pick:'오버',probability:51,marketSnapshot:{type:'total',line:3.5},resultStatus:'HIT'};
 const frozen={...r,result:{homeScore:3,awayScore:1},marketResults:[market]};
 const data={recordId:r.id,startMs:r.startMs,capturedAt:r.capturedAt,lockedAt:t+1,variants:{baseline:[1.8,2],noSecondShrink:[1.5,1.9]},markets:[{key:market.key,market:market.market,officialPick:market.pick,probabilities:{baseline:{오버:.51,언더:.49},noSecondShrink:{오버:.46,언더:.54}},calibrated:{baseline:{오버:.48,언더:.52},noSecondShrink:{오버:.44,언더:.56}}}]};
 const x=evaluateGoals({locks:[{id:r.id,data,digest:createHash('sha256').update(JSON.stringify(data)).digest('hex')}]},[frozen],[{recordId:r.id}]).cohorts.noSecondShrink.markets;
 assert.equal(x['U/O 3.5 CALIBRATED'].baseline.hit,0);
 assert.equal(x['U/O 3.5 CALIBRATED_FIXED_PRE_RULE'].baseline.hit,1);
 assert.equal(x['U/O 3.5 CALIBRATED_FIXED_PRE_RULE'].candidate.hit,0);
 assert.equal(x['U/O 3.5 CALIBRATED_FIXED_PRE_RULE'].baseline.logLoss,x['U/O 3.5 CALIBRATED'].baseline.logLoss);
});
