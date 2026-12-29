// Read immutable, size-independent bytes from one pinned data commit. No GitHub writes.
import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
const specs={
 "research-state.json.gz":["research-state.json","wisetoto-market-evidence-v1","fixtures",true],
 "collect-first-state.json.gz":["collect-first-state.json","wisetoto-collect-first-v1","records",true],
 "research-public.json":[null,"wisetoto-public-evidence-v1","records",false],
 "automation-history.json":["prior-public-history.json","wisetoto-public-history-v1","records",false],
};
const shaOk=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x);
const require=(x,reason)=>{if(!x)throw Error(reason)};
export const gitBlobHash=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const digest=b=>createHash("sha256").update(b).digest("hex");
const maxBytes=100*1024*1024;
export async function pinnedTree(api,{commit}={}){
 const head=commit??(await api("/git/ref/heads/automation-data")).object?.sha;
 require(shaOk(head),"ARCHIVE_REF_INVALID");
 const tree=(await api("/git/commits/"+head)).tree?.sha;
 require(shaOk(tree),"ARCHIVE_TREE_INVALID");
 const res=await api("/git/trees/"+tree);
 require(!res.truncated&&Array.isArray(res.tree),"ARCHIVE_TREE_INCOMPLETE");
 return {head,tree,entries:res.tree};
}
export async function readPinnedBlob(api,snapshot,name){
 const matches=snapshot.entries.filter(x=>x.path===name&&x.type==="blob");
 require(matches.length===1,"ARCHIVE_MISSING_"+name);
 const {sha,size}=matches[0];
 require(shaOk(sha)&&Number.isSafeInteger(size)&&size>0&&size<=maxBytes,"ARCHIVE_BLOB_METADATA_"+name);
 const raw=await api("/contents/"+name+"?ref="+snapshot.head,{binary:true});
 require(Buffer.isBuffer(raw)&&raw.length===size&&gitBlobHash(raw)===sha,"ARCHIVE_BLOB_HASH_"+name);
 return {raw,sha,size};
}
export async function readPublicHistory(api,opts={}){
 const pinned=await pinnedTree(api,opts);
 const {raw,sha,size}=await readPinnedBlob(api,pinned,"automation-history.json");
 const value=JSON.parse(raw.toString("utf8"));
 require(value?.schema==="wisetoto-public-history-v1"&&Array.isArray(value.records)&&Number.isFinite(Date.parse(value.publishedAt)),"ARCHIVE_OFFICIAL_HISTORY_INVALID");
 return {value,sha,size,commit:pinned.head};
}
export async function getSnapshot(api,{commit}={}){
 const pinned=await pinnedTree(api,{commit}),{head,tree}=pinned;
 const files={},manifest={commit:head,tree,files:{}};
 for(const [name,[local,schema,field,compressed]] of Object.entries(specs)){
  const {raw,sha,size}=await readPinnedBlob(api,pinned,name);
  const bytes=compressed?gunzipSync(raw,{maxOutputLength:256*1024*1024}):raw;
  const value=JSON.parse(bytes.toString("utf8"));
  require(value?.schema===schema&&Array.isArray(value[field]),"ARCHIVE_SCHEMA_"+name);
  files[name]={local,bytes,value};
  manifest.files[name]={sha,size,sha256:digest(raw),decodedSha256:digest(bytes),count:value[field].length};
 }
 const state=files["research-state.json.gz"].value,pub=files["research-public.json"].value;
 require(Number.isFinite(state.pilot?.startedAt)&&state.pilot.startedAt>0&&pub.pilot?.startedAt===state.pilot.startedAt,"ARCHIVE_PILOT_CLOCK_MISMATCH");
 manifest.pilotStartedAt=state.pilot.startedAt;
 const official=files["automation-history.json"].value;
 require(Number.isFinite(Date.parse(official.publishedAt)),"ARCHIVE_OFFICIAL_HISTORY_TIME");
 manifest.officialPublishedAt=official.publishedAt;
 return {manifest,files};
}
export function githubRead(repo,token,{fetchFn=fetch,wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 require(/^[\w.-]+\/[\w.-]+$/.test(repo??"")&&token,"GITHUB_READ_CONFIG");
 return async(endpoint,{binary=false}={})=>{
  require(endpoint.startsWith("/")&&!endpoint.startsWith("//"),"ARCHIVE_READ_PATH");
  let last;
  for(let attempt=1;attempt<=3;attempt++){
   try{
    const response=await fetchFn("https://api.github.com/repos/"+repo+endpoint,{headers:{Authorization:"Bearer "+token,Accept:binary?"application/vnd.github.raw+json":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal:AbortSignal.timeout(30000)});
    if(!response.ok){const error=Error("ARCHIVE_READ_HTTP_"+response.status);if(![429,500,502,503,504].includes(response.status))error.permanent=true;throw error;}
    if(!binary)return await response.json();
    const bytes=Buffer.from(await response.arrayBuffer());require(bytes.length<=maxBytes,"ARCHIVE_READ_TOO_LARGE");return bytes;
   }catch(error){last=error;if(error.permanent||attempt===3)throw error;await wait(1000*attempt);}
  }
  throw last;
 };
}
export async function restoreArchive(api,root,{commit,metaFile=path.join(root,"evidence-ref.json")}={}){
 const {manifest,files}=await getSnapshot(api,{commit});
 // Validate every input before creating/replacing any local file. A failure never
 // initializes an empty archive or gives the publisher a missing restored SHA.
 await fs.mkdir(root,{recursive:true});
 for(const [name,f] of Object.entries(files))if(f.local){
  const target=path.join(root,f.local),tmp=target+".restore-"+process.pid;
  const old=await fs.readFile(target).catch(e=>{if(e.code==="ENOENT")return null;throw e;});
  if(old&&old.equals(f.bytes))continue;
  await fs.writeFile(tmp,f.bytes,{flag:"wx"});await fs.rename(tmp,target);
 }
 const meta={sha:manifest.files["research-state.json.gz"].sha,size:manifest.files["research-state.json.gz"].size,commit:manifest.commit};
 await fs.writeFile(metaFile+".tmp",JSON.stringify(meta)+"\n");await fs.rename(metaFile+".tmp",metaFile);
 const target=path.join(root,"operational-archive-manifest.json");
 await fs.writeFile(target+".tmp",JSON.stringify(manifest,null,2)+"\n");await fs.rename(target+".tmp",target);
 return manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [root="automation-state",metaFile="/tmp/evidence-ref.json",commit]=process.argv.slice(2);
 const manifest=await restoreArchive(githubRead(process.env.GITHUB_REPOSITORY,process.env.GH_TOKEN),root,{commit,metaFile});
 console.log("OPERATIONAL_ARCHIVES_RESTORED "+JSON.stringify(manifest));
}
