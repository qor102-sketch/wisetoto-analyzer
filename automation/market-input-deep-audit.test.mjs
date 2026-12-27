import test from 'node:test';
import assert from 'node:assert/strict';
import {auditQuotes} from './market-input-deep-audit.mjs';
import {scorePlausibility} from '../WisetotoAnalyzer-LiveFree/src/lib/postmatch-guards.mjs';
test('complete real-shaped markets are preserved and controlled mutations fail',()=>{
 const ms=[{type:'moneyline',matchSeq:1,betName:'승무패',selections:[{label:'승',side:'win',odds:2},{label:'무',side:'draw',odds:3.4},{label:'패',side:'lose',odds:3.1}]},{type:'total',matchSeq:2,line:2.5,selections:[{label:'언더',side:'win',odds:1.8},{label:'오버',side:'lose',odds:1.9}]}];
 const a=auditQuotes([{sport:'soccer',league:'test',markets:ms}]);assert.equal(a.summary.normalPassed,2);assert.ok(a.summary.mutations>30);assert.equal(a.summary.mutations,a.summary.mutationsBlocked);assert.equal(a.disagreements.length,0);
 const partial=structuredClone(ms[0]);partial.selections.pop();const b=auditQuotes([{sport:'soccer',markets:[partial]}]);assert.equal(b.summary.invalidBlocked,1);
});
test('score type is strict; genuine zero stays a result',()=>{
 for(const v of [false,true,[],[0],{},'0x0','1e1','1.2','',null,undefined,-1])assert.equal(scorePlausibility('축구',v,1).ok,false,String(v));
 assert.equal(scorePlausibility('축구',0,'0').ok,true);
 assert.equal(scorePlausibility('배구',2,2).ok,false);
});
