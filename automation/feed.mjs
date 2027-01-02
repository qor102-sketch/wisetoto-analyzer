// Verified fresh Betman offer snapshot. Never reuse a stale match/odd.
import fs from "node:fs/promises";
import {isNbaGame} from "./nba-policy.mjs";
import {readRelayError,attemptDiagnostic} from "./scan-diagnostics.mjs";
export const FEED_PATH="automation-state/betman-feed.json";
export const FEED_MAX_AGE_MS=5*60_000;
// This is the Vercel response envelope time, NOT a provider quote update time.
// Tolerate minor cross-host clock skew; never extend the existing 5-minute TTL.
const FEED_CLOCK_SKEW_MS=30_000;
export function feedTimeIssue(payload,receivedAt,now=receivedAt,requestStartedAt=null){
 const raw=payload?.fetchedAt,serverAt=typeof raw==="string"&&raw.length===24?Date.parse(raw):NaN;
 if(!Number.isSafeInteger(receivedAt)||!Number.isSafeInteger(now)||receivedAt>now||
    !Number.isSafeInteger(serverAt)||serverAt<=0||new Date(serverAt).toISOString()!==raw||
    serverAt>receivedAt+FEED_CLOCK_SKEW_MS)return "FEED_TIME_INVALID";
 if(now-serverAt>FEED_MAX_AGE_MS||now-receivedAt>FEED_MAX_AGE_MS||
    (Number.isSafeInteger(requestStartedAt)&&serverAt<requestStartedAt-FEED_CLOCK_SKEW_MS))
  return "FEED_TIME_STALE";
 return null;
}
export function excludeNbaFeed(p){
 if(!p||!Array.isArray(p.games))return p;
 const games=p.games.filter(g=>!isNbaGame(g));
 if(games.length===p.games.length)return p;
 return {...p,games,nbaExcluded:true,nbaExcludedCount:p.games.length-games.length,
  originalGameCount:p.games.length};
}
export function validFeed(p){
 return !!p&&p.ok===true&&Array.isArray(p.games)&&(p.games.length>0||(p.nbaExcluded===true&&p.originalGameCount>0&&
    p.nbaExcludedCount===p.originalGameCount)||(p.scopeExcluded===true&&p.scopeOriginalGameCount>0&&p.scopeExcludedCount===p.scopeOriginalGameCount)) &&
  p.games.every(g=>typeof g==="object"&&g!==null);
}
export function cachedFeed(value,now=Date.now()){
 if(!value||!Number.isFinite(value.fetchedAt)||value.fetchedAt>now||
    now-value.fetchedAt>FEED_MAX_AGE_MS||!validFeed(value.payload)||feedTimeIssue(value.payload,value.fetchedAt,now))return null;
 return excludeNbaFeed(value.payload);
}
export async function liveFeed(base,{fetchFn=fetch,now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),retries=3}={}){
 const errors=[],diagnostics=[];
 for(let attempt=1;attempt<=retries;attempt++){
  const started=performance.now(),startedAt=now();let status=null,relay=null,cause=null,phase="REQUEST",requestId=null,relayTrace=null,freshness=null;
  try{
   const res=await fetchFn(base+"/api/betman?scope=all&automated=1&attempt="+attempt,{
    cache:"no-store",signal:AbortSignal.timeout(60000)});
   status=res.status??null;phase="RESPONSE";
   // Capture only a sanitized platform trace ID; never retain arbitrary response headers.
   try{requestId=res.headers?.get("x-vercel-id")??null;}catch{}
   if(!res.ok){cause="HTTP_ERROR";if(res.status===502)relay=await readRelayError(res);throw Error("Betman HTTP "+res.status); }
   phase="BODY";const payload=await res.json();relayTrace=payload?.relayTrace??null;
   phase="VALIDATION";if(!validFeed(payload)){cause="INVALID_PAYLOAD";throw Error("Betman returned empty or malformed offers");}
   const receivedAt=now();
   // Store only the parsed canonical envelope timestamp; never retain raw input.
   const raw=payload?.fetchedAt,serverMs=typeof raw==="string"&&raw.length===24?Date.parse(raw):NaN;
   const serverAt=Number.isSafeInteger(serverMs)&&serverMs>0&&new Date(serverMs).toISOString()===raw?raw:null;
   freshness={serverAt,receivedAt:Number.isSafeInteger(receivedAt)&&receivedAt>=0&&receivedAt<=253402300799999?new Date(receivedAt).toISOString():null};
   const timeIssue=feedTimeIssue(payload,receivedAt,receivedAt,startedAt);
   if(timeIssue){cause=timeIssue;throw Error("Betman response freshness rejected");}
   diagnostics.push(attemptDiagnostic(attempt,status,performance.now()-started,null,"OK",{startedAt,phase:"COMPLETE",requestId,relayTrace,freshness}));
   return {payload:excludeNbaFeed(payload),fetchedAt:receivedAt,attempt,errors,diagnostics};
  }catch(e){
   cause??=e?.name==="AbortError"||e?.name==="TimeoutError"?"TIMEOUT":phase==="BODY"?(e?.name==="SyntaxError"?"PARSE_ERROR":e?.name==="TypeError"?"NETWORK_ERROR":"UNKNOWN"):"NETWORK_ERROR";
   diagnostics.push(attemptDiagnostic(attempt,status,performance.now()-started,relay,cause,{startedAt,phase,requestId,relayTrace,freshness}));
   // Keep classifications only; arbitrary exception messages can contain URL credentials.
   errors.push(cause==="HTTP_ERROR"&&Number.isInteger(status)?"Error: Betman HTTP "+status:"Error: Betman "+cause);
   if(attempt<retries)await sleep(attempt*3000);
  }
 }
 const error=Error("Betman unavailable after "+retries+" attempts: "+errors.join(" ; "));
 error.diagnostics=diagnostics;throw error;
}
export async function loadFeed(now=Date.now()){
 try{return cachedFeed(JSON.parse(await fs.readFile(FEED_PATH,"utf8")),now);}catch{return null;}
}
export async function saveFeed(value){
 const payload=cachedFeed(value,Date.now());
 if(!payload)throw Error("Never cache an invalid or stale feed");
 await fs.writeFile(FEED_PATH,JSON.stringify({fetchedAt:value.fetchedAt,payload}));
}


