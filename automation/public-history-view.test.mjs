import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readHistory,parsePage,makeHistoryResponse,MAX_RESPONSE_BYTES} from '../WisetotoAnalyzer-LiveFree/src/lib/public-history-view.mjs';
const fixture=(n, extra='')=>({schema:'wisetoto-public-history-v1',publishedAt:'2026-12-29T12:00:00Z',
 counts:{total:n,marketHit:123,marketMiss:456},officialHandicapCommitments:{locks:[{id:'frozen',digest:'hash'}]},
 records:Array.from({length:n},(_,i)=>({id:'record-'+i,probability:51.2,market:'승무패',result:{score:i%4},extra}))});
const read=x=>readHistory(new Response(JSON.stringify(x)));
const page=(offset,limit,snapshot)=>({offset,limit,snapshot});
test('500/501/full legacy repeat exact records and metadata',async()=>{
 for(const n of [0,112,500,501,1600]){
  const src=fixture(n), h=await read(src), r=makeHistoryResponse(h,null,null);
  assert.deepEqual(r.body.data,{...src,scanHealth:null}); assert(r.bytes<MAX_RESPONSE_BYTES);
 }
});
test('all pages preserve old records, order, counts, and frozen metadata; no duplicates',async()=>{
 const src=fixture(1201), h=await read(src), all=[];
 let offset=0;
 do {
  const {body}=makeHistoryResponse(h,null,page(offset,500,offset? h.snapshot:null));
  assert.deepEqual(body.data.counts,src.counts);
  assert.deepEqual(body.data.officialHandicapCommitments,src.officialHandicapCommitments);
  assert.equal(body.data.pagination.total,1201);
  all.push(...body.data.records);offset=body.data.pagination.nextOffset;
 } while(offset!==null);
 assert.deepEqual(all,src.records);assert.equal(new Set(all.map(x=>x.id)).size,src.records.length);
});
test('query syntax, maximum page, snapshot required after first, offset bounds',async()=>{
 for(const query of ['offset=-1','limit=0','limit=501','offset=1','limit=2&limit=3','snapshot=bad','offset=1e3','offset=01'])
  assert.throws(()=>parsePage(new URLSearchParams(query)),/INVALID|REQUIRED/);
 assert.equal(parsePage(new URLSearchParams('refresh=1')),null);
 assert.deepEqual(parsePage(new URLSearchParams('limit=50')),{offset:0,limit:50,snapshot:null});
 const h=await read(fixture(2)); assert.throws(()=>makeHistoryResponse(h,null,page(3,10,h.snapshot)),/OUT_OF_RANGE/);
});
test('mid-page source update is rejected, not mixed or silently truncated',async()=>{
 const a=await read(fixture(501)), b=await read({...fixture(501),publishedAt:'2026-12-29T12:10:00Z'});
 assert.notEqual(a.snapshot,b.snapshot);assert.throws(()=>makeHistoryResponse(b,null,page(100,100,a.snapshot)),/SNAPSHOT_CHANGED/);
});
test('size limit applies to UTF-8 bytes; legacy explicitly requires paging, page advances without loss',async()=>{
 const s=fixture(21,'한글'.repeat(1000)),h=await read(s), limit=18000;
 assert.throws(()=>makeHistoryResponse(h,null,null,limit),/PAGINATION_REQUIRED/);
 const all=[];let offset=0;
 do{const r=makeHistoryResponse(h,null,page(offset,10,h.snapshot),limit);assert(r.bytes<=limit);
  all.push(...r.body.data.records);offset=r.body.data.pagination.nextOffset;}while(offset!==null);
 assert.deepEqual(all,s.records);
 assert.throws(()=>makeHistoryResponse(h,null,page(0,2,h.snapshot),100),/METADATA_TOO_LARGE/);
});
test('malformed schema, count, duplicate ID, corrupted and oversized upstream fail closed',async()=>{
 const a=fixture(2); await assert.rejects(read({...a,counts:{total:1}}),/INVALID_SCHEMA/);
 await assert.rejects(read({...a,records:[a.records[0],a.records[0]]}),/DUPLICATE_ID/);
 await assert.rejects(readHistory(new Response('not JSON')),/INVALID_JSON/);
 await assert.rejects(readHistory(new Response(JSON.stringify(a)),10),/SOURCE_TOO_LARGE/);
});
test('25MiB+ history can be paged without removing oldest record',async()=>{
 const src=fixture(2700,'x'.repeat(10240)),raw=JSON.stringify(src);
 assert(Buffer.byteLength(raw)>25*1024*1024);
 const h=await readHistory(new Response(raw));let offset=0, count=0,last;
 do{const p=makeHistoryResponse(h,null,page(offset,500,h.snapshot));assert(p.bytes<=MAX_RESPONSE_BYTES);
  for(const row of p.body.data.records)assert.deepEqual(row,src.records[count++]);
  last=p.body.data.records.at(-1);offset=p.body.data.pagination.nextOffset;
 }while(offset!==null);
 assert.equal(count,src.records.length);assert.equal(last.id,src.records.at(-1).id);
});
