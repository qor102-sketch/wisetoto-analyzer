import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {preparePair,publishPair} from "./publish-research-pair.mjs";
const S="research-state.json.gz",P="research-public.json",R="/git/ref/heads/automation-data";
const hex=n=>n.toString(16).padStart(40,"0");
const hash=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const state=JSON.stringify({schema:"wisetoto-market-evidence-v1",fixtures:[],pilot:{startedAt:100}});
const pub=JSON.stringify({schema:"wisetoto-public-evidence-v1",records:[],pilot:{startedAt:100},generatedAt:"2026-12-08T01:00:00Z"});
const files=preparePair(state,pub),old=hex(10);
function mock({lost=false,conflict=false,stale=false}={}){
 let parent=hex(1),tree=hex(2),current={[S]:stale?hex(99):old,[P]:hex(11),other:hex(12)},staged=null,patches=0;
 const api=async(method,path,body)=>{
  if(method==="GET"&&path===R)return {object:{sha:parent}};
  if(method==="GET"&&path.startsWith("/git/commits/"))return {tree:{sha:tree}};
  if(method==="GET"&&path.startsWith("/git/trees/"))return {tree:Object.entries(current).map(([path,sha])=>({path,sha,type:"blob"}))};
  if(method==="POST"&&path==="/git/blobs")return {sha:hash(Buffer.from(body.content,"base64"))};
  if(method==="POST"&&path==="/git/trees"){assert.equal(body.base_tree,tree);staged={...current,...Object.fromEntries(body.tree.map(x=>[x.path,x.sha]))};return {sha:hex(3)};}
  if(method==="POST"&&path==="/git/commits"){assert.deepEqual(body.parents,[parent]);return {sha:hex(4)};}
  if(method==="PATCH"&&path==="/git/refs/heads/automation-data"){assert.equal(body.force,false);patches++;
   if(conflict){current={...current,[S]:hex(90)};parent=hex(91);throw Error("GITHUB_PATCH_HTTP_422");}
   current=staged;parent=hex(4);tree=hex(3);if(lost)throw Error("MALFORMED_RESPONSE");return {object:{sha:parent}};
  }
  throw Error("unexpected request");
 };
 return {api,get:()=>({current,patches})};
}
test("atomic pair preserves unrelated files and verifies both blob hashes",async()=>{
 const m=mock(),x=await publishPair(m.api,files,old);
 assert.equal(x.status,"VERIFIED_ATOMIC_COMMIT");assert.equal(m.get().patches,1);
 assert.equal(m.get().current.other,hex(12));assert.equal(m.get().current[S],hash(files[S]));assert.equal(m.get().current[P],hash(files[P]));
});
test("lost response after write is resolved by read-back, not a second mutation",async()=>{
 const m=mock({lost:true}),x=await publishPair(m.api,files,old);
 assert.equal(x.status,"VERIFIED_ALREADY_PRESENT");assert.equal(m.get().patches,1);
});
test("stale restored state and concurrent change are fail-closed",async()=>{
 const s=mock({stale:true});await assert.rejects(publishPair(s.api,files,old),/STALE_RESTORED/);assert.equal(s.get().patches,0);
 const c=mock({conflict:true});await assert.rejects(publishPair(c.api,files,old),/STALE_RESTORED/);assert.equal(c.get().patches,1);assert.equal(c.get().current[S],hex(90));
});
test("invalid pair and altered pilot start refuse publication",()=>{
 assert.throws(()=>preparePair(state,"{}"),/INVALID_RESEARCH_PAIR/);
 assert.throws(()=>preparePair(state,pub.replace('"startedAt":100','"startedAt":101')),/PILOT_CLOCK_MISMATCH/);
});
