import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {gzipSync} from "node:zlib";
import {getSnapshot,readPublicHistory,gitBlobHash,githubRead} from "./restore-operational-archives.mjs";
import {preparePair,publishPair} from "./research/publish-research-pair.mjs";
const M=1024*1024,H="a".repeat(40),T="b".repeat(40),R="/git/ref/heads/automation-data";
const S="research-state.json.gz",P="research-public.json",C="collect-first-state.json.gz",O="automation-history.json";
const pilot={startedAt:1793148682480},publishedAt="2026-12-28T01:30:13.750Z";
const hex=n=>n.toString(16).padStart(40,"0");
function fixture(n){
 const payload=randomBytes(n*M).toString("base64");
 const state=JSON.stringify({schema:"wisetoto-market-evidence-v1",fixtures:[{id:"SYNTHETIC_TEST",payload}],pilot});
 const pub=JSON.stringify({schema:"wisetoto-public-evidence-v1",records:[],pilot,generatedAt:publishedAt});
 const pair=preparePair(state,pub);
 const raw={...pair,[C]:gzipSync(JSON.stringify({schema:"wisetoto-collect-first-v1",records:[{key:"SYNTHETIC_TEST",payload}]})),[O]:Buffer.from(JSON.stringify({schema:"wisetoto-public-history-v1",publishedAt,records:[{id:"SYNTHETIC_TEST",payload}]}))};
 const api=async(p,o)=>{
   if(p===R)return {object:{sha:H}};
   if(p==="/git/commits/"+H)return {tree:{sha:T}};
   if(p==="/git/trees/"+T)return {tree:Object.entries(raw).map(([path,b])=>({path,type:"blob",size:b.length,sha:gitBlobHash(b)}))};
   assert(o?.binary);assert(p.endsWith("?ref="+H));return raw[p.split("/").at(-1).split("?")[0]];
 };
 return {raw,api,pair};
}
function transport({mode="ok"}={}){
 const initial={[S]:hex(12),[P]:hex(13),[C]:hex(14),[O]:hex(15)},old=initial[S];
 let parent=hex(1),tree=hex(2),files={...initial},staged,patchCount=0,postCount=0;
 const api=async(method,path,body)=>{
  if(method==="GET"&&path===R)return {object:{sha:parent}};
  if(method==="GET"&&path.startsWith("/git/commits/"))return {tree:{sha:tree}};
  if(method==="GET"&&path.startsWith("/git/trees/"))return {tree:Object.entries(files).map(([path,sha])=>({path,sha,type:"blob"}))};
  if(method==="POST"&&path==="/git/blobs"){
   postCount++;
   if(mode==="permission")throw Error("GITHUB_POST_HTTP_403");
   if(mode==="outage")throw Error("GITHUB_POST_HTTP_503");
   // Exercise the production publisher's base64 JSON body, NOT a real remote write.
   const decoded=JSON.parse(JSON.stringify(body));
   assert.equal(decoded.encoding,"base64");
   return {sha:mode==="corrupt"?hex(999):gitBlobHash(Buffer.from(decoded.content,"base64"))};
  }
  if(method==="POST"&&path==="/git/trees"){assert.equal(body.base_tree,tree);staged={...files,...Object.fromEntries(body.tree.map(x=>[x.path,x.sha]))};return {sha:hex(3)};}
  if(method==="POST"&&path==="/git/commits/"){throw Error("BAD_PATH");}
  if(method==="POST"&&path==="/git/commits"){assert.deepEqual(body.parents,[parent]);return {sha:hex(4)};}
  if(method==="PATCH"&&path==="/git/refs/heads/automation-data"){
   assert.equal(body.force,false);patchCount++;
   if(mode==="conflict"){files={...files,[S]:hex(50)};parent=hex(51);throw Error("GITHUB_PATCH_HTTP_422");}
   files=staged;parent=hex(4);tree=hex(3);
   if(mode==="lost")throw Error("GITHUB_PATCH_RESPONSE_LOST");
   return {object:{sha:parent}};
  }
  throw Error("unexpected "+method+" "+path);
 };
 return {api,old,initial,get:()=>({files,patchCount,postCount})};
}
for(const n of [1,5,10,25]){
 test("verified restore + atomic research publish with >= "+n+" MiB payload",async()=>{
  const x=fixture(n);assert(x.raw[S].length>n*M);assert(x.raw[C].length>n*M);assert(x.raw[O].length>n*M);
  const snap=await getSnapshot(x.api);assert.equal(snap.manifest.files[S].sha,gitBlobHash(x.raw[S]));assert.equal(snap.manifest.files[C].size,x.raw[C].length);
  const history=await readPublicHistory(x.api);assert.equal(history.sha,gitBlobHash(x.raw[O]));assert.equal(history.size,x.raw[O].length);assert.equal(history.value.records[0].id,"SYNTHETIC_TEST");
  const p=transport();const result=await publishPair(p.api,x.pair,p.old);
  assert.equal(result.status,"VERIFIED_ATOMIC_COMMIT");assert.equal(p.get().patchCount,1);assert.equal(p.get().files[C],p.initial[C]);assert.equal(p.get().files[O],p.initial[O]);
  assert.equal(p.get().files[S],gitBlobHash(x.raw[S]));
  console.log("LARGE_RESTORE_PUBLISH_TEST "+JSON.stringify({minMiB:n,researchBytes:x.raw[S].length,collectionBytes:x.raw[C].length,officialHistoryBytes:x.raw[O].length,publisher:"MOCK_TRANSPORT_HASH_AND_CAS",rawRestore:true}));
 });
}
test("publication failure or competing write cannot replace old branches; lost response is idempotent",async()=>{
 const pair=fixture(1).pair;
 for(const mode of ["permission","outage","corrupt"]){
  const p=transport({mode});await assert.rejects(publishPair(p.api,pair,p.old,{attempts:2}));assert.deepEqual(p.get().files,p.initial);assert.equal(p.get().patchCount,0);
 }
 const c=transport({mode:"conflict"});await assert.rejects(publishPair(c.api,pair,c.old),/STALE_RESTORED/);assert.equal(c.get().files[S],hex(50));assert.equal(c.get().patchCount,1);
 const lost=transport({mode:"lost"});assert.equal((await publishPair(lost.api,pair,lost.old)).status,"VERIFIED_ALREADY_PRESENT");assert.equal(lost.get().patchCount,1);
});
test("raw reader accepts no unverified data on permanent or repeated transient API failures",async()=>{
 for(const status of [403,404,429,503]){
  let tries=0;const api=githubRead("test/project","synthetic",{wait:async()=>{},fetchFn:async()=>{tries++;return new Response("",{status});}});
  await assert.rejects(readPublicHistory(api),new RegExp("ARCHIVE_READ_HTTP_"+status));assert.equal(tries,status===429||status===503?3:1);
 }
});
