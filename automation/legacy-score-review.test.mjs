import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewLegacyScores,evidence} from './legacy-score-review.mjs';
const e=evidence[0];
const fixture={...e,status:'VERIFIED',capturedAt:e.startMs-1,result:{homeScore:0,awayScore:1},markets:[{key:'seq:52',market:'승무패',pick:'승',resultStatus:'MISS'},{key:'seq:53',market:'H -1',pick:'패',resultStatus:'MISS'},{key:'seq:54',market:'U/O 2.5',pick:'언더',resultStatus:'MISS'},{key:'seq:55',market:'SUM',pick:'홀',resultStatus:'HIT'}]};
test('reports improvements and deterioration without mutating frozen records',()=>{
 const pub={records:[fixture]},before=JSON.stringify(pub),r=reviewLegacyScores(pub);
 assert.equal(JSON.stringify(pub),before);assert.equal(r.summary.improved,2);assert.equal(r.summary.worsened,1);assert.equal(r.summary.rawConfirmed,0);assert.equal(r.approval,'PENDING');assert.equal(r.officialChanged,false);
});
test('rejects modified identity and duplicated market keys',()=>{
 const p=structuredClone(fixture);p.markets[0].key=p.markets[1].key;assert.equal(reviewLegacyScores({records:[p]}).matches.length,0);
 p.markets[0].key='seq:52';p.startMs++;assert.equal(reviewLegacyScores({records:[p]}).matches.length,0);
});
test('raw market snapshot must preserve original line and choice',()=>{
 const raw={...fixture,marketResults:fixture.markets.map(m=>({...m,marketSnapshot:{type:m.market==='승무패'?'moneyline':m.market==='SUM'?'sum':m.market.startsWith('H')?'handicap':'total',line:m.market==='H -1'?-1:m.market==='U/O 2.5'?2.5:null}}))};
 assert.equal(reviewLegacyScores({records:[fixture]},[raw]).summary.rawConfirmed,4);
 raw.marketResults[1].marketSnapshot.line=null;assert.equal(reviewLegacyScores({records:[fixture]},[raw]).summary.rawConfirmed,3);
 raw.marketResults[2].pick='오버';assert.equal(reviewLegacyScores({records:[fixture]},[raw]).summary.rawConfirmed,2);
});
