// Public health only: bounded machine-readable codes, no raw response, URLs or credentials.
import fs from 'node:fs/promises';
import path from 'node:path';
const safeCode=s=>typeof s==='string'&&/^(?:HTTP_[1-5][0-9]{2}|NO_VALID_PROXY_CONFIG|INVALID_PROXY_CONFIG|NON_JSON|INVALID_BETMAN_PAYLOAD|TIMEOUT|NETWORK_ERROR|UNKNOWN|BETMAN_RELAY_FETCH_FAILED)$/.test(s)?s:null;
// Trace IDs are opaque routing identifiers, never accept a URL, token or arbitrary header.
export const safeRequestId=v=>typeof v==="string"&&v.length<=192&&/^(?:[a-z]{3}[0-9]{1,2}::){1,3}[a-z0-9-]+$/i.test(v)?v:null;
export function safeRelayTrace(v){
 if(!v||!["REQUEST","RELAY_FETCH","NORMALIZATION","RESPONSE","COMPLETE"].includes(v.stage)||!Array.isArray(v.attempts)||v.attempts.length>2)return null;
 const attempts=v.attempts.map(a=>{
  if(!a||![1,2].includes(a.relay)||!["CONFIG","REQUEST","RESPONSE","BODY","VALIDATION","COMPLETE"].includes(a.phase))return null;
  const code=a.code==="OK"?"OK":safeCode(a.code);
  if(!code)return null;
  return {relay:a.relay,phase:a.phase,httpStatus:Number.isInteger(a.httpStatus)&&a.httpStatus>=100&&a.httpStatus<=599?a.httpStatus:null,
   code,elapsedMs:Number.isFinite(a.elapsedMs)&&a.elapsedMs>=0?Math.round(a.elapsedMs):null};
 });
 if(attempts.some(a=>!a)||new Set(attempts.map(a=>a.relay)).size!==attempts.length)return null;
 return {stage:v.stage,attempts,providerOddsUpdatedAt:null};
}
export async function readRelayError(res,limit=4096){
 if(!res?.body||typeof res.body.getReader!=='function')return null;
 const reader=res.body.getReader(),parts=[];let length=0,timer;
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000);});
 try{
  while(true){const part=await Promise.race([reader.read(),deadline]);if(!part)return null;const {done,value}=part;if(done)break;length+=value.byteLength;if(length>limit)return null;parts.push(Buffer.from(value));}
  const body=JSON.parse(Buffer.concat(parts).toString('utf8'));
  if(body?.ok!==false||body.source!=='Betman')return null;
  const code=safeCode(body.errorCode);
  if(!code)return null;
  // Only parse exact sanitized relay category tokens emitted by known relay code; never retain raw text.
  const relays=[];
  if(typeof body.error==='string'&&body.error.length<=512){
   const pattern=/\brelay([12]):([A-Z0-9_]+)\b/g;
   for(const match of body.error.matchAll(pattern)){const c=safeCode(match[2]);if(c&&!relays.some(x=>x.relay===Number(match[1])))relays.push({relay:Number(match[1]),code:c});}
  }
  const trace=safeRelayTrace(body.relayTrace);
  return trace?{code,relays,trace}:{code,relays};
 }catch{return null;}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function attemptDiagnostic(attempt,status,elapsedMs,relay,cause,{startedAt,phase,requestId,relayTrace}={}){
 return {attempt:Number.isSafeInteger(attempt)&&attempt>=1&&attempt<=10?attempt:null,httpStatus:Number.isInteger(status)&&status>=100&&status<=599?status:null,
  elapsedMs:Number.isFinite(elapsedMs)&&elapsedMs>=0?Math.round(elapsedMs):null,
  startedAt:Number.isFinite(startedAt)&&Math.abs(startedAt)<=8.64e15?new Date(startedAt).toISOString():null,
  phase:["REQUEST","RESPONSE","BODY","VALIDATION","COMPLETE"].includes(phase)?phase:null,
  requestId:safeRequestId(requestId),relayTrace:safeRelayTrace(relayTrace??relay?.trace),
  cause:['HTTP_ERROR','TIMEOUT','NETWORK_ERROR','INVALID_PAYLOAD','PARSE_ERROR','UNKNOWN','OK'].includes(cause)?cause:null,
  relay:relay&&safeCode(relay.code)?{code:relay.code,relays:(relay.relays??[]).filter(x=>[1,2].includes(x.relay)&&safeCode(x.code)).map(x=>({relay:x.relay,code:x.code}))}:null};
}
export async function scanDiagnostics(root,opts){
 const read=async (n,max)=>{try{const file=path.join(root,n);if((await fs.stat(file)).size>max)return null;return JSON.parse(await fs.readFile(file,'utf8'));}catch{return null;}};
 const [manifest,collection]=await Promise.all([read('operational-archive-manifest.json',2*1024**2),opts.sourceOk?null:read('collect-first-state.json',16*1024**2)]);
 const files={};
 for(const n of ['research-state.json.gz','collect-first-state.json.gz','automation-history.json']){
  const row=manifest?.files?.[n];files[n]=Number.isSafeInteger(row?.size)&&row.size>=0?row.size:null;
 }
 const last=opts.sourceOk?opts.feedObservedAt:collection?.lastFeedAt;
 const lastGoodFeedAt=Number.isFinite(last)&&last>0&&last<=opts.at?new Date(last).toISOString():null;
 const ageMs=lastGoodFeedAt?opts.at-last:null;
 const attempts=Array.isArray(opts.attempts)?opts.attempts:[];
 const hasOk=attempts.at(-1)?.cause==="OK";
 const runOutcome=opts.sourceOk?(!hasOk?"NO_ATTEMPT_EVIDENCE":attempts.length>1?"RECOVERED_AFTER_RETRY":"FIRST_ATTEMPT_OK"):attempts.some(x=>x.cause==="OK")?"POST_FETCH_FAILURE":attempts.length?"RETRIES_EXHAUSTED":"NO_ATTEMPT_EVIDENCE";
 return {version:2,attempts,runOutcome,lastGoodFeedAt,lastGoodFeedEvidence:lastGoodFeedAt?"RELAY_RECEIPT_ONLY":"UNKNOWN",sourceAgeMs:ageMs,sourceStale:ageMs===null||ageMs>30*60000,
  archiveBytesAtRestore:files,archiveSizeWarning:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v===null?'UNKNOWN':v>=25*1024**2?'25MiB':v>=10*1024**2?'10MiB':v>=5*1024**2?'5MiB':v>=1024**2?'1MiB':'BELOW_1MiB'])),
  preflightElapsedMs:Number.isFinite(opts.elapsedMs)?Math.max(0,Math.round(opts.elapsedMs)):null,
  preflightNodePeakRssKiB:Number.isFinite(opts.peakRssKiB)?opts.peakRssKiB:null,
  metricScope:'PREFLIGHT_NODE_PROCESS_AND_PINNED_ARCHIVE_ONLY'};
}
