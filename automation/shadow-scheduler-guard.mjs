// The collector must run this with repository-only Actions read permission.
// The publisher can recover a specific immutable plan from the same workflow.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {auditLedger} from './shadow-monitor.mjs';
const must=(ok,why)=>{if(!ok)throw Error(why)};
const planRe=/^shadow-append-plan-(\d+)-(\d+)$/,intentRe=/^shadow-intent-(\d+)-(\d+)$/;
export function publicationGate(index,runs,artifacts,current){
 const archived=new Set(index.entries.filter(e=>e.key.startsWith('scan:')).map(e=>e.key.slice(5)));
 const plans=new Map(),intents=new Set(),blocks=[];
 for(const a of artifacts){
  let m=a.name.match(planRe);
  if(m){const key=m[1]+':'+m[2];must(!plans.has(key),'DUPLICATE_PLAN_ARTIFACT');must(String(a.workflow_run?.id)===m[1],'PLAN_ARTIFACT_RUN_ID');plans.set(key,a);}
  else if((m=a.name.match(intentRe))){must(String(a.workflow_run?.id)===m[1],'INTENT_ARTIFACT_RUN_ID');intents.add(m[1]+':'+m[2]);}
 }
 const relevant=runs.filter(r=>r.display_title==='shadow-collect'&&r.run_number<=current.run_number);
 for(const r of relevant){
  for(let a=1;a<=r.run_attempt;a++){
   if(String(r.id)===String(current.id)&&a===current.run_attempt)continue;
   const key=r.id+':'+a;
   if(archived.has(key))continue;
   if(plans.has(key)){blocks.push({key,reason:plans.get(key).expired?'PLAN_EXPIRED':'PLAN_UNPUBLISHED'});continue;}
   if(intents.has(key)){blocks.push({key,reason:'INTENT_WITHOUT_PLAN'});continue;}
   // No artifact is safe only if immutable Actions step metadata proves
   // the intent checkpoint was never started, not merely that the run failed.
   const job=r.attemptJobs?.[a]?.find(j=>j.name==='collect');
   const step=job?.steps?.find(s=>s.name==='Persist capture intent');
   if(!step||step.conclusion!=='skipped'&&step.conclusion!=='cancelled'&&step.conclusion!=='failure')blocks.push({key,reason:'NO_PROOF_CAPTURE_NOT_STARTED'});
   else if(step.conclusion!=='skipped')blocks.push({key,reason:'INTENT_UPLOAD_UNCERTAIN'});
  }
 }
 return {ok:blocks.length===0,blocks,archived:archived.size};
}
function gh(url){return JSON.parse(execFileSync('gh',['api',url],{encoding:'utf8',maxBuffer:25*1024*1024}));}
function pages(url,key){
 const out=[];for(let i=1;i<=100;i++){const p=gh(url+(url.includes('?')?'&':'?')+'per_page=100&page='+i)[key];must(Array.isArray(p),'API_PAGE_MISSING');out.push(...p);if(p.length<100)return out;}throw Error('API_PAGINATION_LIMIT');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,root,selectedRun,selectedAttempt]=process.argv.slice(2);
 const repo=process.env.GITHUB_REPOSITORY,expected=process.env.SHADOW_DEDICATED_REPO;
 must(repo&&repo===expected&&repo!=='qor102-sketch/wisetoto-analyzer','WRONG_REPOSITORY');
 const current=gh('/repos/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID);
 const base='/repos/'+repo+'/actions',runs=pages(base+'/workflows/'+current.workflow_id+'/runs','workflow_runs');
 const artifacts=pages(base+'/artifacts','artifacts'),old=auditLedger(root);
 if(mode==='guard'){
  const archived=new Set(old.index.entries.map(e=>e.key)),names=new Set(artifacts.map(a=>a.name));
  for(const r of runs.filter(r=>r.display_title==='shadow-collect'&&r.run_number<=current.run_number)){
   r.attemptJobs={};
   for(let a=1;a<=r.run_attempt;a++){
    if(String(r.id)===String(current.id)&&a===current.run_attempt||archived.has('scan:'+r.id+':'+a)||names.has('shadow-append-plan-'+r.id+'-'+a)||names.has('shadow-intent-'+r.id+'-'+a))continue;
    r.attemptJobs[a]=pages(base+'/runs/'+r.id+'/attempts/'+a+'/jobs','jobs');
   }
  }
  const result=publicationGate(old.index,runs,artifacts,current);console.log('SHADOW_PUBLICATION_GATE',JSON.stringify(result));must(result.ok,'PREVIOUS_RESEARCH_UNRESOLVED');
 }else if(mode==='artifact'){
  const id=String(selectedRun),attempt=String(selectedAttempt);
  must(/^\d+$/.test(id)&&/^\d+$/.test(attempt),'BAD_RUN_ID');
  const r=runs.find(x=>String(x.id)===id);must(r&&r.display_title==='shadow-collect'&&r.run_attempt>=Number(attempt),'WRONG_WORKFLOW_RUN');
  const name='shadow-append-plan-'+id+'-'+attempt,matching=artifacts.filter(a=>a.name===name&&String(a.workflow_run?.id)===id&&!a.expired);
  must(matching.length===1,'NO_UNIQUE_PLAN_ARTIFACT');
  const a=matching[0];must(/^sha256:[0-9a-f]{64}$/.test(a.digest??''),'MISSING_ARTIFACT_DIGEST');
  fs.appendFileSync(process.env.GITHUB_OUTPUT,'name='+name+'\nid='+a.id+'\ncreated='+a.created_at+'\ndigest='+a.digest.slice(7)+'\nrun='+id+'\nattempt='+attempt+'\n');
 }else throw Error('UNKNOWN_MODE');
}
