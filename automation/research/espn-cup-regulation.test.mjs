import test from "node:test";
import assert from "node:assert/strict";
import {espnLeague} from "./espn-fast-final.mjs";
import {parseCupSummary,lookupCupFinal} from "./espn-cup-regulation.mjs";
import {selectFinalAuditRows} from "./final-scan-plan.mjs";
import {finalVerificationStatus,mergeProviderFinal} from "./collect-first.mjs";
const start=1797451200000,now=start+6*3600000;
const r={key:"cup1",sport:"축구",league:"이탈리아 FA컵",home:"SSC나폴리",away:"ACF피오렌티나",startMs:start,verdict:"PENDING",lastResultCheckAt:null};
const i={provider:"ESPN",id:"401912251",scope:"축구:ita.coppa_italia",observedAt:start-3600000,evidence:"DIRECT_ESPN_EXACT_IDENTITY",sourceKickoffAt:start};
r.independentIdentity=[i];
const payload=(name="STATUS_FULL_TIME",scores=[2,1],periods=[[1,1],[0,1]])=>({header:{id:i.id,league:{slug:"ita.coppa_italia"},competitions:[{id:i.id,date:new Date(start).toISOString(),status:{type:{name,completed:true}},competitors:["home","away"].map((s,j)=>({homeAway:s,team:{id:String(j+1),displayName:j?"Fiorentina":"Napoli"},score:String(scores[j]),linescores:periods[j].map((value,k)=>({period:k+1,value}))}))}]}});
test("both cups enter provider queue while Naver is disabled",()=>{
 assert.equal(espnLeague(r),"ita.coppa_italia");
 const q={...r,key:"cup2",league:"FIFA 인터컨티넨탈컵"};
 assert.equal(espnLeague(q),"fifa.intercontinental_cup");
 assert.equal(selectFinalAuditRows({records:[r,q]},now,24,{naverEnabled:false}).length,2);
});
test("regular final and extra-time/penalty final use regulation proof only",()=>{
 assert.deepEqual(parseCupSummary(payload(),r,i,now).result,{homeScore:2,awayScore:1});
 for(const name of ["STATUS_FINAL_AET","STATUS_FINAL_PEN"]){
  assert.deepEqual(parseCupSummary(payload(name,[2,1],[[0,1,1],[1,0,0]]),r,i,now).result,{homeScore:1,awayScore:1});
  assert.equal(parseCupSummary(payload(name,[2,1],[[],[]]),r,i,now).waitReason,"ESPN_CUP_REGULATION_SCORE_UNCONFIRMED");
 }
 assert.equal(parseCupSummary(payload("STATUS_FINAL",[2,1],[[],[]]),r,i,now).ok,false);
 assert.equal(parseCupSummary(payload("STATUS_FULL_TIME",[2,1],[[0,0],[0,1]]),r,i,now).ok,false);
 const live=payload();live.header.competitions[0].status.type.completed=false;assert.equal(parseCupSummary(live,r,i,now).ok,false);
 const wrong=payload();wrong.header.id="9";assert.equal(parseCupSummary(wrong,r,i,now).ok,false);
 const reverse=payload();reverse.header.competitions[0].competitors[0].team.displayName="Other";assert.equal(parseCupSummary(reverse,r,i,now).ok,false);
});
test("retained identity, collision quarantine and no invented check",async()=>{
 let calls=0;const fetchFn=async url=>{calls++;assert.match(url,/event=401912251$/);return {ok:true,json:async()=>payload()}};
 const no={...r,independentIdentity:[]};
 assert.equal((await lookupCupFinal(no,[no],now,{fetchFn})).attempted,false);
 assert.equal((await lookupCupFinal(r,[r,{...r,key:"duplicate"}],now,{fetchFn})).attempted,false);
 assert.equal(calls,0);const q=await lookupCupFinal(r,[r],now,{fetchFn});assert.equal(q.ok,true);assert.equal(calls,1);
 const state=mergeProviderFinal({records:[r]},r.key,q,now);
 assert.equal(state.records[0].verdict,"VERIFIED");assert.deepEqual(state.records[0].final,{homeScore:2,awayScore:1});
});
test("overdue unaudited and explicit regulation pending are distinct from waiting for end",()=>{
 assert.equal(finalVerificationStatus(r,start+60000),"WAITING_FOR_END");
 assert.equal(finalVerificationStatus(r,now),"FINAL_AUDIT_NOT_ATTEMPTED");
 assert.equal(finalVerificationStatus({...r,checkReason:"ESPN_CUP_REGULATION_SCORE_UNCONFIRMED",lastResultCheckAt:now},now),"REGULATION_PROOF_PENDING");
});

test("French cup maps independently and rejects penalty winner without explicit regulation",async()=>{
 const france={...r,league:"프랑스 FA컵",home:"OGC니스",away:"툴루즈"};
 const identity={...i,scope:"축구:fra.coupe_de_france"};
 france.independentIdentity=[identity];
 assert.equal(espnLeague(france),"fra.coupe_de_france");
 assert.equal(espnLeague({...france,league:"France FA Cup"}),"fra.coupe_de_france");
 assert.equal(selectFinalAuditRows({records:[france]},now,24,{naverEnabled:false}).length,1);
 const p=payload("STATUS_FINAL_PEN",[5,4],[[0,1],[1,0]]);
 p.header.league.slug="fra.coupe_de_france";
 p.header.competitions[0].competitors[0].team.displayName="Nice";
 p.header.competitions[0].competitors[1].team.displayName="Toulouse";
 assert.deepEqual(parseCupSummary(p,france,identity,now).result,{homeScore:1,awayScore:1});
 const q=await lookupCupFinal(france,[france],now,{fetchFn:async url=>{assert.match(url,/fra\.coupe_de_france\/summary/);return {ok:true,json:async()=>p};}});
 assert.equal(q.ok,true);
 p.header.competitions[0].competitors[0].linescores=[];
 assert.equal(parseCupSummary(p,france,identity,now).waitReason,"ESPN_CUP_REGULATION_SCORE_UNCONFIRMED");
 p.header.league.slug="eng.fa";assert.equal(parseCupSummary(p,france,identity,now).waitReason,"ESPN_CUP_LEAGUE_MISMATCH");
});
