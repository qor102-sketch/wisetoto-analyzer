import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {readRelayError,attemptDiagnostic,scanDiagnostics} from './scan-diagnostics.mjs';
test('only safe error categories retained; relay URL/secret and unrecognized code excluded',async()=>{
 const r=await readRelayError(new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'HTTP_502',error:'BETMAN_PROXY_UNAVAILABLE:HTTP_502 [relay1:HTTP_502, relay2:TIMEOUT] https://secret.invalid/token'}),{status:502}));
 assert.deepEqual(r,{code:'HTTP_502',relays:[{relay:1,code:'HTTP_502'},{relay:2,code:'TIMEOUT'}]});
 assert.equal(await readRelayError(new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'SECRET'}))),null);
 assert.equal(await readRelayError(new Response('x'.repeat(4097))),null);
 assert(!JSON.stringify(attemptDiagnostic(1,502,100,r,'HTTP_ERROR')).includes('secret'));
});
test('outage never changes last good feed; alarms distinguish freshness, sizes and partial memory scope',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'scan-telemetry-'));
 try {const at=Date.now();await fs.writeFile(path.join(dir,'collect-first-state.json'),JSON.stringify({lastFeedAt:at-3600000}));
 await fs.writeFile(path.join(dir,'operational-archive-manifest.json'),JSON.stringify({files:{'research-state.json.gz':{size:5*1024**2}}}));
 const failed=await scanDiagnostics(dir,{at,sourceOk:false,elapsedMs:200,peakRssKiB:1000});
 assert.equal(failed.sourceAgeMs,3600000);assert.equal(failed.sourceStale,true);assert.equal(failed.archiveSizeWarning['research-state.json.gz'],'5MiB');
 assert.equal(failed.archiveSizeWarning['collect-first-state.json.gz'],'UNKNOWN');assert.equal(failed.metricScope,'PREFLIGHT_NODE_PROCESS_AND_PINNED_ARCHIVE_ONLY');
 const good=await scanDiagnostics(dir,{at,sourceOk:true,feedObservedAt:at-1000});assert.equal(good.sourceStale,false);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('three failed relay calls still fail closed and preserve original retry policy',async()=>{
 const {liveFeed}=await import('./feed.mjs');
 let n=0;await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>{n++;return new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'HTTP_502',error:'BETMAN_PROXY_UNAVAILABLE:HTTP_502 [relay1:HTTP_502]'}),{status:502})},sleep:async()=>{}}),e=>{
  assert.equal(e.diagnostics.length,3);assert.equal(e.diagnostics[0].relay.code,'HTTP_502');return /Betman unavailable after 3 attempts/.test(e.message);
 });assert.equal(n,3);
});
test('successful retry uses only actual fresh offer; no stale data synthesized',async()=>{
 const {liveFeed}=await import('./feed.mjs');
 let n=0;const q=await liveFeed('https://example.invalid',{fetchFn:async()=>++n===1?new Response('{}',{status:502}):new Response(JSON.stringify({ok:true,games:[{sport:'soccer',home:'A'}]})),sleep:async()=>{}});
 assert.equal(q.attempt,2);assert.equal(q.diagnostics.length,2);assert.equal(q.diagnostics[1].cause,'OK');assert.equal(q.payload.games.length,1);
});
