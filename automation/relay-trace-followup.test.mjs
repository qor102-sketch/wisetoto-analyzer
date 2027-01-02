import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestBetmanFromProxies} from '../WisetotoAnalyzer-LiveFree/src/lib/betman-proxy-failover.mjs';
import {liveFeed} from './feed.mjs';
import {scanDiagnostics} from './scan-diagnostics.mjs';
const endpoints=['https://example.invalid/relay','https://fallback.invalid/relay'];
const failure=(name)=>new DOMException('private error text',name);
const reply=(relayTrace)=>new Response(JSON.stringify({ok:true,fetchedAt:new Date().toISOString(),games:[{home:'A',away:'B'}],relayTrace}),{headers:{'x-vercel-id':'iad1::test-1234567890-abcd'}});
test('response body timeout is a timeout, not invalid JSON',async()=>{
 await assert.rejects(requestBetmanFromProxies(endpoints.slice(0,1),{fetchFn:async()=>({ok:true,status:200,json:async()=>{throw failure('TimeoutError')}})}),e=>{
  assert.equal(e.code,'TIMEOUT');assert.equal(e.relayTrace.attempts[0].phase,'BODY');assert.equal(e.relayTrace.attempts[0].httpStatus,200);return true;
 });
});
test('relay body transport error and invalid JSON are distinct',async()=>{
 for(const [error,code] of [[new TypeError('network'),'NETWORK_ERROR'],[new SyntaxError('invalid'),'NON_JSON']]){
  await assert.rejects(requestBetmanFromProxies(endpoints.slice(0,1),{fetchFn:async()=>({ok:true,status:200,json:async()=>{throw error}})}),e=>{
   assert.equal(e.code,code);assert.equal(e.relayTrace.attempts[0].phase,'BODY');return true;
  });
 }
});
test('successful fallback keeps first relay failure evidence without changing data',async()=>{
 let calls=0;const data={games:[{id:1}]};
 const r=await requestBetmanFromProxies(endpoints,{fetchFn:async()=>++calls===1?new Response('unavailable',{status:502}):new Response(JSON.stringify({ok:true,data}))});
 assert.deepEqual(r.data,data);assert.equal(r.relayIndex,1);assert.equal(r.attempts,2);
 assert.deepEqual(r.relayTrace.attempts.map(a=>[a.relay,a.phase,a.httpStatus,a.code]),[[1,'RESPONSE',502,'HTTP_502'],[2,'COMPLETE',200,'OK']]);
 assert(!JSON.stringify(r.relayTrace).includes('example.invalid'));
});
test('client retains bounded Vercel request identifier and fallback evidence on HTTP success',async()=>{
 const trace={stage:'COMPLETE',attempts:[{relay:1,phase:'RESPONSE',httpStatus:502,code:'HTTP_502',elapsedMs:10},{relay:2,phase:'COMPLETE',httpStatus:200,code:'OK',elapsedMs:20}],providerOddsUpdatedAt:null};
 const r=await liveFeed('https://example.invalid',{fetchFn:async()=>reply(trace),sleep:async()=>{}});
 let a=r.diagnostics[0];assert.equal(a.requestId,'iad1::test-1234567890-abcd');assert.equal(a.relayTrace.attempts[0].code,'HTTP_502');assert.equal(a.relayTrace.providerOddsUpdatedAt,null);
 assert.equal(r.payload.games.length,1);
});
test('route normalization failure does not masquerade as upstream failure',async()=>{
 const body={ok:false,source:'Betman',errorCode:'BETMAN_RELAY_FETCH_FAILED',relayTrace:{stage:'NORMALIZATION',attempts:[{relay:1,phase:'COMPLETE',httpStatus:200,code:'OK',elapsedMs:12}]}};
 await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>new Response(JSON.stringify(body),{status:502,headers:{'x-vercel-id':'iad1::trace-123'}}),sleep:async()=>{}}),e=>{
  assert.equal(e.diagnostics[0].relayTrace.stage,'NORMALIZATION');assert.equal(e.diagnostics[0].requestId,'iad1::trace-123');return true;
 });
});
test('untrusted trace data and request header are not copied into diagnostics',async()=>{
 const trace={stage:'https://secret.invalid',attempts:[{relay:1,phase:'RESPONSE',httpStatus:502,code:'PRIVATE_TOKEN',elapsedMs:1}],providerOddsUpdatedAt:'2026-12-30T01:00:00Z'};
 const r=await liveFeed('https://example.invalid',{fetchFn:async()=>new Response(JSON.stringify({ok:true,fetchedAt:new Date().toISOString(),games:[{}],relayTrace:trace}),{headers:{'x-vercel-id':'https://secret.invalid/token'}}),sleep:async()=>{}});
 assert.equal(r.diagnostics[0].requestId,null);assert.equal(r.diagnostics[0].relayTrace,null);assert(!JSON.stringify(r.diagnostics).includes('secret.invalid'));
});
test('no actual attempt evidence is not labeled a first-attempt success',async()=>{
 const h=await scanDiagnostics('/nonexistent',{at:1700000000000,sourceOk:true,feedObservedAt:1699999999999,attempts:[]});
 assert.equal(h.runOutcome,'NO_ATTEMPT_EVIDENCE');
});

test('nonempty attempt log without successful request is not evidence of first-attempt success',async()=>{
 const h=await scanDiagnostics('/nonexistent',{at:1700000000000,sourceOk:true,feedObservedAt:1699999999999,attempts:[{cause:'HTTP_ERROR'}]});
 assert.equal(h.runOutcome,'INVALID_ATTEMPT_HISTORY');
});

test('trace ID permits real Vercel region-delimited form only, not arbitrary colon-delimited credentials',async()=>{
 const {safeRequestId}=await import('./scan-diagnostics.mjs');
 assert.equal(safeRequestId('icn1::iad1::test-1234567890-abcd'),'icn1::iad1::test-1234567890-abcd');
 assert.equal(safeRequestId('private:token'),null);
 assert.equal(safeRequestId('private::token'),null);
 assert.equal(safeRequestId('iad1::https://secret.invalid'),null);
 assert.equal(safeRequestId(undefined),null);
});

test('unknown response-body exception is not mislabeled as proven parse or network failure',async()=>{
 await assert.rejects(requestBetmanFromProxies(endpoints.slice(0,1),{fetchFn:async()=>({ok:true,status:200,json:async()=>{throw Error('private generic exception')}})}),e=>{
  assert.equal(e.code,'UNKNOWN');assert.equal(e.relayTrace.attempts[0].phase,'BODY');assert(!e.message.includes('private generic exception'));return true;
 });
});

test('outer response-body exception of unknown type stays unknown and private',async()=>{
 await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>({ok:true,status:200,json:async()=>{throw Error('private generic response')}}),sleep:async()=>{}}),e=>{
   assert(e.diagnostics.every(a=>a.cause==='UNKNOWN'&&a.phase==='BODY'));assert(!e.message.includes('private generic response'));return true;
 });
});
