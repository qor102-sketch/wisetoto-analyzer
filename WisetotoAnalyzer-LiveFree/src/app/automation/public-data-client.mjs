// Read-only public projections. Use CDN first; never expose an incomplete
// history as a complete ledger. Only the history feed uses compact paging.
export const PUBLIC_FEEDS=Object.freeze({
 history:Object.freeze({path:"/public-data/automation-history.json",
  legacy:"/api/automation/results",schema:"wisetoto-public-history-v1",maxRecords:null}),
 health:Object.freeze({path:"/public-data/automation-health.json",
  legacy:null,schema:"wisetoto-auto-scan-health-v1",maxRecords:null}),
 collection:Object.freeze({path:"/public-data/collect-first-public.json",
  legacy:"/api/automation/collection",schema:"wisetoto-collect-first-public-v1",maxRecords:null}),
 research:Object.freeze({path:"/public-data/research-public.json",
  legacy:"/api/automation/research",schema:"wisetoto-public-evidence-v1",maxRecords:150})
});
const MAX_SOURCE_BYTES=32*1024*1024, MAX_PAGE_BYTES=3_800_000;
const PAGE_LIMIT=500,MAX_PAGES=512,MAX_RESTARTS=2,MAX_ROWS=200_000;
const invalid=()=>{throw new Error("공개 이력 페이지 무결성 오류 (부분 이력 미표시)");};
const validRows=(rows,ids)=>{
 if(!Array.isArray(rows))invalid();
 for(const r of rows){
  if(typeof r?.id!=="string"||!r.id.trim()||ids.has(r.id))invalid();
  ids.add(r.id);
 }
};
const validSize=n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_ROWS;
function validate(feed,data){
 if(!data||typeof data!=="object"||Array.isArray(data)||data.schema!==feed.schema)
  throw new Error("공개 장부 형식이 올바르지 않습니다.");
 if(feed.maxRecords!==null||feed.path.includes("history")||feed.path.includes("collection")||feed.path.includes("research")){
  if(!Array.isArray(data.records)||(feed.maxRecords!==null&&data.records.length>feed.maxRecords))
   throw new Error("공개 기록 개수 또는 형식 오류");
 }
 return data;
}
function completeHistory(feed,data){
 validate(feed,data);
 if(data.pagination||!Number.isFinite(Date.parse(data.publishedAt))||
    !validSize(data.counts?.total)||data.counts.total!==data.records.length)invalid();
 validRows(data.records,new Set());
 if(Object.prototype.hasOwnProperty.call(data,"officialHandicapCommitments")){
  const locks=data.officialHandicapCommitments?.locks;
  if(!Array.isArray(locks)||!validSize(locks.length))invalid();
  validRows(locks,new Set());
 }
 return data;
}
class HttpError extends Error{
 constructor(status,code){super("HTTP "+status);this.status=status;this.code=code;}
}
async function readJson(path,fetchFn,timeoutMs,signal,{cache="default",byteLimit=MAX_SOURCE_BYTES}={}){
 const timeout=AbortSignal.timeout(timeoutMs);
 const combined=signal?AbortSignal.any([signal,timeout]):timeout;
 const response=await fetchFn(path,{cache,signal:combined,headers:{Accept:"application/json"}});
 // All endpoints (including error bodies) have a bounded streamed UTF-8 decode.
 const reader=response.body?.getReader();
 if(!reader)throw new Error("공개 자료 응답 본문 없음");
 let size=0,parts=[];
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>byteLimit)throw new Error("공개 자료 응답 크기 초과");
   parts.push(value);
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;
 for(const p of parts){bytes.set(p,at);at+=p.byteLength;}
 let data;
 try{data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}
 catch{if(!response.ok)throw new HttpError(response.status,null);throw new Error("공개 자료 JSON 형식 오류");}
 if(!response.ok)throw new HttpError(response.status,typeof data?.error==="string"?data.error:null);
 return {data,bytes:size};
}
async function readCompactHistory(feed,fetchFn,timeoutMs,signal){
 // One complete attempt is atomic; on a 409 discard every page and restart.
 for(let restart=0;restart<=MAX_RESTARTS;restart++){
  let meta=null,snapshot=null,publishedAt=null,recordTotal=null,lockTotal=null,pages=0,bytes=0;
  const records=[],locks=[],recordIds=new Set(),lockIds=new Set();
  const walk=async section=>{
   let offset=0;
   for(;;){
    if(signal.aborted)throw signal.reason;
    if(++pages>MAX_PAGES)throw new Error("공개 이력 페이지 조회 한도 초과");
    const q=new URLSearchParams({view:"compact-v1",section,offset:String(offset),limit:String(PAGE_LIMIT)});
    if(snapshot)q.set("snapshot",snapshot);
    const envelope=await readJson(feed.legacy+"?"+q,fetchFn,timeoutMs,signal,{cache:"no-store",byteLimit:MAX_PAGE_BYTES});
    bytes+=envelope.bytes;
    if(bytes>MAX_SOURCE_BYTES+4*1024*1024)throw new Error("공개 이력 전체 조회 크기 초과");
    const d=envelope.data?.data,p=d?.pagination;
    if(envelope.data?.ok!==true||d?.schema!==feed.schema)invalid();
    // Older production API ignores query parameters and returns the entire snapshot.
    if(!p&&section==="records"&&offset===0&&snapshot===null)return completeHistory(feed,d);
    if(!p||p.format!=="compact-v1"||p.section!==section||p.offset!==offset||p.limit!==PAGE_LIMIT||
       p.countsScope!=="ALL_RECORDS"||!validSize(p.recordTotal)||!validSize(p.lockTotal)||
       typeof p.snapshot!=="string"||!/^[a-f0-9]{64}$/.test(p.snapshot)||
       !Number.isFinite(Date.parse(d.publishedAt))||p.publishedAt!==d.publishedAt)invalid();
    if(snapshot===null){
     snapshot=p.snapshot;publishedAt=d.publishedAt;recordTotal=p.recordTotal;lockTotal=p.lockTotal;
     if(d.counts?.total!==recordTotal)invalid();
     if(d.officialHandicapCommitments!==undefined &&
        (!Array.isArray(d.officialHandicapCommitments?.locks)||d.officialHandicapCommitments.locks.length!==0))invalid();
     if(lockTotal>0&&!d.officialHandicapCommitments)invalid();
     const {records:_,pagination:__,...rest}=d;meta=rest;
    }else if(p.snapshot!==snapshot||d.publishedAt!==publishedAt||p.recordTotal!==recordTotal||p.lockTotal!==lockTotal){
     // Treat a mismatching snapshot (including a stale CDN response) as restart, never mix.
     throw new HttpError(409,"HISTORY_SNAPSHOT_CHANGED_RESTART");
    }
    if(section==="locks"&&(!Array.isArray(d.records)||d.records.length!==0))invalid();
    const rows=section==="records"?d.records:d.officialHandicapCommitments?.locks;
    const total=section==="records"?recordTotal:lockTotal;
    if(!Array.isArray(rows)||p.total!==total||p.returned!==rows.length||
       rows.length>PAGE_LIMIT||offset+rows.length>total||
       (offset<total&&rows.length===0))invalid();
    const next=offset+rows.length<total?offset+rows.length:null;
    if(p.nextOffset!==next)invalid();
    validRows(rows,section==="records"?recordIds:lockIds);
    (section==="records"?records:locks).push(...rows);
    if(next===null)return null;
    offset=next;
   }
  };
  try{
   const full=await walk("records");
   if(full)return {data:full,transport:"legacy"};
   if(lockTotal>0)await walk("locks");
   if(!meta||records.length!==recordTotal||locks.length!==lockTotal)invalid();
   const data={...meta,records};
   if(meta.officialHandicapCommitments)data.officialHandicapCommitments={...meta.officialHandicapCommitments,locks};
   return {data:completeHistory(feed,data),transport:"paged"};
  }catch(error){
   if(error instanceof HttpError&&error.status===409&&error.code==="HISTORY_SNAPSHOT_CHANGED_RESTART"&&restart<MAX_RESTARTS)continue;
   if(error instanceof HttpError&&error.status===409)throw new Error("공개 이력이 계속 갱신되어 조회를 완료하지 못했습니다. 다시 시도해 주세요.");
   throw error;
  }
 }
 throw new Error("공개 이력 재조회 한도 초과");
}
export async function loadPublicProjection(name,{fetchFn=fetch,timeoutMs=8500,signal}={}){
 if(!Object.prototype.hasOwnProperty.call(PUBLIC_FEEDS,name))throw new Error("허용되지 않은 공개 자료 요청");
 const feed=PUBLIC_FEEDS[name];
 const deadline=AbortSignal.timeout(120_000);
 const overall=signal?AbortSignal.any([signal,deadline]):deadline;
 try{
  const {data}=await readJson(feed.path,fetchFn,timeoutMs,overall);
  return {data:name==="history"?completeHistory(feed,data):validate(feed,data),transport:"cdn"};
 }catch(error){
  if(overall.aborted)throw overall.reason;
  if(!feed.legacy)throw new Error("공개 자료 CDN 조회 실패");
  if(name==="history")return readCompactHistory(feed,fetchFn,Math.max(timeoutMs,20_000),overall);
  const {data:legacy}=await readJson(feed.legacy,fetchFn,timeoutMs,overall);
  if(!legacy||legacy.ok!==true)throw new Error("공개 자료 대체 조회 실패");
  return {data:validate(feed,legacy.data),transport:"legacy"};
 }
}
