// Atomic research state + public projection, without rewriting any other branch.
import {readFileSync} from "node:fs";
import {gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const STATE="research-state.json.gz",PUBLIC="research-public.json",REF="/git/ref/heads/automation-data";
const hash=b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const sha=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export function preparePair(stateRaw,publicRaw){
 const s=JSON.parse(stateRaw),p=JSON.parse(publicRaw);
 if(s.schema!=="wisetoto-market-evidence-v1"||!Array.isArray(s.fixtures)||p.schema!=="wisetoto-public-evidence-v1"||!Array.isArray(p.records)||!Number.isFinite(Date.parse(p.generatedAt)))throw Error("INVALID_RESEARCH_PAIR");
 if(s.pilot?.startedAt!==p.pilot?.startedAt&&p.pilot?.startedAt!=null)throw Error("PILOT_CLOCK_MISMATCH");
 return {[STATE]:gzipSync(stateRaw),[PUBLIC]:Buffer.from(publicRaw)};
}
export async function publishPair(api,files,restoredSha,{attempts=3}={}){
 if(restoredSha!==null&&!sha(restoredSha))throw Error("RESTORE_SHA_INVALID");
 const names=[STATE,PUBLIC],desired=Object.fromEntries(names.map(n=>[n,hash(files[n])]));
 async function snapshot(){
  const ref=await api("GET",REF),parent=ref.object?.sha;
  if(!sha(parent))throw Error("REF_INVALID");
  const c=await api("GET","/git/commits/"+parent),tree=c.tree?.sha;
  if(!sha(tree))throw Error("TREE_INVALID");
  const t=await api("GET","/git/trees/"+tree);
  if(t.truncated||!Array.isArray(t.tree))throw Error("TREE_INCOMPLETE");
  return {parent,tree,files:Object.fromEntries(t.tree.filter(x=>names.includes(x.path)&&x.type==="blob").map(x=>[x.path,x.sha]))};
 }
 const complete=s=>names.every(n=>s.files[n]===desired[n]);
 let firstPublic,started=false,last;
 for(let i=0;i<attempts;i++){
  try{
   const s=await snapshot();
   if(complete(s))return {status:"VERIFIED_ALREADY_PRESENT",commit:s.parent,blobs:desired};
   if((s.files[STATE]??null)!==restoredSha)throw Error("STALE_RESTORED_RESEARCH_STATE");
   if(!started){firstPublic=s.files[PUBLIC]??null;started=true;}
   if((s.files[PUBLIC]??null)!==firstPublic)throw Error("CONCURRENT_PUBLIC_CHANGE");
   const entries=[];
   for(const n of names){
    if(s.files[n]!==desired[n]){
     const b=await api("POST","/git/blobs",{content:files[n].toString("base64"),encoding:"base64"});
     if(b.sha!==desired[n])throw Error("BLOB_HASH_MISMATCH");
    }
    entries.push({path:n,mode:"100644",type:"blob",sha:desired[n]});
   }
   const t=await api("POST","/git/trees",{base_tree:s.tree,tree:entries});
   if(!sha(t.sha))throw Error("TREE_CREATE_INVALID");
   const c=await api("POST","/git/commits",{message:"Publish genuine research state and projection atomically",tree:t.sha,parents:[s.parent]});
   if(!sha(c.sha))throw Error("COMMIT_CREATE_INVALID");
   // Non-force ref update is a compare-and-swap through parent ancestry.
   // A competing sibling cannot be replaced.
   await api("PATCH","/git/refs/heads/automation-data",{sha:c.sha,force:false});
   const check=await snapshot();
   if(!complete(check))throw Error("PUBLICATION_READBACK_MISMATCH");
   return {status:"VERIFIED_ATOMIC_COMMIT",commit:check.parent,blobs:desired};
  }catch(e){
   last=e;
   if(/STALE_RESTORED|CONCURRENT_PUBLIC|HASH_MISMATCH|INVALID_RESEARCH/.test(String(e.message)))throw e;
   // If response was lost after commit, next iteration reads both hashes first.
   if(i+1<attempts)await pause(250*(i+1));
  }
 }
 throw last??Error("PUBLICATION_FAILED");
}
export function githubApi(repo,token){
 if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!token)throw Error("GITHUB_ENV_REQUIRED");
 return async(method,path,body)=>{
  const r=await fetch("https://api.github.com/repos/"+repo+path,{method,headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(18000)});
  if(!r.ok)throw Error("GITHUB_"+method+"_HTTP_"+r.status);
  try{return await r.json();}catch{throw Error("GITHUB_"+method+"_MALFORMED_RESPONSE");}
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const raw=readFileSync("automation-state/research-state.json"),pub=readFileSync("automation-state/research-public.json"),restored=JSON.parse(readFileSync("/tmp/evidence-ref.json","utf8"));
 const restoredSha=restored.sha??(restored.message==="Not Found"?null:undefined);
 const result=await publishPair(githubApi(process.env.GITHUB_REPOSITORY,process.env.GH_TOKEN),preparePair(raw,pub),restoredSha);
 console.log("RESEARCH_PUBLICATION "+JSON.stringify(result));
}
