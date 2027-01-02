import test from "node:test";
import assert from "node:assert/strict";
import {parseCup,entry,isAuditedEmperorQuarter,parseEmperorQuarterJfa,lookupEmperorQuarterFinal,recoverEmperorQuarter} from "./official-cup-recovery.mjs";
const startMs=Date.parse("2026-12-09T19:00:00+09:00"),now=startMs+4*3600000,r={sport:"축구",league:"일본 FA컵",home:"가시마 앤틀러스",away:"세레소 오사카",startMs};
const head="<title>鹿島 vs Ｃ大阪の試合結果・データ（天皇杯：2026年12月9日）</title><div>天皇杯 2026/12/9 (水) 19:00 KO ラウンド16 鹿島アントラーズ鹿島 試合終了 ";
const html=(score,tail)=>head+score+" セレッソ大阪Ｃ大阪 "+tail+" ".repeat(300)+"</div>";
test("official exact kickoff and explicit final score; extra time requires explicit regulation",()=>{
 assert.ok(entry(r));const a=parseCup(html("2 - 0","試合終了。２－０で鹿島が勝利"),r,now);
 assert.deepEqual(a.result,{homeScore:2,awayScore:0});
 assert.equal(parseCup(html("2 - 1","延長前半開始 試合終了。２－１で鹿島が勝利"),r,now).reason,"REGULATION_UNCONFIRMED");
 assert.deepEqual(parseCup(html("2 - 1","延長前半開始 後半終了。１－１ 試合終了。２－１で鹿島が勝利"),r,now).result,{homeScore:1,awayScore:1});
 assert.equal(parseCup(html("2 - 0","試合終了。２－０で鹿島が勝利"),{...r,startMs:startMs+3600000},now).reason,"INPUT");
});

import {fixtureKey,SCHEMA} from "./collect-first.mjs";
import {selectFinalAuditRows} from "./final-scan-plan.mjs";
import {settleOfficial} from "../settle-official.mjs";
import {TRACKER_KEY} from "../logic.mjs";
const qs=[
 ["122301",81,"19:00","19:00","시미즈 에스펄스","가시마 앤틀러스","清水エスパルス","鹿島アントラーズ",[0,0,0,2]],
 ["122302",82,"19:00","19:05","요코하마FC","요코하마 F마리노스","横浜FC","横浜F・マリノス",[0,0,2,1]],
 ["122303",83,"18:30","18:30","FC마치다 젤비아","가시와 레이솔","FC町田ゼルビア","柏レイソル",[1,3,0,1]],
 ["122304",84,"18:30","18:33","산프레체 히로시마","감바 오사카","サンフレッチェ広島","ガンバ大阪",[0,1,0,0]]
].map(([id,n,clock,actual,home,away,jh,ja,halves])=>{
 const startMs=Date.parse("2026-12-23T"+clock+":00+09:00"),r={sport:"축구",league:"일본 FA컵",home,away,startMs,firstSeenAt:startMs-10000,fixtureId:null,verdict:"PENDING",quotes:[{at:startMs-10000}]};
 const [h1,a1,h2,a2]=halves,hs=h1+h2,as=a1+a2;
 return {id,n,clock,actual,r:{...r,key:fixtureKey({...r,gameDateMs:startMs})},score:{homeScore:hs,awayScore:as},
  jl:"<title>試合結果・データ（天皇杯：2026年12月23日）</title><div>天皇杯 2026/12/23 (水) "+actual+" KO 準々決勝 "+jh+" 試合終了 "+hs+" - "+as+" "+ja+" 試合終了。"+hs+"－"+as+"で終了 "+" ".repeat(400)+"</div>",
  jfa:"<title>"+jh+" vs "+ja+" 試合情報｜天皇杯 JFA 第106回全日本サッカー選手権大会</title><div>［"+n+"］準々決勝 2026年12月23日 "+clock+" KickOff 会場 公式記録 "+jh+" "+hs+" "+h1+" 前半 "+a1+" "+h2+" 後半 "+a2+" "+as+" "+ja+" 得点者 "+" ".repeat(400)+"</div>"
 };
});
const clockNow=Date.parse("2026-12-27T01:10:00Z"),ledger=()=>({schema:SCHEMA,records:qs.map(x=>x.r)});
const fetchQuarter=({badJfa=null,badLeague=null,fail=false}={})=>async url=>{
 const x=qs.find(q=>url.includes("/"+q.id+"/")||url.endsWith("/m"+q.n+".html"));
 if(!x)throw Error("unexpected url");
 if(fail)return {ok:false,status:503};
 return {ok:true,text:async()=>url.includes("jfa.jp")?(badJfa??x.jfa):(badLeague??x.jl)};
};
test("four exact Japanese FA Cup quarters are eligible in the Naver-free queue and crosschecked using real source IDs",async()=>{
 assert.equal(selectFinalAuditRows(ledger(),clockNow,24,{naverEnabled:false}).length,4);
 for(const q of qs){
  assert.equal(isAuditedEmperorQuarter(q.r),true);
  assert.equal(isAuditedEmperorQuarter({...q.r,startMs:q.r.startMs+60000}),false);
  assert.equal(isAuditedEmperorQuarter({...q.r,home:q.r.away,away:q.r.home}),false);
  assert.deepEqual(parseEmperorQuarterJfa(q.jfa,q.r,clockNow).score,q.score);
  const p=await lookupEmperorQuarterFinal(q.r,clockNow,{fetchFn:fetchQuarter()});
  assert.equal(p.ok,true);assert.equal(p.gameId,"emperor/2026/"+q.id);assert.deepEqual(p.result,q.score);assert.equal(p.proof.jfa.matchNumber,q.n);
 }
});
test("hold conflicting, incomplete, wrong date/teams or extra-time evidence and failed requests",async()=>{
 const q=qs[0];
 for(const f of [fetchQuarter({fail:true}),fetchQuarter({badJfa:q.jfa.replace("0 後半 2","0 後半 1")}),fetchQuarter({badJfa:q.jfa.replace("0 後半 2 2","0 後半 1 1")}),fetchQuarter({badJfa:q.jfa.replace("12月23日","12月22日")}),fetchQuarter({badJfa:q.jfa.replace("0 後半 2","0 後半 2 0 延前 0")}),fetchQuarter({badLeague:q.jl.replace("試合終了。0－2","試合終了。0－1")}),fetchQuarter({badLeague:q.jl.replace("試合終了。0－2","延長前半開始 後半終了。0－2 試合終了。0－2")}),fetchQuarter({badJfa:qs[1].jfa})]){
  const p=await lookupEmperorQuarterFinal(q.r,clockNow,{fetchFn:f});assert.equal(p.ok,false);
 }
 assert.equal((await lookupEmperorQuarterFinal(q.r,q.r.startMs+1000,{fetchFn:fetchQuarter()})).ok,false);
});
test("settlement uses only existing frozen records and keeps identity, probabilities, quotes and confirmed finals immutable",async()=>{
 let l=ledger(),before=JSON.stringify(l);
 const rows=qs.map((q,i)=>({id:"official-"+i,...q.r,capturedAt:q.r.startMs-1000,verificationStatus:"PENDING",decision:"PASS",picks:[],marketResults:[{key:"m",market:"승무패",pick:"승",probability:51,odds:1.8,grade:"PASS",marketSnapshot:{type:"moneyline",line:null},modelSnapshot:{market:"승무패",pick:"승"},resultStatus:"PENDING"}]}));
 const tracker={schema:"wisetoto-auto-v1",localStorage:{[TRACKER_KEY]:JSON.stringify(rows),other:"preserved"}};
 const originalTracker=JSON.stringify(tracker);
 for(const q of qs){
  const out=await recoverEmperorQuarter(l,q.r,clockNow,{fetchFn:fetchQuarter(),clock:()=>clockNow});
  assert.equal(out.ok,true);l=out.state;
  const row=l.records.find(x=>x.key===q.r.key);assert.deepEqual(row.quotes,q.r.quotes);assert.equal(row.fixtureId,null);assert.equal(row.startMs,q.r.startMs);assert.equal(row.verifiedAt,clockNow);assert.equal(row.officialCupFinalProof.observedAt,clockNow);
  const again=await recoverEmperorQuarter(l,q.r,clockNow+1,{fetchFn:async()=>{throw Error("must not refetch confirmed row")}});
  assert.strictEqual(again.state,l);
 }
 assert.equal(JSON.stringify(ledger()),before);
 const settled=settleOfficial(tracker,l,{now:clockNow});
 assert.equal(settled.report.settled,4);assert.equal(JSON.stringify(tracker),originalTracker);
 assert.deepEqual(JSON.parse(settled.state.localStorage[TRACKER_KEY]).map(x=>[x.marketResults[0].probability,x.marketResults[0].odds,x.fixtureId,x.capturedAt]),rows.map(x=>[51,1.8,null,x.capturedAt]));
 const duplicate={...qs[0].r,key:"duplicate"};const withDup={...ledger(),records:[...ledger().records,duplicate]};
 const block=await recoverEmperorQuarter(withDup,qs[0].r,clockNow,{fetchFn:fetchQuarter()});assert.strictEqual(block.state,withDup);
});

test("result verification time is taken after the independent sources return, not the match or request start",async()=>{
 const q=qs[0],out=await recoverEmperorQuarter(ledger(),q.r,clockNow,{fetchFn:fetchQuarter(),clock:()=>clockNow+5000});
 assert.equal(out.ok,true);assert.equal(out.state.records[0].verifiedAt,clockNow+5000);assert.equal(out.state.records[0].officialCupFinalProof.observedAt,clockNow+5000);
});
