// Public health only: bounded machine-readable codes, no raw response, URLs or credentials.
import fs from 'node:fs/promises';
import path from 'node:path';
import {safeRelayTrace,safeRelayCode as safeCode,safeHttpStatus,isHttpSuccess,safeElapsedMs} from '../WisetotoAnalyzer-LiveFree/src/lib/betman-proxy-failover.mjs';
export {safeRelayTrace};
export const MAX_PUBLIC_DIAGNOSTIC_BYTES=4096;
const MAX_ATTEMPTS=3;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
// Trace IDs are opaque routing identifiers, never accept a URL, token or arbitrary header.
export const safeRequestId=v=>typeof v==="string"&&v.length<=192&&/^(?:[a-z]{3}[0-9]{1,2}::){1,3}[a-z0-9-]+$/i.test(v)?v:null;
const isoTime=v=>Number.isSafeInteger(v)&&v>=0&&v<=253402300799999?new Date(v).toISOString():null;
const safeIso=v=>typeof v==='string'&&v.length===24&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&isoTime(Date.parse(v))===v?v:null;
const number=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const attemptNumber=v=>Number.isInteger(v)&&v>=1&&v<=MAX_ATTEMPTS?v:null;
const validLegacyCode=v=>safeCode(v)&&v!=='BETMAN_RELAY_FETCH_FAILED'&&v!=='NO_VALID_PROXY_CONFIG';
function safeLegacyRelay(v){
 if(!isObject(v)||!safeCode(v.code)||!Array.isArray(v.relays)||v.relays.length>2)return null;
 const relays=[];
 for(let i=0;i<v.relays.length;i++){
  const a=v.relays[i];if(!isObject(a)||a.relay!==i+1||!validLegacyCode(a.code))return null;
  relays.push({relay:i+1,code:a.code});
 }
 if(relays.length&&relays[0].code!==v.code)return null;
 return {code:v.code,relays};
}
function compatibleErrorTrace(code,trace){
 if(!trace||trace.stage==="COMPLETE")return false;
 if(trace.stage==="RELAY_FETCH")return trace.attempts.length?trace.attempts[0].code===code:code==="NO_VALID_PROXY_CONFIG"||code==="UNKNOWN";
 return code==="BETMAN_RELAY_FETCH_FAILED";
}
export async function readRelayError(res,limit=4096){
 if(!res?.body||typeof res.body.getReader!=='function')return null;
 // Callers cannot enlarge the public parser's cap.
 limit=Number.isSafeInteger(limit)&&limit>=0?Math.min(limit,4096):4096;
 const reader=res.body.getReader(),parts=[];let length=0,timer;
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000);});
 try{
  while(true){const part=await Promise.race([reader.read(),deadline]);if(!part)return null;const {done,value}=part;if(done)break;length+=value.byteLength;if(length>limit)return null;parts.push(Buffer.from(value));}
  const body=JSON.parse(Buffer.concat(parts).toString('utf8'));
  if(body?.ok!==false||body.source!=='Betman')return null;
  const code=safeCode(body.errorCode);
  if(!code)return null;
  // Only parse bounded sanitized relay category tokens; reject duplicate/order conflicts.
  const relays=[];
  if(typeof body.error==='string'&&body.error.length<=512){
   const pattern=/\brelay([12]):([A-Z0-9_]+)\b/g;
   for(const match of body.error.matchAll(pattern)){const c=safeCode(match[2]);if(c)relays.push({relay:Number(match[1]),code:c});if(relays.length>2)break;}
  }
  const summary=safeLegacyRelay({code,relays});
  const trace=safeRelayTrace(body.relayTrace);
  const validTrace=body.relayTrace!=null&&compatibleErrorTrace(code,trace);
  const consistent=!validTrace||!relays.length||relays.length===trace.attempts.length&&relays.every((a,i)=>a.relay===trace.attempts[i].relay&&a.code===trace.attempts[i].code);
  if(!summary||!consistent||body.relayTrace!=null&&!validTrace)return {code,relays:[],traceIntegrity:'INVALID'};
  return validTrace?{...summary,trace}:summary;
 }catch{return null;}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});reader.releaseLock();}
}
const transport=['TIMEOUT','NETWORK_ERROR','UNKNOWN'];
function consistentOuter(phase,cause,status){
 return phase==='COMPLETE'?cause==='OK'&&isHttpSuccess(status):
  phase==='REQUEST'?status===null&&transport.includes(cause):
  phase==='RESPONSE'?status!==null&&!isHttpSuccess(status)&&cause==='HTTP_ERROR':
  phase==='BODY'?isHttpSuccess(status)&&[...transport,'PARSE_ERROR'].includes(cause):
  phase==='VALIDATION'?isHttpSuccess(status)&&['INVALID_PAYLOAD','FEED_TIME_INVALID','FEED_TIME_STALE','UNKNOWN','NETWORK_ERROR'].includes(cause):false;
}
// Rebuild every record from a fixed schema, whether it came from liveFeed or a caller.
function sanitizeAttempt(v){
 try{
  if(!isObject(v))return null;
  const attempt=attemptNumber(v.attempt),status=safeHttpStatus(v.httpStatus);
  if(attempt===null||(v.httpStatus!=null&&status===null)||!consistentOuter(v.phase,v.cause,status))return null;
  const requestId=safeRequestId(v.requestId),elapsedMs=safeElapsedMs(v.elapsedMs),startedAt=safeIso(v.startedAt);
  const relay=safeLegacyRelay(v.relay);
  let relayTrace=safeRelayTrace(v.relayTrace);
  const traceCompatible=relayTrace&&(v.cause==='HTTP_ERROR'?v.httpStatus===502&&relayTrace.stage!=='COMPLETE'&&(!relay||compatibleErrorTrace(relay.code,relayTrace)):
   isHttpSuccess(status)&&relayTrace.stage==='COMPLETE');
  if(!traceCompatible)relayTrace=null;
  const summaryCompatible=!relay||v.cause==='HTTP_ERROR'&&status===502;
  const summariesAgree=!relay||!relayTrace||!relay.relays.length||relay.relays.length===relayTrace.attempts.length&&relay.relays.every((a,i)=>a.relay===relayTrace.attempts[i].relay&&a.code===relayTrace.attempts[i].code);
  // Optional envelope timing is not a provider odds-update timestamp.
  let freshness=null,invalidFreshness=false;
  if(v.freshness!=null){
   const f=v.freshness,serverAt=safeIso(f.serverAt),receivedAt=safeIso(f.receivedAt);
   const serverMinusReceivedMs=serverAt&&receivedAt?Date.parse(serverAt)-Date.parse(receivedAt):null;
   const compatible=['OK','FEED_TIME_INVALID','FEED_TIME_STALE'].includes(v.cause)&&isHttpSuccess(status);
   invalidFreshness=!isObject(f)||!compatible||(f.serverAt!=null&&!serverAt)||!receivedAt||
    (v.cause!=='FEED_TIME_INVALID'&&!serverAt)||(Object.hasOwn(f,'serverMinusReceivedMs')&&f.serverMinusReceivedMs!==serverMinusReceivedMs);
   if(compatible&&isObject(f))freshness={serverAt,receivedAt,serverMinusReceivedMs};
  }
  const invalid=invalidFreshness||v.evidenceIntegrity==='INVALID'||(v.requestId!=null&&!requestId)||(v.elapsedMs!=null&&elapsedMs===null)||(v.startedAt!=null&&!startedAt)||(v.relayTrace!=null&&!relayTrace)||(v.relay!=null&&!relay)||!summaryCompatible||!summariesAgree;
  return {attempt,httpStatus:status,elapsedMs,startedAt,phase:v.phase,requestId,
   relayTrace:summariesAgree?relayTrace:null,cause:v.cause,relay:summaryCompatible&&summariesAgree?relay:null,...(freshness?{freshness}:{}),evidenceIntegrity:invalid?'INVALID':'VALID'};
 }catch{return null;}
}
export function attemptDiagnostic(attempt,status,elapsedMs,relay,cause,{startedAt,phase,requestId,relayTrace,freshness}={}){
 const raw={attempt,httpStatus:status,elapsedMs,startedAt:isoTime(startedAt),phase,requestId,
  relayTrace:relayTrace??relay?.trace,cause,relay,freshness,evidenceIntegrity:relay?.traceIntegrity==='INVALID'?'INVALID':'VALID'};
 if(startedAt!=null&&!raw.startedAt)raw.evidenceIntegrity='INVALID';
 return sanitizeAttempt(raw)??{attempt:attemptNumber(attempt),httpStatus:safeHttpStatus(status),elapsedMs:null,startedAt:null,phase:null,requestId:null,relayTrace:null,cause:'UNKNOWN',relay:null,evidenceIntegrity:'INVALID'};
}
function checkedHistory(input,sourceOk){
 if(input==null||Array.isArray(input)&&input.length===0)return {attempts:[],diagnosticIntegrity:'NO_ATTEMPT_EVIDENCE',runOutcome:'NO_ATTEMPT_EVIDENCE'};
 const invalid=attempts=>({attempts,diagnosticIntegrity:'INVALID_ATTEMPT_HISTORY',runOutcome:'INVALID_ATTEMPT_HISTORY'});
 const incomplete=attempts=>({attempts,diagnosticIntegrity:'INCOMPLETE_ATTEMPT_HISTORY',runOutcome:'INCOMPLETE_ATTEMPT_HISTORY'});
 if(!Array.isArray(input)||input.length>MAX_ATTEMPTS)return invalid([]);
 const attempts=[];
 let bad=false,missing=false,last=0,seenOk=false;
 for(let i=0;i<input.length;i++){
  const a=sanitizeAttempt(input[i]);
  if(!a){bad=true;continue;}
  if(a.attempt<=last||seenOk){bad=true;continue;}
  if(a.attempt!==last+1)missing=true;
  attempts.push(a);last=a.attempt;seenOk=a.cause==='OK';
  if(a.evidenceIntegrity==='INVALID')bad=true;
 }
 if(bad)return invalid(attempts);
 if(missing||sourceOk&&!seenOk||!sourceOk&&!seenOk&&attempts.length!==MAX_ATTEMPTS)return incomplete(attempts);
 return {attempts,diagnosticIntegrity:'COMPLETE',runOutcome:sourceOk?(attempts.length===1?'FIRST_ATTEMPT_OK':'RECOVERED_AFTER_RETRY'):seenOk?'POST_FETCH_FAILURE':'RETRIES_EXHAUSTED'};
}
// Never publish arbitrary exceptions (filesystem paths, credentials, raw upstream content).
// Preserve the established category-only error format when complete evidence actually exists.
export function publicSourceError(attempts){
 const h=checkedHistory(attempts,false);
 if(h.runOutcome==='RETRIES_EXHAUSTED')return 'Error: Betman unavailable after 3 attempts: '+h.attempts.map(a=>'Error: Betman '+(a.cause==='HTTP_ERROR'?'HTTP '+a.httpStatus:a.cause)).join(' ; ');
 return 'Error: Betman source scan failed ('+(h.runOutcome==='POST_FETCH_FAILURE'?'POST_FETCH_FAILURE':'UNKNOWN')+')';
}
export async function scanDiagnostics(root,opts){
 const read=async (n,max)=>{try{const file=path.join(root,n);if((await fs.stat(file)).size>max)return null;return JSON.parse(await fs.readFile(file,'utf8'));}catch{return null;}};
 const sourceOk=opts.sourceOk===true;
 const [manifest,collection]=await Promise.all([read('operational-archive-manifest.json',2*1024**2),sourceOk?null:read('collect-first-state.json',16*1024**2)]);
 const files={};
 for(const n of ['research-state.json.gz','collect-first-state.json.gz','automation-history.json']){
  files[n]=number(manifest?.files?.[n]?.size);
 }
 const at=isoTime(opts.at)?opts.at:null,last=sourceOk?opts.feedObservedAt:collection?.lastFeedAt;
 const lastGoodFeedAt=at!==null&&Number.isSafeInteger(last)&&last>0&&last<=at?isoTime(last):null;
 const ageMs=lastGoodFeedAt?at-last:null;
 const history=checkedHistory(opts.attempts,sourceOk);
 const h={version:3,sourceOk,...history,lastGoodFeedAt,lastGoodFeedEvidence:lastGoodFeedAt?'RELAY_RECEIPT_ONLY':'UNKNOWN',sourceAgeMs:ageMs,sourceStale:ageMs===null||ageMs>30*60000,
  archiveBytesAtRestore:files,archiveSizeWarning:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v===null?'UNKNOWN':v>=25*1024**2?'25MiB':v>=10*1024**2?'10MiB':v>=5*1024**2?'5MiB':v>=1024**2?'1MiB':'BELOW_1MiB'])),
  preflightElapsedMs:safeElapsedMs(opts.elapsedMs),preflightNodePeakRssKiB:number(opts.peakRssKiB),
  metricScope:'PREFLIGHT_NODE_PROCESS_AND_PINNED_ARCHIVE_ONLY'};
 // Hard cap on the actual compact UTF-8 JSON sent publicly and printed to logs.
 if(Buffer.byteLength(JSON.stringify(h),'utf8')>MAX_PUBLIC_DIAGNOSTIC_BYTES)return {...h,attempts:[],diagnosticIntegrity:'SIZE_LIMIT_EXCEEDED',runOutcome:'INVALID_ATTEMPT_HISTORY'};
 return h;
}

