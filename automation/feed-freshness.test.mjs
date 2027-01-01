import test from 'node:test';
import assert from 'node:assert/strict';
import {cachedFeed,liveFeed,FEED_MAX_AGE_MS} from './feed.mjs';
import {scanDiagnostics} from './scan-diagnostics.mjs';
const NOW=1798770600000;
const offer=(fetchedAt)=>({ok:true,games:[{sport:'soccer',home:'A',away:'B'}],fetchedAt});
const stamp=ms=>new Date(ms).toISOString();
const response=p=>new Response(JSON.stringify(p),{status:200});
test('recent local receipt cannot renew an expired server response',()=>{
 const stale=offer(stamp(NOW-FEED_MAX_AGE_MS-1));
 assert.equal(cachedFeed({fetchedAt:NOW-1,payload:stale},NOW),null);
 const valid=offer(stamp(NOW-100));
 assert.deepEqual(cachedFeed({fetchedAt:NOW-50,payload:valid},NOW),valid);
});
test('server response timestamp is mandatory and bounded even if HTTP status is 200',async()=>{
 for(const t of [undefined,null,'bad','2026-12-32T00:00:00.000Z',stamp(NOW+60_001)]){
  let n=0;
  await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>{n++;return response(offer(t))},sleep:async()=>{},now:()=>NOW}),e=>{
   assert.equal(e.diagnostics.length,3);
   assert.ok(e.diagnostics.every(a=>a.httpStatus===200&&a.phase==='VALIDATION'&&a.cause==='FEED_TIME_INVALID'));
   return true;
  });
  assert.equal(n,3);
  assert.equal(cachedFeed({fetchedAt:NOW,payload:offer(t)},NOW),null);
 }
});
test('stale HTTP 200 is a validation failure and exhausts unchanged retry policy',async()=>{
 const sleeps=[],stale=offer(stamp(NOW-FEED_MAX_AGE_MS-1));
 await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>response(stale),sleep:async ms=>sleeps.push(ms),now:()=>NOW}),asyncError=>{
  assert.ok(asyncError.diagnostics.every(a=>a.cause==='FEED_TIME_STALE'&&a.phase==='VALIDATION'&&a.httpStatus===200));return true;
 });
 assert.deepEqual(sleeps,[3000,6000]);
});
test('fresh recovery after stale response preserves actual attempt evidence and no previous offers',async()=>{
 let n=0;const fresh=offer(stamp(NOW)),stale={...offer(stamp(NOW-FEED_MAX_AGE_MS-1)),games:[{home:'Old'}]};
 const result=await liveFeed('https://example.invalid',{fetchFn:async()=>response(++n===1?stale:fresh),sleep:async()=>{},now:()=>NOW});
 assert.equal(result.attempt,2);assert.deepEqual(result.payload,fresh);
 assert.deepEqual(result.diagnostics.map(x=>x.cause),['FEED_TIME_STALE','OK']);
 const scan=await scanDiagnostics('/nonexistent',{at:NOW,sourceOk:true,feedObservedAt:NOW,attempts:result.diagnostics});
 assert.equal(scan.diagnosticIntegrity,'COMPLETE');assert.equal(scan.runOutcome,'RECOVERED_AFTER_RETRY');
 assert.equal(scan.lastGoodFeedEvidence,'RELAY_RECEIPT_ONLY');
});
test('reuse expires by server envelope time even while local receipt is still young; tolerate only bounded clock skew',()=>{
 const payload=offer(stamp(NOW-1000));
 assert.equal(cachedFeed({fetchedAt:NOW,payload},NOW+FEED_MAX_AGE_MS-999),null);
 const skew=offer(stamp(NOW+5000));
 assert.deepEqual(cachedFeed({fetchedAt:NOW,payload:skew},NOW),skew);
});
test('live API response older than current request window does not become fresh by re-receipt',async()=>{
 const old=offer(stamp(NOW-60_000));
 await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>response(old),sleep:async()=>{},now:()=>NOW}),e=>{
  assert.ok(e.diagnostics.every(a=>a.cause==='FEED_TIME_STALE'));return true;
 });
});
test('saveFeed rejects even recent receipt with an expired envelope before writing any file',async()=>{
 const {saveFeed}=await import('./feed.mjs');
 const at=Date.now();
 await assert.rejects(saveFeed({fetchedAt:at,payload:offer(stamp(at-FEED_MAX_AGE_MS-1))}),/invalid or stale feed/);
});

test('attempt evidence preserves the signed envelope skew through public sanitization',async()=>{
 let n=0;
 const result=await liveFeed('https://example.invalid',{fetchFn:async()=>response(offer(stamp(NOW+1200))),now:()=>NOW,sleep:async()=>{},retries:3});
 assert.deepEqual(result.diagnostics[0].freshness,{serverAt:stamp(NOW+1200),receivedAt:stamp(NOW),serverMinusReceivedMs:1200});
 const scan=await scanDiagnostics('/nonexistent',{at:NOW,sourceOk:true,feedObservedAt:NOW,attempts:result.diagnostics});
 assert.deepEqual(scan.attempts[0].freshness,result.diagnostics[0].freshness);
 assert.equal(scan.diagnosticIntegrity,'COMPLETE');
});
test('stale and invalid envelopes retain safe timing evidence without exposing raw input',async()=>{
 for(const [value,serverAt,delta,cause] of [[stamp(NOW-360000),stamp(NOW-360000),-360000,'FEED_TIME_STALE'],['https://private.example/token',null,null,'FEED_TIME_INVALID']]){
  await assert.rejects(liveFeed('https://example.invalid',{fetchFn:async()=>response(offer(value)),now:()=>NOW,sleep:async()=>{}}),e=>{
   assert.equal(e.diagnostics.length,3);
   for(const a of e.diagnostics){
    assert.equal(a.cause,cause);
    assert.deepEqual(a.freshness,{serverAt,receivedAt:stamp(NOW),serverMinusReceivedMs:delta});
   }
   assert.ok(!JSON.stringify(e.diagnostics).includes('private.example'));
   return true;
  });
 }
});
test('public timing evidence is reconstructed, not trusted from caller-supplied delta',async()=>{
 const out=await liveFeed('https://example.invalid',{fetchFn:async()=>response(offer(stamp(NOW))),now:()=>NOW});
 const attempt={...out.diagnostics[0],freshness:{serverAt:stamp(NOW),receivedAt:stamp(NOW),serverMinusReceivedMs:999,secret:'PRIVATE'}};
 const scan=await scanDiagnostics('/nonexistent',{at:NOW,sourceOk:true,feedObservedAt:NOW,attempts:[attempt]});
 assert.equal(scan.diagnosticIntegrity,'INVALID_ATTEMPT_HISTORY');
 assert.equal(scan.attempts[0].freshness.serverMinusReceivedMs,0);
 assert.ok(!JSON.stringify(scan).includes('PRIVATE'));
});
