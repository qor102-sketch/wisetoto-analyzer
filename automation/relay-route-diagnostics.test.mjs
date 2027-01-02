import {test} from 'node:test';
import assert from 'node:assert/strict';
process.env.BETMAN_PROXY_URL='https://example.invalid/relay';
process.env.BETMAN_PROXY_FALLBACK_URL='https://fallback.invalid/relay';
const {GET}=await import('../WisetotoAnalyzer-LiveFree/src/app/api/betman/route.ts');
const request=()=>new Request('https://example.invalid/api/betman?scope=all&automated=1');
test('route returns a successful offer payload and strictly bounded relay evidence',async()=>{
 const oldFetch=globalThis.fetch;
 try{
  const raw={currentLottery:{gmTs:260155,gmId:'G101'},compSchedules:{keys:[],datas:[]}};
  globalThis.fetch=async()=>new Response(JSON.stringify({ok:true,data:raw}),{status:200});
  const b=await GET(request());assert.equal(b.status,200);
  const y=await b.json();assert.equal(y.ok,true);assert.equal(y.source,'Betman');assert.equal(y.endpoint,'primary');assert.equal(y.round.gmTs,260155);
  assert.deepEqual(y.games,[]);assert.equal(y.relayTrace.stage,'COMPLETE');
  assert.deepEqual(y.relayTrace.attempts.map(({relay,phase,httpStatus,code})=>({relay,phase,httpStatus,code})),[{relay:1,phase:'COMPLETE',httpStatus:200,code:'OK'}]);
  assert.equal(y.relayTrace.providerOddsUpdatedAt,null);
 }finally{globalThis.fetch=oldFetch;}
});
test('successful upstream fetch plus normalization exception remains 502 but cannot leak raw exception metadata',async()=>{
 const oldFetch=globalThis.fetch;
 try{
  const data=new Proxy({currentLottery:{}}, {get(){throw Object.assign(new Error('https://secret.invalid/relay?token=PRIVATE'),{code:'PRIVATE_TOKEN',relayTrace:{attempts:[{code:'SECRET'}]}})}});
  globalThis.fetch=async()=>({ok:true,status:200,json:async()=>({ok:true,data})});
  const b=await GET(request());assert.equal(b.status,502);
  const y=await b.json();assert.equal(y.relayTrace.stage,'NORMALIZATION');assert.equal(y.relayTrace.attempts[0].code,'OK');
  assert.equal(y.errorCode,'BETMAN_RELAY_FETCH_FAILED');assert(!JSON.stringify(y).includes('PRIVATE'));assert(!JSON.stringify(y).includes('secret.invalid'));assert(!JSON.stringify(y).includes('SECRET'));
 }finally{globalThis.fetch=oldFetch;}
});
test('all failed relays retain only safe classification codes and no raw response',async()=>{
 const oldFetch=globalThis.fetch;
 try{
  globalThis.fetch=async()=>new Response('https://private.invalid/SECRET',{status:502});
  const b=await GET(request());assert.equal(b.status,502);
  const y=await b.json();assert.equal(y.relayTrace.stage,'RELAY_FETCH');assert.equal(y.errorCode,'HTTP_502');
  assert.equal(y.relayTrace.attempts.length,2);assert(y.relayTrace.attempts.every(a=>a.code==='HTTP_502'));
  assert(!JSON.stringify(y).includes('private.invalid'));assert(!JSON.stringify(y).includes('SECRET'));
 }finally{globalThis.fetch=oldFetch;}
});
test('public route preserves actual relay timeout and 2xx response-body parse failure separately',async()=>{
 const oldFetch=globalThis.fetch;let i=0;
 try{
  globalThis.fetch=async()=>{
   if(++i===1)throw new DOMException('MOCK_SECRET https://private.invalid','TimeoutError');
   return new Response('not JSON MOCK_SECRET',{status:200});
  };
  const r=await GET(request());assert.equal(r.status,502);
  const y=await r.json();assert.equal(y.errorCode,'TIMEOUT');assert.equal(y.relayTrace.stage,'RELAY_FETCH');
  assert.deepEqual(y.relayTrace.attempts.map(a=>[a.relay,a.phase,a.httpStatus,a.code]),[[1,'REQUEST',null,'TIMEOUT'],[2,'BODY',200,'NON_JSON']]);
  assert(!JSON.stringify(y).includes('MOCK_SECRET'));assert(!JSON.stringify(y).includes('private.invalid'));
 }finally{globalThis.fetch=oldFetch;}
});
