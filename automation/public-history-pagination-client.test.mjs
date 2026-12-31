import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readHistory,parsePage,makeHistoryResponse,MAX_RESPONSE_BYTES} from '../WisetotoAnalyzer-LiveFree/src/lib/public-history-view.mjs';
import {loadPublicProjection} from '../WisetotoAnalyzer-LiveFree/src/app/automation/public-data-client.mjs';
const fixture=(n,lockN=n,version=1,extra='')=>({
 schema:'wisetoto-public-history-v1',publishedAt:'2026-12-31T08:0'+version+':00Z',
 lastRunAt:1798690000000,source:'synthetic-test-only',policy:{nbaExcluded:true},
 counts:{total:n,verified:n,marketHit:n,marketMiss:n,marketAccuracy:50},
 officialHandicapCommitments:{version:1,locks:Array.from({length:lockN},(_,i)=>({id:'lock-'+i,digest:'digest-'+i+extra}))},
 records:Array.from({length:n},(_,i)=>({id:'record-'+i,home:'팀 '+i,away:'상대',probability:51.2,version}))
});
const history=src=>readHistory(new Response(JSON.stringify(src)));
const asResponse=(value,status=200)=>Response.json(value,{status});
function mock(h,{mutate,legacy=false,byteLimit=MAX_RESPONSE_BYTES,onRequest}={}){
 const calls=[];let maxBytes=0;
 return {calls,get maxBytes(){return maxBytes;},fetchFn:async(path,opts)=>{
  calls.push(path);onRequest?.(path,opts);
  if(path.startsWith('/public-data/'))return asResponse({},503);
  const url=new URL(path,'http://local.invalid'),p=parsePage(url.searchParams);
  const current=typeof h==='function'?h(p,calls):h;
  try{
   const r=makeHistoryResponse(current,null,legacy?null:p,byteLimit);
   maxBytes=Math.max(maxBytes,r.bytes);
   return asResponse(mutate?mutate(r.body,p,calls):r.body);
  }catch(e){return asResponse({ok:false,error:e.code},e.status??500);}
 }};
}
test('history CDN accepts complete 501/1000/5000 records, preserves all counts and commitments',async()=>{
 for(const n of [501,1000,5000]){
  const src=fixture(n),out=await loadPublicProjection('history',{fetchFn:async path=>{assert(path.startsWith('/public-data/'));return asResponse(src)}});
  assert.equal(out.transport,'cdn');assert.deepEqual(out.data,src);
 }
});
test('old 500-record full API fallback supported, rejects incomplete legacy result',async()=>{
 const src=fixture(500),a=mock(await history(src),{legacy:true});
 assert.deepEqual((await loadPublicProjection('history',a)).data,{...src,scanHealth:null});
 const bad=mock(await history(src),{legacy:true,mutate:b=>({...b,data:{...b.data,records:b.data.records.slice(1)}})});
 await assert.rejects(loadPublicProjection('history',bad),/무결성/);
});
test('compact 501/1000/5000/6001 round trip, lock pages and all summaries are exact',async()=>{
 for(const n of [501,1000,5000,6001]){
  const src=fixture(n),a=mock(await history(src));const out=await loadPublicProjection('history',a);
  assert.equal(out.transport,'paged');assert.deepEqual(out.data,src);
  assert(a.calls.some(x=>x.includes('section=locks')));assert(a.maxBytes<=MAX_RESPONSE_BYTES);
  console.log('COMPACT_ROUNDTRIP',JSON.stringify({n,locks:n,requests:a.calls.length-1,maxBytes:a.maxBytes}));
 }
});
test('compact pages stream large commitments instead of repeating metadata >3.8 MB',async()=>{
 const src=fixture(501,6000,1,'한'.repeat(220)),h=await history(src);
 assert.throws(()=>makeHistoryResponse(h,null,{offset:0,limit:100,snapshot:null}),/METADATA_TOO_LARGE/);
 const a=mock(h),out=await loadPublicProjection('history',a);
 assert.deepEqual(out.data,src);assert(a.maxBytes<MAX_RESPONSE_BYTES);
 console.log('LARGE_LOCK_METADATA',JSON.stringify({locks:6000,bytes:Buffer.byteLength(JSON.stringify(src.officialHandicapCommitments)),maxPage:a.maxBytes,requests:a.calls.length-1}));
});
test('409 during records discards old snapshot then restarts offset zero',async()=>{
 const a=await history(fixture(501,501,1)),b=await history(fixture(501,501,2));let changed=false;
 const m=mock(p=>{if(p.offset>0)changed=true;return changed?b:a});
 const out=await loadPublicProjection('history',m);assert.deepEqual(out.data,b.data);
 assert.equal(m.calls.filter(x=>x.includes('section=records&offset=0')).length,2);
});
test('409 during locks discards already loaded records and starts again',async()=>{
 const a=await history(fixture(501,501,1)),b=await history(fixture(501,501,2));let changed=false;
 const m=mock(p=>{if(p.section==='locks')changed=true;return changed?b:a});
 const out=await loadPublicProjection('history',m);assert.deepEqual(out.data,b.data);
 assert.equal(m.calls.filter(x=>x.includes('section=records&offset=0')).length,2);
});
test('repeated snapshot mutation stops after two restarts; no partial result',async()=>{
 const src=fixture(501),h=await history(src);let restarts=0;
 const m=mock(h,{mutate:(body,p)=>{if(p.offset===0&&p.section==='records')restarts++;if(p.offset>0)body.data.pagination.snapshot='f'.repeat(64);return body}});
 await assert.rejects(loadPublicProjection('history',m),/계속 갱신/);assert.equal(restarts,3);
});
test('duplicates, missing rows, false next offset, altered totals and locks are rejected',async()=>{
 const h=await history(fixture(501,501));
 for(const mutate of [
  (b,p)=>{if(p.section==='records'&&p.offset===500)b.data.records[0].id='record-0';return b;},
  (b,p)=>{if(p.offset===0)b.data.records.pop();return b;},
  (b,p)=>{if(p.section==='records'&&p.offset===0)b.data.pagination.nextOffset=499;return b;},
  (b,p)=>{if(p.section==='records'&&p.offset===0)b.data.pagination.recordTotal=502;return b;},
  (b,p)=>{if(p.section==='locks'&&p.offset===500)b.data.officialHandicapCommitments.locks[0].id='lock-0';return b;}
 ])await assert.rejects(loadPublicProjection('history',mock(h,{mutate})),/무결성/);
});
test('CDN partial or duplicate is never accepted; complete fallback only',async()=>{
 const src=fixture(501),h=await history(src);
 for(const damaged of [{...src,records:src.records.slice(1)},{...src,records:[src.records[0],...src.records.slice(0,-1)]}]){
  const m=mock(h),fetchFn=(path,opts)=>path.startsWith('/public-data/')?asResponse(damaged):m.fetchFn(path,opts);
  assert.deepEqual((await loadPublicProjection('history',{fetchFn})).data,src);
 }
});
test('no locks and empty records have complete metadata without fabricated locks',async()=>{
 const src=fixture(0,0);delete src.officialHandicapCommitments;
 assert.deepEqual((await loadPublicProjection('history',mock(await history(src)))).data,src);
});
test('parse compact parameters and source lock duplicates fail safely',async()=>{
 for(const q of ['view=compact-v1','view=compact-v1&section=locks','view=compact-v1&view=compact-v1&section=records','section=records'])
  assert.throws(()=>parsePage(new URLSearchParams(q)),/INVALID/);
 const src=fixture(1,2);src.officialHandicapCommitments.locks[1].id=src.officialHandicapCommitments.locks[0].id;
 const h=await history(src);assert.throws(()=>makeHistoryResponse(h,null,parsePage(new URLSearchParams('view=compact-v1&section=records&offset=0'))),/DUPLICATE_LOCK/);
});
test('valid snapshot-bound compact page advances when byte budget reduces rows; oversized single metadata fails',async()=>{
 const h=await history(fixture(501,501));
 const p=parsePage(new URLSearchParams('view=compact-v1&section=records&offset=0&limit=500'));
 const x=makeHistoryResponse(h,null,p,2500);assert(x.bytes<=2500);assert(x.body.data.pagination.returned<500);assert.equal(x.body.data.pagination.nextOffset,x.body.data.records.length);
 assert.throws(()=>makeHistoryResponse(h,null,p,10),/METADATA_TOO_LARGE/);
});
test('abort discards a paginated refresh and other feeds retain their schema restrictions',async()=>{
 const h=await history(fixture(501)),controller=new AbortController();
 const m=mock(h,{onRequest(path){if(path.includes('offset=500'))controller.abort();}});
 await assert.rejects(loadPublicProjection('history',{...m,signal:controller.signal}));
 const other=await loadPublicProjection('health',{fetchFn:async()=>asResponse({schema:'wisetoto-auto-scan-health-v1',sourceOk:true})});assert.equal(other.transport,'cdn');
 const r={schema:'wisetoto-public-evidence-v1',records:Array.from({length:151},()=>({}))};
 await assert.rejects(loadPublicProjection('research',{fetchFn:async path=>asResponse(path.startsWith('/public-data/')?r:{ok:true,data:r})}),/개수/);
});
