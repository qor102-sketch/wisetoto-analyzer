import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../WisetotoAnalyzer-LiveFree/src/lib/market-input-guard.mjs';
const quote=(type,line,rows,extra={})=>({matchSeq:100,type,line,selections:rows.map(([side,label,odds,line])=>({side,label,odds,line})),...extra});
const good=quote('moneyline',null,[['win','승',2],['draw','무',3],['lose','패',3.1]]);
const handicap=quote('handicap',-1,[['win','승',2,-1],['draw','무',3,1],['lose','패',2.1,1]],{homeBased:true});
const total=quote('total',2.5,[['win','언더',1.8,2.5],['lose','오버',1.9,2.5]]);
const identity=x=>({'승':'home','무':'draw','패':'away','언더':'under','오버':'over','홀':'odd','짝':'even'})[x.label]??x.side;
const ok=(m,s='soccer')=>g.quoteReady(m,s,identity,m.line);
test('market identity collision cannot be hidden behind an internally conflicting alias',()=>{
 assert.equal(g.uniqueQuote(good,[good,{...good,matchSeq:200,gameSeq:100}]),false);
});
test('label and source side must agree; mixed and unsupported markets are not normal moneyline quotes',()=>{
 assert.equal(ok(good),true);
 assert.equal(ok({...good,selections:good.selections.map((x,i)=>i===0?{...x,side:'lose'}:i===2?{...x,side:'win'}:x)}),false);
 assert.equal(ok({...good,betName:'축구 승1패'}),false);
 assert.equal(ok({...good,betName:'축구 언더오버'}),false);
});
test('home handicap and total selections cannot disagree with original line',()=>{
 assert.equal(ok(handicap),true);assert.equal(ok(total),true);
 assert.equal(ok({...handicap,selections:handicap.selections.map((x,i)=>i===0?{...x,line:1}:x)}),false);
 assert.equal(ok({...handicap,homeBased:false}),false);
 assert.equal(ok({...total,selections:total.selections.map((x,i)=>i===1?{...x,line:3.5}:x)}),false);
 assert.equal(ok({...total,inputHoldReason:'DUPLICATE_MARKET_ID'}),false);
});
test('source aliases accept equivalently typed values and refuse conflicts or ambiguous time',()=>{
 const t=1798776000000;
 assert.equal(g.consistentTimestamp([t,'2027-01-01T04:00:00Z']),t);
 assert.equal(g.consistentTimestamp([t,t+60_000]),null);
 assert.equal(g.consistentTimestamp([null,0]),null);
 assert.equal(g.consistentNumber([1.8,'1.80']),1.8);
 assert.equal(g.consistentNumber([1.8,'1.9']),null);
 assert.equal(g.consistentIdentity(['123',123]),'123');
 assert.equal(g.consistentIdentity(['123','124']),null);
 assert.equal(g.consistentIdentity([{},'123']),null);
});
test('whole fixture source identity must be coherent, distinct and not in conflict',()=>{
 const f={home:'Home',away:'Away',league:'A league',gameDateMs:1798776000000,gameDate:'2027-01-01T04:00:00Z',homeId:'11',awayId:'22'};
 assert.equal(g.fixtureIdentityReady(f),true);
 for(const x of [{home:'Away'},{homeId:'22'},{gameDate:'2027-01-01T05:00:00Z'},{league:''},{identityConflict:true},{home:'TBD'}])assert.equal(g.fixtureIdentityReady({...f,...x}),false);
});
