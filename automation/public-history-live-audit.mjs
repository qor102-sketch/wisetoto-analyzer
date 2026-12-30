// Read-only audit of the current deployed API and public GitHub projection. No write credentials.
import {isDeepStrictEqual} from 'node:util';
const raw='https://raw.githubusercontent.com/qor102-sketch/wisetoto-analyzer/automation-data/automation-history.json';
const endpoint='https://wisetoto-analyzer.vercel.app/api/automation/results';
const get=async url=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('HTTP '+r.status+' '+url);return r.json();};
const unique=x=>new Set(x.records.map(r=>r.id)).size===x.records.length;
let matched=false;
for(let i=0;i<3;i++){
 const a=await get(raw+'?audit='+Date.now()), b=await get(endpoint+'?audit='+Date.now()), c=await get(raw+'?audit='+Date.now());
 if(!b.ok||!Array.isArray(b.data?.records))throw Error('PUBLIC_API_INVALID');
 const source=[a,c].find(x=>x.publishedAt===b.data.publishedAt);
 if(!source){console.log('PUBLIC_API_SNAPSHOT_CHANGED',JSON.stringify({source:[a.publishedAt,c.publishedAt],api:b.data.publishedAt}));continue;}
 const {scanHealth,...publicData}=b.data;
 const result={publishedAt:source.publishedAt,apiCount:publicData.records.length,ledgerCount:source.records.length,
  exact:isDeepStrictEqual(source,publicData),unique:unique(publicData),counts:source.counts,scanHealth:scanHealth?.scannedAt??null,
  sourceOk:scanHealth?.sourceOk??null, bytes:Buffer.byteLength(JSON.stringify(b))};
 console.log('PUBLIC_API_AUDIT '+JSON.stringify(result));
 if(!result.exact||!result.unique)throw Error('PUBLIC_API_LEDGER_MISMATCH');
 matched=true;break;
}
if(!matched){console.log('PUBLIC_API_AUDIT_DEFERRED: live publication changed/cache lag; no matching snapshot compared');process.exitCode=1;}
