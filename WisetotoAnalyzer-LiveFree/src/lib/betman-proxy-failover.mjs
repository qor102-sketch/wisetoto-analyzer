// Independent Betman relay failover. Never silently replace a Betman offer
// with a different bookmaker, a stale response or fabricated market odds.
const LEGACY_RELAY="https://champions-wishes-documented-modification.trycloudflare.com/betman";
const errorCode=v=>String(v??"").replace(/[^A-Z0-9_]/g,"").slice(0,64);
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
   if(json?.ok!==true||!json.data||typeof json.data!=="object"){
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
