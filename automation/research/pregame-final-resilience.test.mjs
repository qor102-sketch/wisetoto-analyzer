import test from "node:test";
import assert from "node:assert/strict";
import {collect,projection,SCHEMA,mergeProviderFinal} from "./collect-first.mjs";
import {parseEspnFinal,lookupEspnFinal} from "./espn-fast-final.mjs";
import {matchDirect} from "./fixture-integrity.mjs";
import {readFile} from "node:fs/promises";

const M=60000, H=60*M, T=Date.parse("2026-12-17T20:00:00Z"), league="uefa.europa.conf";
const feed=games=>({ok:true,games});
const offered=(odds=[1.65,3.4,4.7])=>({sport:"soccer",league:"UEFA 컨퍼런스리그",
 home:"CSKA소피아",away:"FC툰",gameDateMs:T,markets:[{type:"moneyline",betName:"승무패",
 selections:["win","draw","lose"].map((side,i)=>({side,odds:odds[i]}))}]});
const init=()=>({schema:SCHEMA,records:[]});

test("first real market quote survives overnight sale closure without masquerading as strict PRE",()=>{
 const q=collect(init(),feed([offered()]),T-7*H,T-7*H-10);
 const row=q.state.records[0];
 assert.equal(q.summary.earlyMarketLocked,1);
 assert.equal(row.earlyMarketQuote.side,"win");
 assert.equal(row.earlyMarketQuote.lockedAt,T-7*H);
 assert.equal(row.pregameCapturedAt,null);
 const next=collect(q.state,feed([offered([4.7,3.4,1.65])]),T-6*H);
 assert.deepEqual(next.state.records[0].earlyMarketQuote,row.earlyMarketQuote);
 const missing=collect(next.state,feed([]),T-20*M);
 const ended=collect(missing.state,feed([]),T+3*H);
 assert.equal(ended.state.records[0].pregameCapturedAt,null);
 assert.deepEqual(ended.state.records[0].earlyMarketQuote,row.earlyMarketQuote);
 const final=mergeProviderFinal(ended.state,row.key,{ok:true,finalConfirmed:true,source:"ESPN",gameId:"401915615",result:{homeScore:4,awayScore:1}},T+3*H);
 const pub=projection(final,T+3*H);
 assert.equal(pub.counts.verifiedWithPregame,0);
 assert.equal(pub.earlyMarketQuoteAudit.activeVerified,1);
 assert.equal(pub.earlyMarketQuoteAudit.activeStrictMissingWithQuote,1);
});
test("no first quote after kickoff, from outdated feed, or from incomplete and special markets",()=>{
 assert.equal(collect(init(),feed([offered()]),T,T-M).state.records[0].earlyMarketQuote,undefined);
 assert.throws(()=>collect(init(),feed([offered()]),T-6*H,T-7*H),/fresh Betman/);
 const malformed=offered();malformed.markets[0].selections.pop();
 assert.equal(collect(init(),feed([malformed]),T-H).state.records[0].earlyMarketQuote,undefined);
 const special=offered();special.markets[0].betName="전반 승무패";
 assert.equal(collect(init(),feed([special]),T-H).state.records[0].earlyMarketQuote,undefined);
});
test("strict 30-minute lock still takes priority, and quote is never overwritten",()=>{
 const c=collect(init(),feed([offered()]),T-H);
 const original=c.state.records[0].earlyMarketQuote;
 const later=collect(c.state,feed([offered([4.7,3.4,1.65])]),T-15*M);
 assert.equal(later.state.records[0].pregameCapturedAt,T-15*M);
 assert.deepEqual(later.state.records[0].earlyMarketQuote,original);
});
const fixtures=[
 ["CSKA소피아","FC툰","CSKA Sofia","FC Thun","10834","3024","401915615",4,1],
 ["FK보라츠 바냐루카","리가FC","Borac Banja Luka","Riga FC","20710","19246","401915623",0,6],
 ["KAA헨트","SK브란","KAA Gent","SK Brann","3611","620","401915618",2,0],
 ["SC브라가","KF에그나티아","Braga","Egnatia","2994","21943","401915614",4,2]
].map(([home,away,hn,an,hi,ai,id,h,a])=>({
 row:{key:id,sport:"축구",league:"UEFA 컨퍼런스리그",home,away,startMs:T,
  independentIdentity:[{provider:"ESPN",scope:"축구:"+league,evidence:"DIRECT_ESPN_EXACT_IDENTITY",id,observedAt:T-H,sourceKickoffAt:T}]},
 event:{id,date:new Date(T).toISOString(),completed:true,statusName:"STATUS_FULL_TIME",
  competitors:[{homeAway:"home",name:hn,teamId:hi,score:String(h)},{homeAway:"away",name:an,teamId:ai,score:String(a)}]},
 result:{homeScore:h,awayScore:a}
}));
const payload=events=>({ok:true,league,events});
test("four real Dec 18 pairs resolve reviewed ESPN aliases and exact event IDs from the same cached scoreboard",async()=>{
 const events=fixtures.map(x=>x.event);let calls=0;const cache=new Map();
 for(const f of fixtures){
  const r=await lookupEspnFinal(f.row,{base:"https://example.test",cache,now:T+4*H,
   fetchFn:async()=>{calls++;return {ok:true,json:async()=>payload(events)}}});
  assert.equal(r.ok,true,r.waitReason);
  assert.deepEqual(r.result,f.result);
 }
 assert.equal(calls,1);
});
test("retained ID, reviewed alias team ID, orientation, and final status do not permit weak matching",()=>{
 const {row,event}=fixtures[0],opts={now:T+4*H};
 const variants=[
  {...event,id:"999999"},
  {...event,competitors:[{...event.competitors[0],teamId:"999"},event.competitors[1]]},
  {...event,competitors:event.competitors.map(x=>({...x,homeAway:x.homeAway==="home"?"away":"home"}))},
  {...event,completed:false},
  {...event,statusName:"STATUS_FINAL",statusDescription:"Cancelled"},
  {...event,statusName:"STATUS_FINAL",statusDetail:"After extra time"},
  {...event,competitors:[{...event.competitors[0],linescores:[{period:3}]},event.competitors[1]]}
 ];
 for(const e of variants)assert.equal(parseEspnFinal(payload([e]),row,opts).ok,false,JSON.stringify(e));
 assert.equal(parseEspnFinal(payload([event,{...event,id:"999999"}]),row,opts).ok,false);
 const direct=matchDirect(row,[{...event,statusDescription:"After extra time"}],T+4*H);
 assert.equal(direct.final.ok,false);
});
test("workflow captures evidence before final network work and preserves the official restart approval gate",async()=>{
 const s=await readFile(new URL("../../.github/workflows/wisetoto-auto-analysis.yml",import.meta.url),"utf8");
 assert.ok(s.indexOf("Due match and verification preflight")<s.indexOf("Checkpoint genuine research locks"));
 assert.ok(s.indexOf("Checkpoint genuine research locks")<s.indexOf("Capture 30-minute fixtures"));
 assert.match(s,/WISETOTO_PREDICTION_RESTART_APPROVED == 'true'/);
 assert.match(s,/hashFiles\('automation-state\/collection-checkpoint-ready'\)/);
 const runner=await readFile(new URL("./run-collect-first.mjs",import.meta.url),"utf8");
 assert.ok(runner.indexOf("await saveCollection();")<runner.indexOf("await collectLineupSnapshots"));
});
