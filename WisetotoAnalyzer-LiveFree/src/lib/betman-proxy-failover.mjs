// Independent Betman relay failover. Never silently replace a Betman offer
// with a different bookmaker, a stale response or fabricated market odds.
const LEGACY_RELAY="https://champions-wishes-documented-modification.trycloudflare.com/betman";
const errorCode=v=>String(v??"").replace(/[^A-Z0-9_]/g,"").slice(0,64);
// Shared, pure public-diagnostic boundary. A successful HTTP transport can still
// have a BODY or VALIDATION failure; only COMPLETE/OK requires a 2xx status.
export const safeRelayCode=v=>typeof v==="string"&&v.length<=64&&/^(?:HTTP_[1345][0-9]{2}|NO_VALID_PROXY_CONFIG|INVALID_PROXY_CONFIG|NON_JSON|INVALID_BETMAN_PAYLOAD|TIMEOUT|NETWORK_ERROR|UNKNOWN|BETMAN_RELAY_FETCH_FAILED)$/.test(v)?v:null;
export const safeHttpStatus=v=>Number.isInteger(v)&&v>=100&&v<=599?v:null;
export const isHttpSuccess=v=>Number.isInteger(v)&&v>=200&&v<=299;
export const safeElapsedMs=v=>Number.isFinite(v)&&v>=0&&v<=300000?Math.round(v):null;
const transportCodes=["TIMEOUT","NETWORK_ERROR","UNKNOWN"];
export function safeRelayTrace(v){
 try{
  if(!v||typeof v!=="object"||!["REQUEST","RELAY_FETCH","NORMALIZATION","RESPONSE","COMPLETE"].includes(v.stage)||!Array.isArray(v.attempts)||v.attempts.length>2)return null;
  const attempts=[];
  for(let i=0;i<v.attempts.length;i++){
   const a=v.attempts[i];
   if(!a||typeof a!=="object"||a.relay!==i+1)return null;
   const code=a.code==="OK"?"OK":safeRelayCode(a.code),status=safeHttpStatus(a.httpStatus);
   if(!code||(a.httpStatus!=null&&status===null))return null;
   const phase=a.phase;
   const consistent=phase==="COMPLETE"?code==="OK"&&isHttpSuccess(status):
    phase==="CONFIG"?code==="INVALID_PROXY_CONFIG"&&status===null:
    phase==="REQUEST"?transportCodes.includes(code)&&status===null:
    phase==="RESPONSE"?status!==null&&!isHttpSuccess(status)&&code==="HTTP_"+status:
    phase==="BODY"?isHttpSuccess(status)&&[...transportCodes,"NON_JSON"].includes(code):
    phase==="VALIDATION"?isHttpSuccess(status)&&code==="INVALID_BETMAN_PAYLOAD":false;
   if(!consistent||(code==="OK"&&i!==v.attempts.length-1))return null;
   const elapsedMs=safeElapsedMs(a.elapsedMs);
   if(a.elapsedMs!=null&&elapsedMs===null)return null;
   attempts.push({relay:i+1,phase,httpStatus:status,code,elapsedMs});
  }
  const success=attempts.at(-1)?.code==="OK";
  if(v.stage==="REQUEST"?attempts.length!==0:v.stage==="RELAY_FETCH"?success:!success)return null;
  return {stage:v.stage,attempts,providerOddsUpdatedAt:null};
 }catch{return null;}
}
export function betmanProxyEndpoints(env={}){
 const entries=[env.BETMAN_PROXY_URL||LEGACY_RELAY,env.BETMAN_PROXY_FALLBACK_URL];
 const out=[];
 for(const value of entries){
  if(!value)continue;
  let url;
  try{url=new URL(String(value).trim())}catch{continue}
  if(url.protocol!=="https:"||url.username||url.password||url.hash)continue;
  url.hash="";
  const endpoint=url.toString();
  if(!out.includes(endpoint))out.push(endpoint);
 }
 return out;
}
const makeError=(code,details=[],attempts=[])=>{
 const err=new Error("BETMAN_PROXY_UNAVAILABLE:"+code+
  (details.length?" ["+details.map((x,i)=>"relay"+(i+1)+":"+x).join(", ")+"]":""));
 err.code=code;
 err.relayTrace={stage:"RELAY_FETCH",attempts,providerOddsUpdatedAt:null};
 return err;
};
// Accept a genuine empty schedule, not an empty or array-shaped envelope.
 // Only enforce round identity when explicitly requested and actually reported;
 // legacy relay responses lacking round metadata retain their existing behavior.
 function validBetmanPayload(json,gmTs,gmId){
  if(json?.ok!==true||!json.data||typeof json.data!=="object"||
   Array.isArray(json.data)||Object.keys(json.data).length===0)return false;
  if(Number.isFinite(gmTs)&&gmTs>0){
   const lottery=json.data.currentLottery;
   if(lottery!=null){
    if(typeof lottery!=="object"||Array.isArray(lottery))return false;
    if(Object.hasOwn(lottery,"gmTs")){
     const v=lottery.gmTs;
     if(!(typeof v==="number"||typeof v==="string"&&/^\d+$/.test(v))||
      !Number.isSafeInteger(Number(v))||Number(v)!==gmTs)return false;
    }
    if(Object.hasOwn(lottery,"gmId")&&lottery.gmId!==String(gmId||"G101"))return false;
   }
  }
  return true;
 }
/** @param {string[]} endpoints
 * @param {{gmTs?: number|null, gmId?:string, fetchFn?:typeof fetch, timeoutMs?:number}} [options] */
export async function requestBetmanFromProxies(endpoints,{
 gmTs=null,gmId="G101",fetchFn=fetch,timeoutMs=16000
}={}){
 if(!Array.isArray(endpoints)||!endpoints.length)throw makeError("NO_VALID_PROXY_CONFIG");
 const errors=[],attemptDetails=[];
 for(const [index,endpoint] of endpoints.entries()){
  const started=performance.now();let status=null;
  const save=(phase,code)=>attemptDetails.push({relay:index+1,phase,httpStatus:status,code,elapsedMs:Math.max(0,Math.round(performance.now()-started))});
  const bodyFailureCode=e=>e?.name==="TimeoutError"||e?.name==="AbortError"?"TIMEOUT":e?.name==="SyntaxError"?"NON_JSON":e?.name==="TypeError"?"NETWORK_ERROR":"UNKNOWN";
  let url;
  try{url=new URL(endpoint);
   if(url.protocol!=="https:"||url.username||url.password)throw Error("Invalid URL");
  }catch{errors.push("INVALID_PROXY_CONFIG");save("CONFIG","INVALID_PROXY_CONFIG");continue}
  if(Number.isFinite(gmTs)&&gmTs>0){
   url.searchParams.set("gmTs",String(gmTs));
   url.searchParams.set("gmId",String(gmId||"G101"));
  }
  try{
   const res=await fetchFn(url.toString(),{method:"GET",cache:"no-store",
    signal:AbortSignal.timeout(timeoutMs),
    headers:{accept:"application/json, text/plain, */*",
     "user-agent":"WisetotoAnalyzer/1.0 Vercel","cache-control":"no-cache"}});
   status=Number.isInteger(res.status)?res.status:null;
   if(!res.ok){
    const code="HTTP_"+res.status;errors.push(code);save("RESPONSE",code);
    continue;
   }
   let json;
   try{json=await res.json()}catch(e){const code=bodyFailureCode(e);errors.push(code);save("BODY",code);continue}
   if(!validBetmanPayload(json,gmTs,gmId)){
    errors.push("INVALID_BETMAN_PAYLOAD");save("VALIDATION","INVALID_BETMAN_PAYLOAD");continue;
   }
   save("COMPLETE","OK");
   return {data:json.data,relayIndex:index,attempts:errors.length+1,relayTrace:{stage:"COMPLETE",attempts:attemptDetails,providerOddsUpdatedAt:null}};
  }catch(e){
   const cause=String(e?.name??"");
   const code=cause==="TimeoutError"||cause==="AbortError"?"TIMEOUT":"NETWORK_ERROR";
   errors.push(code);save("REQUEST",code);
  }
 }
 const first=errors[0]??"UNKNOWN";
 throw makeError(errorCode(first),errors,attemptDetails);
}
