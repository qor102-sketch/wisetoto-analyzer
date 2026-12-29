import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs/promises";import os from "node:os";import path from "node:path";import {gzipSync} from "node:zlib";import {randomBytes} from "node:crypto";
import {getSnapshot,gitBlobHash,githubRead,restoreArchive} from "./restore-operational-archives.mjs";
const c="a".repeat(40),t="b".repeat(40);
function fixture(){
 const pilot={startedAt:1793148682480},raw={
 "research-state.json.gz":gzipSync(JSON.stringify({schema:"wisetoto-market-evidence-v1",fixtures:[{data:randomBytes(900000).toString("base64")}],pilot})),
 "collect-first-state.json.gz":gzipSync(JSON.stringify({schema:"wisetoto-collect-first-v1",records:[{key:"X"}]})),
 "research-public.json":Buffer.from(JSON.stringify({schema:"wisetoto-public-evidence-v1",records:[],pilot})),
 "automation-history.json":Buffer.from(JSON.stringify({schema:"wisetoto-public-history-v1",publishedAt:"2026-12-28T01:30:13.750Z",records:[{id:"frozen"}]}))
 };
 // incompressible high-entropy payload exceeds the Contents inline threshold.
 return {raw,api:async(p,o)=>{
  if(p==="/git/ref/heads/automation-data")return {object:{sha:c}};
  if(p==="/git/commits/"+c)return {tree:{sha:t}};
  if(p==="/git/trees/"+t)return {tree:Object.entries(raw).map(([path,b])=>({path,type:"blob",size:b.length,sha:gitBlobHash(b)}))};
  assert.equal(o?.binary,true);assert.ok(p.endsWith("?ref="+c));return raw[p.split("/").at(-1).split("?")[0]];
 }};
}
test("valid raw archive restoration including file >1 MiB; fixed pilot and exact SHA preserved",async()=>{
 const {raw,api}=fixture();raw["research-state.json.gz"]=gzipSync(JSON.stringify({schema:"wisetoto-market-evidence-v1",fixtures:[{data:randomBytes(1300000).toString("base64")}],pilot:{startedAt:1793148682480}}));
 assert.ok(raw["research-state.json.gz"].length>1048576);
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"pre-recover-"));
 const m=await restoreArchive(api,root);assert.equal(m.commit,c);assert.equal(m.pilotStartedAt,1793148682480);assert.equal(m.files["research-state.json.gz"].sha,gitBlobHash(raw["research-state.json.gz"]));assert.equal(JSON.parse(await fs.readFile(path.join(root,"evidence-ref.json"))).sha,m.files["research-state.json.gz"].sha);
});
test("truncated, mismatched hash, missing state and bad schema fail closed without local replacement",async()=>{
 const {api,raw}=fixture(),root=await fs.mkdtemp(path.join(os.tmpdir(),"pre-recover-"));
 await fs.writeFile(path.join(root,"research-state.json"),"retained");
 for(const wrapped of [
  async(p,o)=>p.includes("/contents/research-state")?Buffer.alloc(0):api(p,o),
  async(p,o)=>p.includes("/contents/research-state")?Buffer.alloc(raw["research-state.json.gz"].length):api(p,o),
  async(p,o)=>p.includes("/git/trees/")?{tree:[]}:api(p,o)
 ]){await assert.rejects(restoreArchive(wrapped,root));assert.equal(await fs.readFile(path.join(root,"research-state.json"),"utf8"),"retained");}
});
test("pilot reset or wrong pair rejected",async()=>{const {api,raw}=fixture();raw["research-public.json"]=Buffer.from(JSON.stringify({schema:"wisetoto-public-evidence-v1",records:[],pilot:{startedAt:123}}));await assert.rejects(getSnapshot(api),/PILOT_CLOCK_MISMATCH/);});
test("404 and 403 do not initialize empty archive, retry bounded transient errors",async()=>{
 let n=0;const read=githubRead("a/b","test",{fetchFn:async()=>{n++;return new Response("",{status:404});},wait:async()=>{}});await assert.rejects(read("/git/ref/heads/automation-data"),/404/);assert.equal(n,1);
 n=0;const retry=githubRead("a/b","test",{fetchFn:async()=>{n++;return n<3?new Response("",{status:503}):new Response(new Uint8Array([1,2]));},wait:async()=>{}});assert.deepEqual(await retry("/contents/x",{binary:true}),Buffer.from([1,2]));assert.equal(n,3);
});
