import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditLockLead} from './pre-lock-65-audit.mjs';
const m=60000,now=10000*m,base={sport:'축구',league:'L',home:'A',away:'B'};
const market={type:'moneyline',choices:['승','무','패'].map(label=>({label,odds:2.4}))};
const r=(home,lead)=>({...base,home,startMs:now+lead*m});
const quote=(x,lead)=>({at:x.startMs-lead*m,market});
const history=(records=[])=>({records,publishedAt:new Date(now-m).toISOString()});
test('live compares actual current 10-180 due and strict 65-180 on same quote; excluded and duplicates guarded',()=>{
 const games=[10,64,65,180,181,9].map(lead=>({...r('A'+lead,lead),gameDateMs:now+lead*m,markets:[{...market,selections:market.choices}]}));
 games.push({...games[2],sport:'농구'}, {...games[0],home:'Partial',markets:[{type:'moneyline',selections:[{label:'승',odds:2}]}]});
 const report=auditLockLead(history(),{fixtures:[]},{records:[]},{games},now);
 assert.equal(report.live.legacy10,5);assert.equal(report.live.legacy65,2);
 assert.equal(report.live.strict10,4);assert.equal(report.live.strict65,2);
 assert.equal(report.live.lostStrictBy65.length,2);assert.equal(report.policyApplied,false);
});
test('observed quotes dedup fixture, late capture cause unknown when no earlier quote; future quotes rejected',()=>{
 const a=r('Earlier',-100),b=r('Late',-100),c=r('Unknown',-100),d=r('NoPre',-100),e=r('LateOnly',-100);
 const f=[{...a,snapshots:[quote(a,100),quote(a,20)]},{...b,snapshots:[quote(b,25)]},{...d,snapshots:[quote(d,65)]},{...d,snapshots:[quote(d,65)]},{...e,snapshots:[quote(e,15)]}];
 const official=[a,b,c].map((x,i)=>({...x,id:String(i),capturedAt:x.startMs-20*m}));
 const q=auditLockLead(history(official),{fixtures:f},{records:[]},null,now);
 assert.equal(q.historical.observed10,4);assert.equal(q.historical.observed65,2);assert.equal(q.historical.observed10Only,2);
 assert.equal(q.historical.observed65NoPre,1);
 assert.deepEqual(q.late.map(x=>x.causeClass),['EARLIER_COMPLETE_QUOTE_OBSERVED_CAUSE_UNPROVEN','ONLY_LATE_COMPLETE_QUOTE_OBSERVED_CAUSE_UNPROVEN','NO_RETAINED_QUALIFYING_QUOTE_CAUSE_UNKNOWN']);
 assert.equal(q.timing.focus.atLeast10,3);assert.equal(q.timing.focus.atLeast65,0);assert.equal(q.live,null);
});
test('unreliable quote and quarantined identity not counted; no post-kickoff evidence used',()=>{
 const a=r('A1',-1),b=r('B1',-2);
 const q=auditLockLead(history(),{fixtures:[{...a,snapshots:[{...quote(a,100),market:{type:'moneyline',choices:market.choices.slice(0,2)}},{at:a.startMs+1,market}]},{...b,identityQuarantine:true,snapshots:[quote(b,100)]}]},{records:[]},null,now);
 assert.equal(q.historical.observed10,0);
});
