import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decimal,timestamp,consistentNumber,marketSequence,quoteReady,uniqueQuote,rawMarketFingerprint} from '../WisetotoAnalyzer-LiveFree/src/lib/market-input-guard.mjs';
const select=(...xs)=>xs.map(side=>({side,odds:2.1}));
const row=(type,line,selections,other={})=>({type,line,selections,matchSeq:100,...other});
const q=(m,s='축구')=>quoteReady(m,s,x=>x.side,m.line);
test('strict decimal and real zero; no boolean, array, hex, fractional identity or ambiguous aliases',()=>{
 for(const x of [null,undefined,[],{},false,'',' ','0x00','NaN','Infinity','1e3'])assert.equal(decimal(x),null);
 assert.equal(decimal('0'),0);assert.equal(decimal('-1.5'),-1.5);assert.equal(consistentNumber([null,0,'0']),0);assert.equal(consistentNumber([0,1]),null);
 for(const x of [0,-1,1.2,null,'0x10'])assert.equal(marketSequence({matchSeq:x}),null);
 assert.equal(marketSequence({matchSeq:1,gameSeq:2}),null);
});
test('timestamp rejects invalid types and ambiguous local times',()=>{
 for(const x of [null,0,'0',false,'2026-12-27','2026-12-27T12:00:00',1e20])assert.equal(timestamp(x),null);
 assert.equal(timestamp('1798330000'),1798330000000);
 assert.equal(timestamp('2026-12-27T12:00:00+09:00'),Date.parse('2026-12-27T03:00:00Z'));
});
test('three-way and fractional handicap complete quotes or hold',()=>{
 assert.ok(q(row('moneyline',null,select('home','draw','away'))));
 assert.ok(!q(row('moneyline',null,select('home','away'))));
 assert.ok(q(row('handicap',0,select('home','draw','away'))));
 assert.ok(!q(row('handicap',-1,select('home','away'))));
 assert.ok(q(row('handicap',-1.5,select('home','away'))));
 assert.ok(!q(row('handicap',null,select('home','away'))));
 assert.ok(q(row('total',2.5,select('under','over'))));
 assert.ok(!q(row('total',null,select('under','over'))));
});
test('missing, nonnumeric, suspended, duplicated, unexpected quotes all hold',()=>{
 for(const odds of [null,0,1,'0x02',false,[],Infinity,''])assert.ok(!q(row('moneyline',null,[...select('home','draw'),{side:'away',odds}])));
 for(const status of [{buyReject:'Y'},{gameReject:true},{protoStatus:'SUSPENDED'}])assert.ok(!q(row('moneyline',null,select('home','draw','away'),{status})));
 assert.ok(!q(row('moneyline',null,select('home','home','away'))));
 const m=row('handicap',-1,select('home','draw','away'));
 assert.ok(uniqueQuote(m,[m]));assert.ok(!uniqueQuote(m,[m,{...m,line:-2}]));assert.ok(!uniqueQuote({...m,matchSeq:null},[{...m,matchSeq:null}]));
});

test('raw de-duplication preserves odds updates, suspension and changed line',()=>{
 const r={matchSeq:123,gameDate:1798330000000,homeId:11,awayId:22,winHandi:-1,winAllot:1.8,buyReject:'N'};
 assert.equal(rawMarketFingerprint(r),rawMarketFingerprint({...r}));
 for(const change of [{winHandi:-2},{winAllot:0},{buyReject:'Y'},{homeId:99},{gameDate:1798333600000}])assert.notEqual(rawMarketFingerprint(r),rawMarketFingerprint({...r,...change}));
});

test('invalid calendar timestamps and unsupported quarter lines never pass',()=>{
 for(const v of ['2026-02-30T12:00:00Z','2026-04-31T12:00:00+09:00','2026-12-27T24:00:00Z'])assert.equal(timestamp(v),null);
 assert.ok(q(row('handicap',0,select('home','draw','away'))));
 assert.ok(!q(row('handicap',-.25,select('home','away'))));
 assert.ok(!q(row('total',2.25,select('under','over'))));
});
