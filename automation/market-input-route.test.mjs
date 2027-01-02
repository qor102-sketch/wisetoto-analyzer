import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteReady} from '../WisetotoAnalyzer-LiveFree/src/lib/market-input-guard.mjs';
process.env.BETMAN_PROXY_URL='https://example.invalid/relay';
const {GET}=await import('../WisetotoAnalyzer-LiveFree/src/app/api/betman/route.ts');
const now=Date.now()+90*60_000;
const row=(seq,extra={})=>({matchSeq:seq,gameDate:now,sport:'soccer',leagueCode:'113',leagueName:'호주 A리그',homeId:'11',awayId:'22',homeName:'Home',awayName:'Away',betId:1,betNm:'축구 승무패',betTypNm:'승무패',winTxt:'승',drawTxt:'무',loseTxt:'패',winAllot:2,drawAllot:3,loseAllot:3.1,...extra});
const identity=x=>({승:'home',무:'draw',패:'away',언더:'under',오버:'over'})[x.label];
const ready=(m,sport='soccer')=>quoteReady(m,sport,identity,m.line);
async function run(rows, full=false){
 const old=globalThis.fetch;
 try{
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  globalThis.fetch=async()=>new Response(JSON.stringify({ok:true,data:{currentLottery:{gmTs:260155,gmId:'G101'},compSchedules:{keys,datas:rows.map(r=>keys.map(k=>r[k]??null))}}}),{status:200});
  const res=await GET(new Request('https://example.invalid/api/betman?scope=all&automated=1'));
  assert.equal(res.status,200);const json=await res.json();assert.equal(json.relayTrace.stage,'COMPLETE');return full?json:json.games;
 }finally{globalThis.fetch=old;}
}
test('compressed raw row: normal market, real zero line, complete market identity and stable repeat',async()=>{
 const rows=[row(1),row(2,{betNm:'축구 핸디캡',betTypNm:'일반 정수핸디캡',winHandi:0,drawHandi:0,loseHandi:0})];
 const games=await run(rows);assert.equal(games.length,1);assert.equal(games[0].markets.length,2);
 assert.ok(games[0].markets.every(m=>ready(m)));assert.equal(games[0].markets[1].line,0);
 assert.equal(games[0].markets[1].sourceIdentity.matchSeq,2);
 assert.deepEqual(await run(rows),games);
});
test('partial, suspended, conflicting odds and missing line are not eligible quotes',async()=>{
 const games=await run([row(1,{drawAllot:null}),row(2,{winAllot:2,homeOdds:2.2}),row(3,{buyReject:'Y'}),row(4,{betNm:'축구 핸디캡',betTypNm:'일반 정수핸디캡',winHandi:null,loseHandi:1})]);
 assert.equal(games.length,1);assert.equal(games[0].markets.length,4);assert.ok(games[0].markets.every(m=>!ready(m)&&m.selections.length===0&&Array.isArray(m.heldSelections)&&m.inputHoldReason));
});
test('same raw market ID across distinct fixtures/bad aliases is quarantined; exact repeats dedupe',async()=>{
 const games=await run([row(1),row(1,{homeName:'Other',homeId:'33'}),row(2),row(2),row(3),row(4,{gameSeq:3})]);
 const markets=games.flatMap(g=>g.markets);
 assert.equal(markets.filter(m=>m.matchSeq===1).length,2);
 assert.ok(markets.filter(m=>m.matchSeq===1||m.matchSeq===3).every(m=>!ready(m)));
 assert.equal(markets.filter(m=>m.matchSeq===2).length,1);assert.ok(ready(markets.find(m=>m.matchSeq===2)));
});
test('mismatched source times, same team, and conflicting team IDs do not enter fixture list',async()=>{
 const games=await run([row(1,{gameDateMs:now+60_000}),row(2,{homeId:'22'}),row(3,{homeTeam:{id:'99'}}),row(4,{homeName:'Away'}),row(5)]);
 assert.equal(games.length,1);assert.deepEqual(games[0].markets.map(m=>m.matchSeq),[5]);
});
test('baseball complete two-way and total zero are allowed; no excluded sport collection',async()=>{
 const base={sport:'baseball',leagueName:'KBO',betNm:'야구 승패',betTypNm:'승패',drawAllot:null,drawTxt:null};
 const games=await run([row(1,base),row(2,{...base,sport:'basketball',leagueName:'NBA'}),row(3,{...base,betNm:'야구 언더오버',betTypNm:'일반 언더오버',winTxt:'언더',loseTxt:'오버',winHandi:0,loseHandi:0})]);
 assert.equal(games.length,1);assert.ok(games[0].markets.every(m=>ready(m,'baseball')));
});

test('separate fixture and market holds: valid row survives mixed fixture, invalid IDs and conflicting lines are counted',async()=>{
 const j=await run([row(1),row(2,{drawAllot:null}),row(3,{buyReject:'Y'}),row(4,{betNm:'축구 핸디캡',betTypNm:'핸디캡',winHandi:-1,drawHandi:null,loseHandi:'bad'}),row(null),row(6,{gameDateMs:now+60_000}),row(7,{homeId:'22'})],true);
 assert.equal(j.games.length,1);assert.deepEqual(j.games[0].markets.filter(m=>ready(m)).map(m=>m.matchSeq),[1]);
 const a=j.diagnostics.inputSafety;
 assert.equal(a.normalMarkets,1);assert.equal(a.heldMarkets,3);
 assert.deepEqual(a.marketHoldReasons,{INCOMPLETE_OR_INVALID_ODDS:1,MARKET_SUSPENDED:1,INVALID_SELECTION_LINE:1});
 assert.deepEqual(a.fixtureRowHoldReasons,{FIXTURE_TIME_INVALID_OR_CONFLICT:1,FIXTURE_TEAM_ID_INVALID_OR_CONFLICT:1});
 assert.equal(a.invalidMarketIdRows,1);
});
test('provider alias changes: equivalent decimal/string timestamp and number aliases preserve normal baseball moneyline, handicap, totals',async()=>{
 const base={sport:'baseball',leagueName:'KBO',betNm:'야구 승패',betTypNm:'승패',drawAllot:null,drawTxt:null,gameDate:null,gameDateMs:String(now),homeId:null,awayId:null,homeTeam:{id:11,name:'Home'},awayTeam:{id:'22',name:'Away'},winAllot:null,loseAllot:null,homeOdds:'2.0',awayOdds:'3.1'};
 const rows=[row(null,{...base,gameSeq:'101'}),row(102,{...base,betNm:'야구 핸디캡',betTypNm:'핸디캡',winHandi:'-1.5',loseHandi:1.5}),row(103,{...base,betNm:'야구 언더오버',betTypNm:'언더오버',winTxt:'언더',loseTxt:'오버',winHandi:'8.5',loseHandi:8.5})];
 const j=await run(rows,true);
 assert.equal(j.games.length,1);assert.equal(j.games[0].markets.length,3);
 assert.ok(j.games[0].markets.every(m=>ready(m,'baseball')));
 assert.deepEqual(j.games[0].markets.map(m=>m.line),[null,-1.5,8.5]);assert.equal(j.games[0].homeId,'11');
 assert.equal(j.diagnostics.inputSafety.normalMarkets,3);assert.deepEqual(j.diagnostics.inputSafety.marketHoldReasons,{});
});
test('same fixture source ID collision vs exact replay; changing a line or odds never hides conflicting raw input',async()=>{
 const j=await run([row(1),row(1),row(2),row(2,{winAllot:2.2}),row(3,{betNm:'핸디캡',betTypNm:'핸디캡',winHandi:-1,drawHandi:0,loseHandi:1}),row(3,{betNm:'핸디캡',betTypNm:'핸디캡',winHandi:-2,drawHandi:0,loseHandi:2})],true);
 assert.equal(j.games.length,1);assert.deepEqual(j.games[0].markets.filter(m=>ready(m)).map(m=>m.matchSeq),[1]);
 assert.equal(j.diagnostics.inputSafety.marketHoldReasons.DUPLICATE_MARKET_ID,4);
 assert.equal(j.diagnostics.inputSafety.exactDuplicateRowsRemoved,1);
});

test('conflicting fixture metadata is reported separately; unrelated valid fixture remains',async()=>{
 const j=await run([row(1),row(2,{leagueCode:'999'}),row(3,{homeName:'Independent',homeId:'33'})],true);
 assert.equal(j.games.length,1);assert.deepEqual(j.games[0].markets.map(m=>m.matchSeq),[3]);
 assert.deepEqual(j.diagnostics.inputSafety.fixtureGroupHoldReasons,{FIXTURE_SOURCE_IDENTITY_CONFLICT:1});
 assert.equal(j.diagnostics.inputSafety.heldMarkets,0);
});
test('conflicting recognized source sport aliases and malformed original game keys cannot pass',async()=>{
 const j=await run([row(1,{sportCode:'bs'}),row(2,{gameKey:{bad:true}}),row(3,{gameKey:'fixture-3'})],true);
 assert.equal(j.games.length,1);assert.deepEqual(j.games[0].markets.map(m=>m.matchSeq),[3]);
 assert.deepEqual(j.diagnostics.inputSafety.fixtureRowHoldReasons,{FIXTURE_SOURCE_IDENTITY_CONFLICT:2});
});
