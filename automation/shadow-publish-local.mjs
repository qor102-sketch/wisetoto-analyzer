// Verifies an Actions append plan and changes only a disposable research ledger
// checkout. The caller must fast-forward precisely the research data branch.
import fs from 'node:fs';
import {loadLedger,verifyAppendPlan,writePlan,DATA_BRANCH} from './shadow-ledger.mjs';
const [root,file,currentCommit,createdAt,runId,attempt]=process.argv.slice(2);
if(!root||!file||!root.endsWith('/ledger')||process.env.SHADOW_PUBLISH_BRANCH!==DATA_BRANCH)throw Error('RESEARCH_PUBLISH_SCOPE');
const plan=JSON.parse(fs.readFileSync(file,'utf8')),old=loadLedger(root),checked=verifyAppendPlan(old,plan,{currentCommit,artifactCreatedAt:Date.parse(createdAt),runId,attempt});
writePlan(root,checked);
const next=loadLedger(root);
console.log('SHADOW_PUBLISH_VALIDATED',JSON.stringify({base:currentCommit,previousHead:old.index.head,head:next.index.head,captures:next.captures.size,verified:next.results.size,added:Object.keys(checked.files),officialChanged:false}));
