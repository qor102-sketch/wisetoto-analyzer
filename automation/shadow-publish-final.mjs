// Executes only in the isolated repository or in a disposable CI validation copy.
import fs from 'node:fs';
import {hash,writePlan,DATA_BRANCH} from './shadow-ledger.mjs';
import {auditLedger,verifyMonitoredPlan} from './shadow-monitor.mjs';
const [root,file,currentCommit,createdAt,runId,attempt]=process.argv.slice(2);
const repo=process.env.GITHUB_REPOSITORY,expected=process.env.SHADOW_DEDICATED_REPO;
if(!root?.endsWith('/ledger')||process.env.SHADOW_PUBLISH_BRANCH!==DATA_BRANCH||(!(repo===expected&&repo!=='qor102-sketch/wisetoto-analyzer')&&process.env.SHADOW_PUBLISH_SIMULATION!=='1'))throw Error('RESEARCH_PUBLISH_SCOPE');
if(!/^[a-f0-9]{40}$/.test(process.env.SHADOW_MODEL_COMMIT??''))throw Error('PUBLISH_MODEL_PIN_REQUIRED');
const plan=JSON.parse(fs.readFileSync(file,'utf8')),old=auditLedger(root),key='scan:'+runId+':'+attempt;
if(old.keys.has(key)){
 // An exact already-committed plan is a successful no-op; different content blocks.
 const files=Object.entries(plan.files??{});
 if(!files.length||plan.summary?.runId!==String(runId)||plan.summary?.attempt!==String(attempt)||hash(old.index.entries.slice(0,plan.index.entries.length))!==hash(plan.index.entries)||!files.every(([p,e])=>old.index.entries.some(i=>i.path===p&&i.hash===hash(e))&&hash(JSON.parse(fs.readFileSync(root+'/'+p,'utf8')))===hash(e)))throw Error('RETRY_PLAN_CONFLICT');
 console.log('SHADOW_ALREADY_ARCHIVED',key);
}else{
 const checked=verifyMonitoredPlan(old,plan,{currentCommit,artifactCreatedAt:Date.parse(createdAt),runId,attempt,modelCommit:process.env.SHADOW_MODEL_COMMIT});
 // Files/index only in disposable checkout; branch publication is separate fast-forward.
 writePlan(root,checked);
 const next=auditLedger(root);
 console.log('SHADOW_PUBLISH_VALIDATED',JSON.stringify({base:currentCommit,head:next.index.head,captures:next.captures.size,verified:next.results.size,added:Object.keys(checked.files),officialChanged:false}));
}
