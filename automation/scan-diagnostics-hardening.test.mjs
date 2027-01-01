import {test} from 'node:test';
import assert from 'node:assert/strict';
import {safeRelayTrace,attemptDiagnostic,scanDiagnostics,readRelayError} from './scan-diagnostics.mjs';
import {liveFeed} from './feed.mjs';
const at=1798675200000;
const scan=(attempts,sourceOk=true)=>scanDiagnostics('/nonexistent',{at,sourceOk,feedObservedAt:at-1000,attempts});
const relay=(httpStatus,code,phase='COMPLETE',relay=1)=>({relay,phase,httpStatus,code,elapsedMs:10});
const trace=(attempts,stage='COMPLETE')=>({stage,attempts,providerOddsUpdatedAt:null});
const row=(attempt,ok=false,more={})=>({attempt,httpStatus:ok?200:502,phase:ok?'COMPLETE':'RESPONSE',cause:ok?'OK':'HTTP_ERROR',elapsedMs:10,startedAt:new Date(at+attempt).toISOString(),requestId:'iad1::trace-'+attempt,relay:null,relayTrace:null,...more});
const failure=relay(502,'HTTP_502','RESPONSE');
const success=relay(200,'OK');
test('502 + OK, 200 + HTTP failure, and COMPLETE + failure are rejected',()=>{
 for(const a of [relay(502,'OK'),relay(200,'HTTP_502','RESPONSE'),relay(502,'HTTP_502')])assert.equal(safeRelayTrace(trace([a])),null);
});
test('relay ordering, duplicate identity, missing original relay and success before fallback are rejected',()=>{
 for(const attempts of [[relay(200,'OK','COMPLETE',2)],[failure,success],[relay(200,'OK','COMPLETE',2),failure],[success,relay(200,'OK','COMPLETE',2)]])assert.equal(safeRelayTrace(trace(attempts)),null);
});
test('stage and relay completion agree, while proven normalization failure retains upstream success',()=>{
 assert.equal(safeRelayTrace(trace([failure])),null);
 assert.equal(safeRelayTrace(trace([success],'RELAY_FETCH')),null);
 assert.equal(safeRelayTrace(trace([success],'REQUEST')),null);
 assert.deepEqual(safeRelayTrace(trace([success],'NORMALIZATION')),trace([success],'NORMALIZATION'));
 assert.deepEqual(safeRelayTrace(trace([failure,relay(200,'OK','COMPLETE',2)])),trace([failure,relay(200,'OK','COMPLETE',2)]));
});
test('transport failures have no status; body failures after HTTP 2xx are legitimate',()=>{
 for(const code of ['TIMEOUT','NETWORK_ERROR']) {
  assert(safeRelayTrace(trace([relay(null,code,'REQUEST')],'RELAY_FETCH')));
  assert.equal(safeRelayTrace(trace([relay(502,code,'REQUEST')],'RELAY_FETCH')),null);
  assert(safeRelayTrace(trace([relay(200,code,'BODY')],'RELAY_FETCH')));
 }
 assert(safeRelayTrace(trace([relay(200,'NON_JSON','BODY')],'RELAY_FETCH')));
 assert(safeRelayTrace(trace([relay(200,'INVALID_BETMAN_PAYLOAD','VALIDATION')],'RELAY_FETCH')));
 assert.equal(safeRelayTrace(trace([relay(null,'NON_JSON','BODY')],'RELAY_FETCH')),null);
});
test('oversized request array is rejected and public JSON remains below 4096 bytes',async()=>{
 const h=await scan(Array.from({length:101},(_,i)=>row(i+1,false,{untrusted:'MOCK_SECRET'.repeat(500)})),false);
 assert(h.attempts.length<=3);assert(Buffer.byteLength(JSON.stringify(h))<=4096);
 assert(!JSON.stringify(h).includes('MOCK_SECRET'));assert.equal(h.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');
});
test('final boundary rebuilds allowlisted fields and strips nested simulated secrets',async()=>{
 const h=await scan([row(1,true,{untrusted:{authorization:'MOCK_SECRET',url:'https://private.invalid'},relayTrace:trace([{...success,raw:{token:'MOCK_SECRET'}}]),nested:[{password:'MOCK_SECRET'}]})]);
 assert(!JSON.stringify(h).includes('MOCK_SECRET'));assert(!JSON.stringify(h).includes('private.invalid'));
 assert.equal(h.attempts.length,1);assert.equal(h.attempts[0].cause,'OK');assert.equal(h.sourceOk,true);
 assert.equal(h.diagnosticIntegrity,'COMPLETE');
});
test('malformed optional evidence is discarded without changing successful collection',async()=>{
 const h=await scan([row(1,true,{requestId:'https://private.invalid/x',relayTrace:trace([relay(502,'OK')]),elapsedMs:1e100,startedAt:'MOCK_SECRET'})]);
 assert.equal(h.sourceOk,true);assert.equal(h.attempts[0].requestId,null);assert.equal(h.attempts[0].relayTrace,null);
 assert.equal(h.attempts[0].elapsedMs,null);assert.equal(h.attempts[0].startedAt,null);
 assert.equal(h.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');assert.notEqual(h.runOutcome,'FIRST_ATTEMPT_OK');
});
test('attempt three alone and middle missing never count as first attempt success',async()=>{
 for(const attempts of [[row(3,true)],[row(1),row(3,true)]]) {
  const h=await scan(attempts);assert.equal(h.sourceOk,true);assert.equal(h.runOutcome,'INCOMPLETE_ATTEMPT_HISTORY');
  assert.equal(h.diagnosticIntegrity,'INCOMPLETE_ATTEMPT_HISTORY');
 }
});
test('duplicate, reversed, out of range and continuing after success are invalid',async()=>{
 for(const attempts of [[row(1),row(1,true)],[row(2),row(1,true)],[row(4,true)],[row(0,true)],[row(1,true),row(2,true)]]) {
  const h=await scan(attempts);assert.equal(h.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');
  assert(!['FIRST_ATTEMPT_OK','RECOVERED_AFTER_RETRY'].includes(h.runOutcome));
 }
});
test('normal one, two, three request paths preserve actual collection and retry classification',async()=>{
 for(let n=1;n<=3;n++){
  let calls=0;const delays=[];
  const result=await liveFeed('https://example.invalid',{fetchFn:async()=>++calls===n?new Response(JSON.stringify({ok:true,fetchedAt:new Date(at).toISOString(),games:[{}]})):new Response('{}',{status:502}),sleep:async ms=>delays.push(ms),now:()=>at});
  const h=await scan(result.diagnostics);
  assert.equal(h.sourceOk,true);assert.equal(h.diagnosticIntegrity,'COMPLETE');assert.equal(h.attempts.length,n);
  assert.equal(h.runOutcome,n===1?'FIRST_ATTEMPT_OK':'RECOVERED_AFTER_RETRY');assert.equal(calls,n);assert.deepEqual(delays,[3000,6000].slice(0,n-1));
 }
 const exhausted=await scan([row(1),row(2),row(3)],false);assert.equal(exhausted.runOutcome,'RETRIES_EXHAUSTED');assert.equal(exhausted.diagnosticIntegrity,'COMPLETE');
 const post=await scan([row(1),row(2,true)],false);assert.equal(post.runOutcome,'POST_FETCH_FAILURE');assert.equal(post.sourceOk,false);
});
test('success contradicting all failures or truncated failed history is not exhaustion or success',async()=>{
 assert.equal((await scan([row(1),row(2),row(3)])).runOutcome,'INCOMPLETE_ATTEMPT_HISTORY');
 assert.equal((await scan([row(1)],false)).runOutcome,'INCOMPLETE_ATTEMPT_HISTORY');
 assert.equal((await scan([],true)).runOutcome,'NO_ATTEMPT_EVIDENCE');
});
test('outer status and cause must agree, but valid body parsing failures remain distinguishable',async()=>{
 for(const bad of [row(1,true,{httpStatus:502}),row(1,false,{httpStatus:200}),row(1,false,{phase:'COMPLETE'}),row(1,false,{cause:'TIMEOUT',phase:'REQUEST'})])assert.equal((await scan([bad])).diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');
 const h=await scan([row(1,false,{cause:'TIMEOUT',phase:'REQUEST',httpStatus:null}),row(2,false,{cause:'PARSE_ERROR',phase:'BODY',httpStatus:200}),row(3,true)]);
 assert.equal(h.runOutcome,'RECOVERED_AFTER_RETRY');assert.deepEqual(h.attempts.map(a=>a.cause),['TIMEOUT','PARSE_ERROR','OK']);
});
test('outer 502 must not accept success-stage relay trace; normalization failure remains evidence',async()=>{
 const response=t=>new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'BETMAN_RELAY_FETCH_FAILED',relayTrace:t}),{status:502});
 const bad=await readRelayError(response(trace([success])));assert.equal(bad.trace,undefined);assert.equal(bad.traceIntegrity,'INVALID');
 const good=await readRelayError(response(trace([success],'NORMALIZATION')));assert.equal(good.trace.stage,'NORMALIZATION');
});
test('full real diagnostic path preserves three attempts within byte limit with maximum opaque request IDs',async()=>{
 const long='iad1::'+'a'.repeat(186);const a=trace([failure,relay(502,'HTTP_502','RESPONSE',2)],'RELAY_FETCH');
 const result=await liveFeed('https://example.invalid',{fetchFn:async()=>new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'HTTP_502',error:'relay1:HTTP_502 relay2:HTTP_502',relayTrace:a}),{status:502,headers:{'x-vercel-id':long}}),sleep:async()=>{},now:()=>at}).catch(e=>e);
 const h=await scan(result.diagnostics,false);
 assert.equal(h.diagnosticIntegrity,'COMPLETE');assert.equal(h.runOutcome,'RETRIES_EXHAUSTED');assert.equal(h.attempts.length,3);
 assert(h.attempts.every(a=>a.requestId===long&&a.relayTrace.attempts.length===2));assert(Buffer.byteLength(JSON.stringify(h))<=4096);
});
test('legacy relay summary duplicate and arbitrary nested values cannot bypass final sanitization',async()=>{
 const h=await scan([row(1,false,{relay:{code:'HTTP_502',relays:[{relay:1,code:'HTTP_502'},{relay:1,code:'TIMEOUT'}],raw:'MOCK_SECRET'}}),row(2,true)]);
 assert.equal(h.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');assert.equal(h.attempts[0].relay,null);assert(!JSON.stringify(h).includes('MOCK_SECRET'));
});
test('legacy HTTP 2xx failure codes are rejected and unknown secrets cannot enter sourceError',async()=>{
 const {publicSourceError}=await import('./scan-diagnostics.mjs');
 const r=await readRelayError(new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'HTTP_200'}),{status:502}));
 assert.equal(r,null);
 assert(!publicSourceError([{attempt:1,cause:'MOCK_SECRET',url:'https://private.invalid'}]).includes('MOCK_SECRET'));
 assert.equal(publicSourceError([row(1),row(2),row(3)]),'Error: Betman unavailable after 3 attempts: Error: Betman HTTP 502 ; Error: Betman HTTP 502 ; Error: Betman HTTP 502');
});
test('malformed live relay evidence never flips valid offers into a failed fetch',async()=>{
 const result=await liveFeed('https://example.invalid',{fetchFn:async()=>new Response(JSON.stringify({ok:true,fetchedAt:new Date(at).toISOString(),games:[{id:1}],relayTrace:trace([relay(502,'OK')])})),sleep:async()=>{throw Error('unnecessary retry')},now:()=>at});
 assert.equal(result.payload.games.length,1);assert.equal(result.attempt,1);
 const h=await scan(result.diagnostics);assert.equal(h.sourceOk,true);assert.equal(h.attempts[0].relayTrace,null);
 assert.equal(h.attempts[0].cause,'OK');assert.equal(h.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');
});
test('malformed 502 trace becomes unknown without losing witnessed HTTP failure',async()=>{
 const result=await liveFeed('https://example.invalid',{fetchFn:async()=>new Response(JSON.stringify({ok:false,source:'Betman',errorCode:'HTTP_502',relayTrace:trace([success])}),{status:502}),sleep:async()=>{},now:()=>at}).catch(e=>e);
 const h=await scan(result.diagnostics,false);assert.equal(h.sourceOk,false);assert.equal(h.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');
 assert.equal(h.attempts.length,3);assert(h.attempts.every(a=>a.cause==='HTTP_ERROR'&&a.httpStatus===502&&a.relayTrace===null));
});
