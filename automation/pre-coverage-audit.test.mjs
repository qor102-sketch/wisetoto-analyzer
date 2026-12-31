import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditCoverage,usableMarket} from './pre-coverage-audit.mjs';
const m=60000,now=10_000*m,published=now-120*m;
const base={sport:'축구',league:'L',home:'A',away:'B'};
const quote={type:'moneyline',selections:['승','무','패'].map(label=>({label,odds:2.5}))};
const offer=(home,lead,markets=[quote])=>({...base,home,gameDateMs:now+lead*m,markets});
test('valid markets only, absent line and suspended/duplicate odds fail closed',()=>{
 assert(usableMarket(quote,'축구'));assert(!usableMarket({...quote,selections:quote.selections.slice(0,2)},'축구'));
 assert(!usableMarket({...quote,suspended:true},'축구'));assert(!usableMarket({...quote,type:'handicap',line:null},'축구'));
 assert(!usableMarket({...quote,selections:[...quote.selections.slice(0,2),{label:'무',odds:2}]},'축구'));
});
test('known archive opportunity is counted once; future and stale offers do not create shadow',()=>{
 const g={...base,startMs:published+75*m,lastSeenAt:published-2*m};
 const old={...base,home:'Already',startMs:now+90*m,capturedAt:now-60*m};
 const d=auditCoverage({publishedAt:new Date(published).toISOString(),records:[old]},
 {fixtures:[{...g,snapshots:[{at:published-3*m,market:{choices:[{},{}]}}]}]},
 {records:[{...g,odds:[]}]},{games:[offer('Already',90),offer('Late',64),offer('Early',181),offer('Due',65),offer('Missing',95,[]),offer('Conflict',100),offer('Conflict',100)]},now+1);
 assert.equal(d.historical.count,1);assert.equal(d.historical.deadlinePassedWithoutPre,1);assert.equal(d.historical.strictWindowObservedWithoutPre,1);
 assert.equal(d.live.pre,1);assert.equal(d.live.shadowPotential,0);assert.equal(d.live.reasons.IDENTITY_CONFLICT,2);
 assert.equal(d.live.reasons.NO_COMPLETE_MARKET,1);assert.equal(d.live.reasons.LEAD_LT65,2);
 assert.equal(d.priorTiming.all.atLeast65,1);
});
