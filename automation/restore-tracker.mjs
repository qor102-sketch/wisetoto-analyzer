// Recover the genuine frozen tracker, never synthesize it from public rows.
import fs from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {assessTrackerRestore} from "./official-pre-audit.mjs";
import {splitFocusStorage} from "./sport-focus.mjs";
import {githubRead,readPublicHistory} from "./restore-operational-archives.mjs";

export const ARTIFACT_NAME="wisetoto-auto-state", CANDIDATE_LIMIT=8;
const MAX_ZIP=20*1024*1024,MAX_STATE=64*1024*1024;
export function rankTrackerArtifacts(items){
 const seen=new Set();
 return (Array.isArray(items)?items:[]).filter(a=>a?.name===ARTIFACT_NAME&&a.expired===false&&
  Number.isSafeInteger(a.id)&&a.id>0&&Number.isFinite(Date.parse(a.created_at))&&
  a.workflow_run?.head_branch==="main"&&Number.isSafeInteger(a.workflow_run.id)&&
  (a.workflow_run.head_repository_id==null||a.workflow_run.repository_id==null||a.workflow_run.head_repository_id===a.workflow_run.repository_id))
  .sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id-a.id)
  .filter(a=>{if(seen.has(a.id))return false;seen.add(a.id);return true;});
}

export async function chooseTrackerArchive(items,published,load,{limit=CANDIDATE_LIMIT}={}){
 const candidates=rankTrackerArtifacts(items),attempts=[];
 if(published?.schema!=="wisetoto-public-history-v1"||!Array.isArray(published.records)||published.records.some(r=>!r||typeof r!=="object"))
  return {raw:null,diagnostics:{ok:false,status:"PUBLIC_HISTORY_UNAVAILABLE",candidateCount:candidates.length,attempts}};
 for(const a of candidates.slice(0,limit)){
  let raw,check;
  try{
   raw=await load(a);
   if(raw?.schema!=="wisetoto-auto-v1"||!raw.localStorage||Array.isArray(raw.localStorage)||typeof raw.localStorage!=="object")throw Error("INVALID_STATE_SCHEMA");
   splitFocusStorage(raw.localStorage); // verify the auxiliary append/shadow stores are parseable too
   check=assessTrackerRestore(raw,published);
  }catch{attempts.push({artifactId:a.id,createdAt:a.created_at,status:"ARCHIVE_READ_OR_SCHEMA_FAILED"});continue;}
  attempts.push({artifactId:a.id,createdAt:a.created_at,status:check.status,restoredCount:check.restoredCount,missing:check.missing,frozenMismatch:check.frozenMismatch,finalConflict:check.finalConflict,shadowIntegrity:check.shadowIntegrity});
  if(check.ok)return {raw,diagnostics:{...check,status:"TRACKER_ARCHIVE_SELECTED",artifactId:a.id,createdAt:a.created_at,workflowRunId:a.workflow_run.id,candidateCount:candidates.length,attempts}};
 }
 return {raw:null,diagnostics:{ok:false,status:"NO_COMPLETE_TRACKER_ARCHIVE",candidateCount:candidates.length,publishedCount:published.records.length,attempts}};
}

async function request(url,token){
 for(let i=0;i<2;i++){
  try{
   const r=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},signal:AbortSignal.timeout(20000)});
   if(r.ok)return r;
   if(r.status!==429&&r.status<500)throw Error("GITHUB_HTTP_"+r.status);
  }catch(e){if(i===1)throw e;}
  if(i===0)await new Promise(r=>setTimeout(r,1000));
 }
 throw Error("GITHUB_REQUEST_FAILED");
}
async function readZip(url,token,artifact){
 const res=await request(url,token),len=Number(res.headers.get("content-length"));
 if(len>MAX_ZIP)throw Error("TRACKER_ZIP_TOO_LARGE");
 const bytes=Buffer.from(await res.arrayBuffer());if(!bytes.length||bytes.length>MAX_ZIP)throw Error("TRACKER_ZIP_SIZE");
 if(typeof artifact.digest==="string"&&/^sha256:[a-f0-9]{64}$/i.test(artifact.digest)&&"sha256:"+createHash("sha256").update(bytes).digest("hex")!==artifact.digest.toLowerCase())throw Error("TRACKER_ZIP_DIGEST_MISMATCH");
 const work=await fs.mkdtemp(path.join(tmpdir(),"wisetoto-tracker-restore-")),zip=path.join(work,"state.zip");
 try{
  await fs.writeFile(zip,bytes);
  // Extract only the state file, not old reports or arbitrary ZIP paths.
  const data=execFileSync("unzip",["-p",zip,"state.json"],{maxBuffer:MAX_STATE,timeout:10000,stdio:["ignore","pipe","ignore"]});
  return JSON.parse(data.toString("utf8"));
 }finally{await fs.rm(work,{recursive:true,force:true});}
}
async function run(){
 const auditOnly=process.argv.includes("--audit-only"),repo=process.env.GITHUB_REPOSITORY,token=process.env.GH_TOKEN;
 const dir=process.env.WISETOTO_STATE_ROOT??"automation-state";
 let result;
 try{
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo??"")||!token)throw Error("GITHUB_IDENTITY_UNAVAILABLE");
  const api="https://api.github.com/repos/"+repo;
  // Use the same pinned, byte-verified raw reader as the research archives.
  // JSON Contents responses omit content at >=1 MiB.
  const {value:pub}=await readPublicHistory(githubRead(repo,token));
  // API ordering is not a creation-time guarantee. Read the bounded recent inventory and rank explicitly.
  const inventory=[];
  for(let page=1;page<=2;page++){
   const a=await (await request(api+`/actions/artifacts?name=${ARTIFACT_NAME}&per_page=100&page=${page}`,token)).json();
   if(!Array.isArray(a.artifacts))throw Error("ARTIFACT_LIST_FORMAT");
   inventory.push(...a.artifacts);if(a.artifacts.length<100)break;
  }
  result=await chooseTrackerArchive(inventory,pub,a=>readZip(api+`/actions/artifacts/${a.id}/zip`,token,a));
 }catch{result={raw:null,diagnostics:{ok:false,status:"TRACKER_RESTORE_SOURCE_UNAVAILABLE",attempts:[]}};}
 console.log("OFFICIAL_TRACKER_RESTORE "+JSON.stringify(result.diagnostics));
 if(auditOnly){if(!result.diagnostics.ok)process.exitCode=1;return;}
 await fs.mkdir(dir,{recursive:true});
 // Do not overwrite/initialize the tracker with partial or reconstructed data.
 if(result.raw){const file=path.join(dir,"state.json");await fs.writeFile(file+".restore-tmp",JSON.stringify(result.raw)+"\n");await fs.rename(file+".restore-tmp",file);}
 const out=path.join(dir,"tracker-restore-diagnostics.json");await fs.writeFile(out+".tmp",JSON.stringify(result.diagnostics)+"\n");await fs.rename(out+".tmp",out);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
