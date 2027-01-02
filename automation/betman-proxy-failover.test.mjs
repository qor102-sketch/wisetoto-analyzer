import test from "node:test";import assert from "node:assert/strict";
import {betmanProxyEndpoints,requestBetmanFromProxies} from "../WisetotoAnalyzer-LiveFree/src/lib/betman-proxy-failover.mjs";
const payload={ok:true,data:{compSchedules:{keys:["matchSeq"],datas:[[1]]}}};
test("exact configured primary and fallback, rejects HTTP and embedded credentials",()=>{
 assert.deepEqual(betmanProxyEndpoints({
 BETMAN_PROXY_URL:"https://relay1.example/betman",
 BETMAN_PROXY_FALLBACK_URL:"https://relay2.example/betman"
 }),["https://relay1.example/betman","https://relay2.example/betman"]);
 assert.equal(betmanProxyEndpoints({BETMAN_PROXY_URL:"http://relay.example/betman",BETMAN_PROXY_FALLBACK_URL:"https://u:p@relay.example/x"}).length,0);
});
test("HTTP 502 empty body immediately falls back to a distinct honest Betman relay",async()=>{
 const seen=[];
 const out=await requestBetmanFromProxies(["https://down.example/betman","https://up.example/betman"],{
 fetchFn:async url=>{
  seen.push(url);
  return url.includes("down")?{ok:false,status:502}:{
   ok:true,status:200,json:async()=>payload};
 },gmTs:127,gmId:"G101"});
 assert.equal(out.data,payload.data);
 assert.equal(out.relayIndex,1);
 assert.equal(seen.length,2);
 assert.ok(seen[1].includes("gmTs=127"));
});
test("single 502 is a truthful failed relay and never a reusable Betman snapshot",async()=>{
 await assert.rejects(requestBetmanFromProxies(["https://unavailable.example/betman"],{
  fetchFn:async()=>({ok:false,status:502})
 }),err=>err.code==="HTTP_502" && /relay1:HTTP_502/.test(err.message));
});
test("malformed JSON, empty offers and 200 fake data cannot succeed",async()=>{
 await assert.rejects(requestBetmanFromProxies(["https://up.example/betman"],{
  fetchFn:async()=>({ok:true,status:200,json:async()=>({ok:true})})
 }),err=>err.code==="INVALID_BETMAN_PAYLOAD");
 await assert.rejects(requestBetmanFromProxies(["https://up.example/betman"],{
  fetchFn:async()=>({ok:true,status:200,json:async()=>{throw new SyntaxError("bad JSON")}})
 }),err=>err.code==="NON_JSON");
});
test("no backup cannot magically recover dead upstream; no secrets/URL exposure in errors",async()=>{
 await assert.rejects(requestBetmanFromProxies(["https://relay.example/betman?token=secret"],{
  fetchFn:async()=>{throw Error("SENSITIVE_TOKEN");}
 }),err=>err.code==="NETWORK_ERROR"&&!err.message.includes("secret")&&!err.message.includes("SENSITIVE_TOKEN"));
});

test("HTTP 200 with an empty object or an array must try the independent fallback",async()=>{
 for(const data of [{},[],[1]]){
  const seen=[];
  const result=await requestBetmanFromProxies(["https://primary.example/betman","https://fallback.example/betman"],{
   fetchFn:async url=>{seen.push(url);return {ok:true,status:200,json:async()=>url.includes("primary")?{ok:true,data}:payload};}
  });
  assert.equal(result.relayIndex,1);
  assert.equal(result.data,payload.data);
  assert.equal(seen.length,2);
  assert.equal(result.relayTrace.attempts[0].phase,"VALIDATION");
 }
});
test("HTTP 200 empty data without fallback fails closed",async()=>{
 await assert.rejects(requestBetmanFromProxies(["https://primary.example/betman"],{
  fetchFn:async()=>({ok:true,status:200,json:async()=>({ok:true,data:{}})})
 }),err=>err.code==="INVALID_BETMAN_PAYLOAD"&&err.relayTrace.attempts[0].phase==="VALIDATION");
});
test("explicit wrong round or lottery cannot substitute for requested round; fallback preserves identity",async()=>{
 for(const currentLottery of [{gmTs:126,gmId:"G101"},{gmTs:127,gmId:"G102"},{gmTs:"invalid",gmId:"G101"}]){
  const correct={...payload.data,currentLottery:{gmTs:"127",gmId:"G101"}};
  const result=await requestBetmanFromProxies(["https://primary.example/betman","https://fallback.example/betman"],{
   gmTs:127,gmId:"G101",fetchFn:async url=>({ok:true,status:200,json:async()=>({ok:true,data:url.includes("primary")?{...payload.data,currentLottery}:correct})})
  });
  assert.equal(result.relayIndex,1);
  assert.equal(result.data,correct);
  assert.equal(result.relayTrace.attempts[0].code,"INVALID_BETMAN_PAYLOAD");
 }
});
test("a legitimate empty schedule is accepted and primary is retried on next call",async()=>{
 const endpoints=["https://primary.example/betman","https://fallback.example/betman"];
 const valid={ok:true,data:{currentLottery:{gmTs:127,gmId:"G101"},compSchedules:{keys:[],datas:[]}}};
 let primaryUp=false;const seen=[];
 const fetchFn=async url=>{seen.push(url);return url.includes("primary")&&!primaryUp?{ok:false,status:502}:{ok:true,status:200,json:async()=>valid};};
 assert.equal((await requestBetmanFromProxies(endpoints,{gmTs:127,fetchFn})).relayIndex,1);
 primaryUp=true;
 assert.equal((await requestBetmanFromProxies(endpoints,{gmTs:127,fetchFn})).relayIndex,0);
 assert.equal(seen.length,3);
});
